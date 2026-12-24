// Copied into each web project. Index public build output only. Never include
// app data, authenticated endpoints, source maps or the browser service worker.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync, rmSync, chmodSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const filename = "foundation-web.txt";
const format = "DVWEB1";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const supported = /\.(?:html|m?js|css|webmanifest|ico|svg|png|jpe?g|webp|avif|gif|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm|wasm|json|txt|md|glb|task|bcmap|pfb|icc)$/i;
const valid = name => name.length <= 240 && /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(name)
  && !/^(?:api\/|sw\.js$|app-sw\.js$|registerSW\.js$|workbox-[^/]*\.js$|foundation-web\.txt$)/i.test(name)
  && supported.test(name);

function header({ app, compatibility }) {
  if (!/^[a-z0-9][a-z0-9.-]{0,119}$/.test(app ?? "") || !Number.isSafeInteger(compatibility) || compatibility < 1)
    throw Error("Set a stable app id and positive compatibility level in offline-web.json");
  return [format, app, compatibility].join("\t");
}

// A complete list of files is not enough if an offline page references an
// icon that was never emitted. Only inspect explicit static asset locations.
// Remote images, user uploads, API routes and generated URLs stay independent.
function checkBundledImages(name, bytes, entries) {
  if (!/\.(?:html|m?js|css|webmanifest)$/i.test(name)) return;
  const paths = /["'\x60(]\/((?:assets\/|icons?\/|(?:icon|maskable|apple-touch-icon|favicon)(?=[-_.]))[a-zA-Z0-9_./-]{0,240}\.(?:png|jpe?g|webp|avif|svg|ico|gif))(?=["'\x60)?#])/gi;
  for (const [, path] of bytes.toString("utf8").matchAll(paths)) {
    if (!entries.get(path)?.size) throw Error("Missing offline image /" + path + " referenced by " + name);
  }
}

export function buildManifest(dir, options) {
  const rows = [];
  let total = 0;
  function walk(prefix) {
    for (const file of readdirSync(join(dir, prefix), { withFileTypes: true })) {
      const name = prefix + file.name;
      if (file.isSymbolicLink()) throw Error("Symlink in public web output: " + name);
      if (file.isDirectory()) { walk(name + "/"); continue; }
      if (!file.isFile() || !supported.test(name) || /^(?:sw\.js|app-sw\.js|registerSW\.js|workbox-[^/]*\.js|foundation-web\.txt)$/i.test(name)) continue;
      if (options.exclude?.some(path => path.endsWith("/") ? name.startsWith(path) : name === path)) continue;
      if (!valid(name)) throw Error("Unsupported web asset path: " + name);
      const size = statSync(join(dir, name)).size;
      total += size;
      if (size > 32 * 1024 ** 2 || total > 256 * 1024 ** 2 || rows.length >= 4096) throw Error("Offline asset budget exceeded: " + name);
      rows.push([name, size, sha(readFileSync(join(dir, name)))].join("\t"));
    }
  }
  walk("");
  const manifest = [header(options), ...rows.sort()].join("\n") + "\n";
  const entries = parseManifest(manifest, options);
  for (const name of entries.keys()) {
    if (/\.(?:html|m?js|css|webmanifest)$/i.test(name)) checkBundledImages(name, readFileSync(join(dir, name)), entries);
  }
  return manifest;
}

export function parseManifest(manifest, options) {
  const [first, ...lines] = manifest.split("\n");
  if (first !== header(options) || lines.pop() !== "" || lines.length > 4096 || manifest.length > 1024 ** 2)
    throw Error("Incompatible web manifest");
  const entries = new Map();
  let total = 0;
  for (const line of lines) {
    const [name, size, hash, ...extra] = line.split("\t");
    total += Number(size);
    if (!valid(name) || entries.has(name) || !/^(0|[1-9][0-9]{0,7})$/.test(size)
      || Number(size) > 32 * 1024 ** 2 || total > 256 * 1024 ** 2 || !/^[0-9a-f]{64}$/.test(hash) || extra.length)
      throw Error("Invalid web manifest entry: " + name);
    entries.set(name, { size: Number(size), hash });
  }
  if (!entries.get("index.html")?.size || ![...entries.keys()].some(name => name.endsWith(".js")))
    throw Error("Missing web entry point");
  return entries;
}

export async function verifyLive(origin, options) {
  const base = new URL(origin);
  if (base.protocol !== "https:" || base.pathname !== "/" || base.search || base.hash || base.username || base.password)
    throw Error("Expected the canonical HTTPS origin");
  async function get(name, limit) {
    const reply = await fetch(new URL("/" + name + "?verify=" + Date.now(), base), {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30000)
    });
    if (reply.status !== 200) throw Error("Unavailable " + name + " (" + reply.status + ")");
    const chunks = [];
    let size = 0;
    for await (const bytes of reply.body) {
      size += bytes.length;
      if (size > limit) throw Error("Oversized response for " + name);
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  }
  const manifest = await get(filename, 1024 ** 2);
  const entries = parseManifest(manifest.toString(), options);
  const queue = [...entries];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const [name, { size, hash }] = queue.pop();
      const data = await get(name, size);
      checkBundledImages(name, data, entries);
      if (data.length !== size || sha(data) !== hash) throw Error("Live web asset differs from manifest: " + name);
    }
  }));
  console.log("Verified live web release", options.app, sha(manifest), entries.size, "files");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = dirname(fileURLToPath(import.meta.url));
  const options = JSON.parse(readFileSync(join(root, "offline-web.json")));
  const [action, value] = process.argv.slice(2);
  if (action === "--apk") {
    const work = mkdtempSync(join(tmpdir(), "web-apk-"));
    try {
      execFileSync("jar", ["xf", resolve(value), "assets/web", "assets/foundation-start.js", "assets/foundation-headers.properties"], { cwd: work });
      const read = name => readFileSync(join(work, "assets", name));
      if (!read("foundation-start.js").length || !read("foundation-headers.properties").length) throw Error("Missing offline boot assets");
      const entries = parseManifest(read("web/" + filename).toString(), options);
      for (const [name, { size, hash }] of entries) {
        const bytes = read("web/" + name);
        checkBundledImages(name, bytes, entries);
        if (bytes.length !== size || sha(bytes) !== hash) throw Error("Invalid APK web file: " + name);
      }
      console.log("Verified permanent APK fallback", options.app, entries.size, "files");
    } finally { rmSync(work, { recursive: true, force: true }); }
  } else if (action === "--live") {
    await verifyLive(value, options);
  } else {
    const dir = action === "--bundle" ? resolve(value) : join(root, "dist");
    if (action === "--bundle") {
      if (!dir.endsWith("/build/generated/offlineAssets/web")) throw Error("Expected the Gradle web assets directory");
      const require = createRequire(import.meta.url);
      const vite = join(dirname(require.resolve("vite/package.json")), "bin/vite.js");
      execFileSync(process.execPath, [vite, "build", "--outDir", dir, "--emptyOutDir"], { cwd: root, stdio: "inherit" });
    } else if (action && action !== "--check") throw Error("Unsupported web build action");
    const manifest = buildManifest(dir, options);
    const file = join(dir, filename);
    if (action === "--check") {
      if (!existsSync(file) || readFileSync(file, "utf8") !== manifest) throw Error("Rebuild the web release");
    } else {
      writeFileSync(file, manifest);
      chmodSync(file, 0o644);
      if (action === "--bundle") {
        const assets = parseManifest(manifest, options);
        for (const name of readdirSync(dir, { recursive: true })) {
          if (!assets.has(name) && name !== filename && statSync(join(dir, name)).isFile()) rmSync(join(dir, name));
        }
      }
    }
    console.log("Web release", options.app, sha(manifest));
  }
}
