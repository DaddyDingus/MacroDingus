package foundation.offline;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.regex.Pattern;

/** Immutable build files only. User data and HTTP responses never enter this store. */
public final class WebRelease {
    public static final String MANIFEST = "foundation-web.txt";
    private static final int MAX_MANIFEST = 1024 * 1024;
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*");
    private static final Pattern HASH = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern TYPE = Pattern.compile(".*\\.(html|m?js|css|webmanifest|ico|svg|png|jpe?g|webp|avif|gif|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm|wasm|json|txt|md|glb|task|bcmap|pfb|icc)", Pattern.CASE_INSENSITIVE);

    public interface Source { InputStream open(String path) throws IOException; }

    static final class Asset {
        final String name, hash;
        final int size;
        Asset(String name, String hash, int size) { this.name = name; this.hash = hash; this.size = size; }
    }

    static final class Build {
        final byte[] bytes;
        final String id, header;
        final Map<String, Asset> files = new LinkedHashMap<>();
        Build(byte[] bytes, String expected) throws IOException {
            this.bytes = bytes;
            id = hex(digest().digest(bytes));
            String[] lines = new String(bytes, StandardCharsets.UTF_8).split("\n", -1);
            header = lines[0];
            check(lines.length >= 4 && lines.length <= 4098 && lines[lines.length - 1].isEmpty());
            check(header.matches("DVWEB1\t[a-z0-9][a-z0-9.-]{0,119}\t[1-9][0-9]*") && (expected == null || header.equals(expected)));
            long total = 0;
            boolean script = false;
            for (int i = 1; i < lines.length - 1; i++) {
                String[] fields = lines[i].split("\t", -1);
                String name = fields[0];
                check(fields.length == 3 && name.length() <= 240 && NAME.matcher(name).matches()
                    && !name.toLowerCase(Locale.ROOT).startsWith("api/") && !name.equals(MANIFEST)
                    && !name.matches("(?i)(sw|app-sw|registerSW|workbox-[^/]+)\\.js")
                    && TYPE.matcher(name).matches() && !files.containsKey(name)
                    && fields[1].matches("0|[1-9][0-9]{0,7}") && HASH.matcher(fields[2]).matches());
                int size = Integer.parseInt(fields[1]);
                total += size;
                check(size <= 32 * 1024 * 1024 && total <= 256L * 1024 * 1024);
                files.put(name, new Asset(name, fields[2], size));
                if (name.endsWith(".js") && size > 0) script = true;
            }
            check(script && files.containsKey("index.html") && files.get("index.html").size > 0);
        }
    }

    private final File directory, active, pending, rejected;
    private final Source installed;
    private final Build base;
    private final Map<String, Asset> bundled = new HashMap<>();
    private volatile Build serving;
    private volatile boolean trial;

    public WebRelease(File root, Source installed) throws IOException {
        this.installed = installed;
        base = new Build(readSmall(installed.open(MANIFEST)), null);
        for (Asset file : base.files.values()) bundled.put(file.hash, file);
        // An APK replacement must never start with a previous APK's overlay.
        directory = new File(root, base.id);
        active = new File(directory, "active");
        pending = new File(directory, "pending");
        rejected = new File(directory, "rejected");
        serving = base;
    }

    String id() { return serving.id; }
    boolean isTrial() { return trial; }
    Asset asset(String path) { return serving.files.get(path); }

    InputStream open(Asset file) throws IOException {
        Asset local = bundled.get(file.hash);
        if (local != null && local.size == file.size) return installed.open(local.name);
        return new FileInputStream(new File(directory, file.hash));
    }

    // Called on a WebView request thread, never the Android UI thread.
    synchronized void beginNavigation() {
        if (trial) return;
        Build candidate = readBuild(pending);
        if (candidate != null && !blocked(candidate)) {
            try {
                // If the process dies during first paint, the next launch uses
                // the last known good build. Only a rendered page clears this.
                replace(rejected, candidate.id.getBytes(StandardCharsets.US_ASCII));
                Files.deleteIfExists(pending.toPath());
                serving = candidate;
                trial = true;
                return;
            } catch (IOException ignored) { /* Read-only or full storage. */ }
        }
        Build previous = readBuild(active);
        serving = previous == null ? base : previous;
    }

    synchronized void finishTrial(String id, boolean rendered) throws IOException {
        if (!trial || !serving.id.equals(id)) return;
        try {
            if (rendered) {
                replace(active, serving.bytes);
                Files.deleteIfExists(rejected.toPath());
            } else {
                Build previous = readBuild(active);
                serving = previous == null ? base : previous;
            }
        } finally { trial = false; }
    }

    private boolean blocked(Build build) {
        try { return build.id.equals(new String(readSmall(new FileInputStream(rejected)), StandardCharsets.US_ASCII)); }
        catch (IOException ignored) { return false; }
    }

    private Build readBuild(File marker) {
        try {
            Build build = new Build(readSmall(new FileInputStream(marker)), base.header);
            for (Asset asset : build.files.values()) check(available(asset));
            return build;
        } catch (IOException ignored) { return null; }
    }

    private boolean available(Asset asset) throws IOException {
        Asset embedded = bundled.get(asset.hash);
        if (embedded != null) return embedded.size == asset.size;
        File file = new File(directory, asset.hash);
        if (!file.isFile() || file.length() != asset.size) return false;
        try (InputStream input = new FileInputStream(file)) {
            return transfer(input, null, asset.size).equals(asset.hash);
        }
    }

    // One background writer per app. Never hold a navigation lock over I/O
    // with the server, including when it accepts connections but never replies.
    String stage(Source remote) throws IOException {
        if (trial) return null;
        Build next = new Build(readSmall(remote.open(MANIFEST)), base.header);
        synchronized (this) {
            if (trial) return null;
            Build staged = readBuild(pending);
            if (staged != null && !staged.id.equals(next.id)) Files.deleteIfExists(pending.toPath());
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot stage web update");
            collect(next);
            if (blocked(next)) return null;
            if (next.id.equals(serving.id) || (staged != null && next.id.equals(staged.id))) return next.id;
        }
        for (Asset asset : next.files.values()) {
            if (available(asset)) continue;
            File temporary = File.createTempFile("download-", ".part", directory);
            try {
                try (InputStream input = remote.open(asset.name); FileOutputStream output = new FileOutputStream(temporary)) {
                    check(transfer(input, output, asset.size).equals(asset.hash));
                    output.getFD().sync();
                }
                move(temporary, new File(directory, asset.hash));
            } finally { temporary.delete(); }
        }
        synchronized (this) {
            if (trial) return null;
            if (!next.id.equals(serving.id)) replace(pending, next.bytes);
            return next.id;
        }
    }

    private void collect(Build next) {
        Set<String> keep = new HashSet<>();
        for (Build build : new Build[]{serving, next}) for (Asset file : build.files.values()) keep.add(file.hash);
        File[] children = directory.listFiles();
        if (children != null) for (File file : children) {
            String name = file.getName();
            if ((HASH.matcher(name).matches() && !keep.contains(name)) || name.endsWith(".part")) file.delete();
        }
        File[] siblings = directory.getParentFile().listFiles();
        if (siblings != null) for (File old : siblings) {
            if (old.equals(directory) || !HASH.matcher(old.getName()).matches() || Files.isSymbolicLink(old.toPath())) continue;
            File[] obsolete = old.listFiles();
            if (obsolete != null) for (File file : obsolete) file.delete();
            old.delete();
        }
    }

    private static void replace(File target, byte[] bytes) throws IOException {
        File temporary = File.createTempFile("manifest-", ".part", target.getParentFile());
        try {
            try (FileOutputStream out = new FileOutputStream(temporary)) { out.write(bytes); out.getFD().sync(); }
            move(temporary, target);
        } finally { temporary.delete(); }
    }

    private static void move(File from, File to) throws IOException {
        Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    private static byte[] readSmall(InputStream stream) throws IOException {
        try (InputStream input = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            transfer(input, out, MAX_MANIFEST);
            return out.toByteArray();
        }
    }

    private static String transfer(InputStream source, OutputStream destination, int limit) throws IOException {
        byte[] buffer = new byte[32768];
        MessageDigest sha = digest();
        int count = 0, length;
        while ((length = source.read(buffer)) != -1) {
            count += length;
            check(count <= limit);
            sha.update(buffer, 0, length);
            if (destination != null) destination.write(buffer, 0, length);
        }
        if (destination == null || destination instanceof FileOutputStream) check(count == limit);
        return hex(sha.digest());
    }

    private static MessageDigest digest() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
    }

    private static String hex(byte[] digest) {
        StringBuilder result = new StringBuilder(64);
        for (byte b : digest) result.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return result.toString();
    }

    private static void check(boolean valid) throws IOException {
        if (!valid) throw new IOException("Invalid or incomplete web release");
    }
}
