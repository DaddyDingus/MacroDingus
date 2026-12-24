package foundation.offline;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import java.io.*;
import java.lang.ref.WeakReference;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;

/** Android owns public presentation files. The WebView retains its HTTPS
 * origin, cookies and databases. No new JavaScript bridge is exposed. */
public final class OfflineShell extends ServiceWorkerClient {
    private static final String ENTRY = "/api/native-shell";
    private static final String START = "/__foundation-start.js";
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private static final String TAG = "FoundationWeb";
    private final WeakReference<WebView> screen;
    private final Context app;
    private final String origin;
    private final Map<String,String> headers = new HashMap<>();
    private volatile WebRelease store;
    private volatile long nextCheck;
    private volatile String manualResult = "idle";

    public OfflineShell(WebView view, String origin) {
        this.origin = origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin;
        this.app = view.getContext().getApplicationContext();
        this.screen = new WeakReference<>(view);
        view.getSettings().setUserAgentString(view.getSettings().getUserAgentString() + " FoundationOffline/1");
        // A worker previously installed by the web-only APK can still own the
        // first navigation. Its network requests use a different WebView client.
        ServiceWorkerController.getInstance().setServiceWorkerClient(this);
        view.postDelayed(this::tick, 15000);
    }

    public String startUrl() { return origin + ENTRY; }

    private synchronized WebRelease releases() throws IOException {
        if (store == null) {
            Properties properties = new Properties();
            AssetManager assets = app.getAssets();
            try (InputStream in = assets.open("foundation-headers.properties")) { properties.load(in); }
            for (String key : properties.stringPropertyNames()) headers.put(key, properties.getProperty(key));
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("X-Frame-Options", "DENY");
            store = new WebRelease(new File(app.getNoBackupFilesDir(), "foundation-web"),
                path -> assets.open("web/" + path, AssetManager.ACCESS_STREAMING));
        }
        return store;
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!"GET".equals(request.getMethod()) || !origin.equals(uri.getScheme() + "://" + uri.getEncodedAuthority())) return null;
        String path = uri.getEncodedPath();
        if (path == null || !path.startsWith("/") || path.contains("%") || path.contains("..")) return null;
        boolean entry = path.equals(ENTRY);
        if (path.equals("/api/native-shell/refresh") && !request.isForMainFrame()) {
            String action = null;
            for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
                if ("X-Web-Refresh".equalsIgnoreCase(header.getKey())) action = header.getValue();
            }
            if ("check".equals(action) || "status".equals(action)) {
                return response("text/plain", new ByteArrayInputStream(
                    manualRefresh("check".equals(action)).getBytes(StandardCharsets.US_ASCII)));
            }
        }
        if (!entry && (path.equals("/api") || path.startsWith("/api/"))) return null;
        try {
            WebRelease web = releases();
            if (path.equals(START)) return response("application/javascript", app.getAssets().open("foundation-start.js"));
            if (path.equals("/registerSW.js")) return response("application/javascript", new ByteArrayInputStream(new byte[0]));
            String key = path.substring(1);
            if (entry || (request.isForMainFrame() && (key.isEmpty() || key.equals("index.html")
                    || (!key.contains(".") && web.asset(key) == null)))) {
                web.beginNavigation();
                String id = web.id();
                String html;
                try (InputStream stream = web.open(web.asset("index.html"))) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] block = new byte[8192];
                    int count;
                    while ((count = stream.read(block)) != -1) out.write(block, 0, count);
                    html = out.toString("UTF-8");
                }
                String boot = "<meta name=foundation-refresh content=1><meta name=\"foundation-build\" content=\"" + id + "\"><script src=\"" + START + "\"></script>";
                int head = html.toLowerCase(Locale.ROOT).indexOf("<head>");
                html = head < 0 ? boot + html : html.substring(0, head + 6) + boot + html.substring(head + 6);
                if (web.isTrial()) inspect(web, id, 0);
                else check(web);
                return response("text/html", new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
            }
            WebRelease.Asset file = web.asset(key);
            if (file == null) return null;
            String type = mime(key);
            String range = request.getRequestHeaders().get("Range");
            if (range != null && range.matches("bytes=[0-9]{1,9}-[0-9]{0,9}")) {
                int dash = range.indexOf('-');
                int start = Integer.parseInt(range.substring(6, dash));
                int end = dash + 1 == range.length() ? file.size - 1 : Math.min(file.size - 1, Integer.parseInt(range.substring(dash + 1)));
                if (start > end) return new WebResourceResponse(type, null, 416, "Range Not Satisfiable",
                    Collections.singletonMap("Content-Range", "bytes */" + file.size), new ByteArrayInputStream(new byte[0]));
                Map<String,String> partial = new HashMap<>(headers);
                partial.put("Accept-Ranges", "bytes");
                partial.put("Content-Length", Integer.toString(end - start + 1));
                partial.put("Content-Range", "bytes " + start + "-" + end + "/" + file.size);
                return new WebResourceResponse(type, null, 206, "Partial Content", partial, new Slice(web.open(file), start, end - start + 1));
            }
            return response(type, web.open(file));
        } catch (IOException | RuntimeException problem) {
            Log.w(TAG, "Local presentation unavailable", problem);
            return null;
        }
    }

    private WebResourceResponse response(String type, InputStream data) {
        return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null, 200, "OK", headers, data);
    }

    private void tick() {
        WebView view = screen.get();
        if (view == null || !view.isAttachedToWindow()) return;
        if (store != null && view.isShown() && view.hasWindowFocus()) check(store);
        view.postDelayed(this::tick, 60000);
    }

    // Serialize with automatic staging. Never block a WebView request thread
    // on the network or navigate the app without the caller's consent.
    private synchronized String manualRefresh(boolean start) {
        if (start && !"checking".equals(manualResult)) {
            manualResult = "checking";
            WORK.execute(() -> {
                try {
                    String id = releases().stage(this::download);
                    nextCheck = SystemClock.elapsedRealtime() + 15 * 60000;
                    manualResult = id == null ? "failed" : id;
                } catch (IOException | RuntimeException failure) {
                    Log.w(TAG, "Manual update unavailable", failure);
                    manualResult = "failed";
                }
            });
        }
        return manualResult;
    }

    private void check(WebRelease web) {
        if (web.isTrial() || SystemClock.elapsedRealtime() < nextCheck || !BUSY.compareAndSet(false, true)) return;
        WORK.execute(() -> {
            try {
                web.stage(this::download);
                nextCheck = SystemClock.elapsedRealtime() + 15 * 60000;
            } catch (IOException | RuntimeException e) {
                // Offline is expected. Retry on the next visible tick.
                nextCheck = SystemClock.elapsedRealtime() + 45000;
            } finally { BUSY.set(false); }
        });
    }

    private InputStream download(String name) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection)new URL(origin + "/" + name + "?web=" + System.currentTimeMillis()).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        connection.setRequestProperty("Accept-Encoding", "identity");
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(15000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Web release unavailable");
            return new FilterInputStream(connection.getInputStream()) {
                @Override public void close() throws IOException {
                    try { super.close(); } finally { connection.disconnect(); }
                }
            };
        } catch (IOException e) { connection.disconnect(); throw e; }
    }

    // Confirm the trial only after the matching document has mounted. A
    // failed trial may reload an empty page, never a user's in-progress work.
    private void inspect(WebRelease web, String id, int attempt) {
        WebView view = screen.get();
        if (view == null) return;
        view.postDelayed(() -> {
            if (!web.isTrial() || !web.id().equals(id) || !view.isAttachedToWindow()) return;
            String url = view.getUrl();
            if (url == null || !url.startsWith(origin + "/") || (url.startsWith(origin + "/api/") && !url.startsWith(startUrl()))) return;
            String probe = "(()=>{if(document.querySelector('meta[name=foundation-build]')?.content!=='" + id
                + "')return 0;const root=document.getElementById('root')||document.getElementById('app')||document.body;"
                + "if(document.querySelector('.recovery-shell,.recovery-card'))return 3;"
                + "return root?.childElementCount && document.readyState!=='loading'?1:2})()";
            view.evaluateJavascript(probe, result -> {
                if (!"1".equals(result) && attempt < 9) { inspect(web, id, attempt + 1); return; }
                if ("0".equals(result)) return;
                WORK.execute(() -> {
                    try { web.finishTrial(id, "1".equals(result)); }
                    catch (IOException ignored) { /* The last good build is still installed. */ }
                    if ("2".equals(result)) view.post(() -> {
                        if (view.isAttachedToWindow() && url.equals(view.getUrl()))
                            view.evaluateJavascript(probe, state -> { if ("2".equals(state)) view.reload(); });
                    });
                });
            });
        }, 1500);
    }

    private static String mime(String name) {
        switch (name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) {
            case "js": case "mjs": return "application/javascript";
            case "html": return "text/html";
            case "css": return "text/css";
            case "webmanifest": return "application/manifest+json";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "gif": return "image/gif";
            case "ico": return "image/x-icon";
            case "webp": return "image/webp";
            case "avif": return "image/avif";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "otf": return "font/otf";
            case "ttf": return "font/ttf";
            case "wav": return "audio/wav";
            case "mp3": return "audio/mpeg";
            case "ogg": return "audio/ogg";
            case "mp4": return "video/mp4";
            case "webm": return "video/webm";
            case "glb": return "model/gltf-binary";
            case "txt": case "md": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    private static final class Slice extends FilterInputStream {
        private int remaining;
        Slice(InputStream in, int skip, int length) throws IOException {
            super(in);
            remaining = length;
            while (skip > 0) {
                long skipped = in.skip(skip);
                if (skipped <= 0) { close(); throw new EOFException(); }
                skip -= (int)skipped;
            }
        }
        @Override public int read() throws IOException {
            if (remaining == 0) return -1;
            remaining--;
            return super.read();
        }
        @Override public int read(byte[] bytes, int offset, int count) throws IOException {
            if (remaining == 0) return -1;
            int n = super.read(bytes, offset, Math.min(remaining, count));
            if (n > 0) remaining -= n;
            return n;
        }
    }
}
