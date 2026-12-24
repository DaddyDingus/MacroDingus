import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "./db/index.js";
import { registerAuth } from "./auth.js";
import { registerFoodRoutes } from "./routes/foods.js";
import { registerDiaryRoutes } from "./routes/diary.js";
import { registerLogRoutes } from "./routes/logs.js";
import { registerRecipeRoutes } from "./routes/recipes.js";
import { registerWeightRoutes } from "./routes/weights.js";
import { registerTrackingRoutes } from "./routes/tracking.js";
import { registerCoachRoutes } from "./routes/coach.js";
import { registerGoalRoutes } from "./routes/goals.js";
import { registerProgramRoutes } from "./routes/programs.js";
import { registerPhotoRoutes } from "./routes/photos.js";
import { registerMeasurementRoutes } from "./routes/measurements.js";
import { registerFavoriteRoutes } from "./routes/favorites.js";
import { registerAccountRoutes } from "./routes/account.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerCookwareRoutes } from "./routes/cookware.js";
import { registerAdjustmentRoutes } from "./routes/adjustments.js";
import { registerEventPlanRoutes } from "./routes/eventPlans.js";
import { registerStepRoutes } from "./routes/steps.js";
import { registerIntegrationRoutes } from "./routes/integrations.js";
import { startAutomaticServerBackups } from "./lib/serverBackups.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const STATIC_DIR = path.join(__dirname, "..", "public");
const DATA_DIR = process.env.DATA_DIR ?? path.join(__dirname, "..", "..", "data");
const ANDROID_RELEASE_PATH = process.env.ANDROID_RELEASE_PATH ?? path.join(STATIC_DIR, "android-release.json");
const androidRelease = () => {
  const release = JSON.parse(fs.readFileSync(ANDROID_RELEASE_PATH, "utf8")) as { versionCode: number; versionName: string };
  return { ...release, published: true, downloadUrl: `/api/android/apk?v=${encodeURIComponent(release.versionName)}` };
};
const HEALTH_CONNECT_RELEASE = {
  versionCode: 10915,
  versionName: "1.9.14-md2",
  downloadUrl: "/api/android/health-connect-apk?v=1.9.14-md2",
};

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, "photos"), { recursive: true });
runMigrations();

const app = Fastify({ logger: true });
app.addHook("onSend", async (_request, reply) => {
  // MediaPipe's local pose model compiles its self-hosted WebAssembly module
  // when Match Pose is tapped. `wasm-unsafe-eval` permits that narrowly; do
  // not broaden this to `unsafe-eval`, which would also permit string-based
  // JavaScript evaluation.
  reply.header("content-security-policy", "default-src 'self'; base-uri 'self'; connect-src 'self' https: wss:; font-src 'self' data:; form-action 'self'; frame-ancestors 'none'; img-src 'self' data: blob: https:; manifest-src 'self'; media-src 'self' blob: https:; object-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'");
  reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
  // Barcode scanning needs the camera in this top-level origin (including the
  // Android WebView shell). `camera=()` rejects getUserMedia before
  // WebChromeClient can even ask for Android's runtime permission.
  reply.header("permissions-policy", "camera=(self), geolocation=(), microphone=(), payment=(), usb=()");
  reply.header("referrer-policy", "no-referrer");
  reply.header("x-content-type-options", "nosniff");
  reply.header("x-frame-options", "DENY");
});
startAutomaticServerBackups(DATA_DIR, app.log);

await registerAuth(app, DATA_DIR);
await app.register(fastifyMultipart, {
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB — generous for a phone camera photo
});

registerFoodRoutes(app);
registerLogRoutes(app);
registerDiaryRoutes(app);
registerRecipeRoutes(app);
registerWeightRoutes(app);
registerCoachRoutes(app);
registerTrackingRoutes(app);
registerGoalRoutes(app);
registerProgramRoutes(app);
registerPhotoRoutes(app, DATA_DIR);
registerMeasurementRoutes(app);
registerFavoriteRoutes(app);
registerAccountRoutes(app, DATA_DIR);
registerAdminRoutes(app, DATA_DIR);
registerSettingsRoutes(app);
registerCookwareRoutes(app);
registerAdjustmentRoutes(app);
registerEventPlanRoutes(app);
registerStepRoutes(app);
registerIntegrationRoutes(app);

await app.register(fastifyStatic, {
  root: STATIC_DIR,
  index: "index.html",
  // The service worker script and the HTML/manifest that bootstrap it must
  // always be revalidated, explicitly, rather than relying on @fastify/static's
  // default (`max-age=0`, which forces revalidation but doesn't rule out
  // caching layers that treat "revalidate" more loosely than "always refetch"
  // — e.g. a browser's own service-worker-update fetch, which by default
  // (`updateViaCache: 'imports'`) is still allowed to reuse HTTP cache rather
  // than genuinely go to the network). `no-cache` is the explicit, documented
  // Workbox-recommended header for exactly this file for that reason. This
  // alone may not have been the whole story behind needing several manual
  // refreshes (or a full close-and-reopen) to see a deploy take effect —
  // see the Dashboard's "Refresh app" button (lib/forceRefreshApp.ts) for the
  // deterministic manual fix regardless of root cause.
  setHeaders: (reply, filePath) => {
    const name = path.basename(filePath);
    if (name === "macrotrack.apk" || name === "health-connect-webhook.apk") {
      reply.header("Cache-Control", "no-store, no-cache, must-revalidate, private");
      reply.header("Pragma", "no-cache");
      reply.header("Expires", "0");
    } else if (name === "sw.js" || name === "registerSW.js" || name === "manifest.webmanifest" || name === "index.html") {
      reply.header("Cache-Control", "no-cache");
    }
  },
});

app.get("/api/android/version", async (_req, reply) => {
  reply.header("cache-control", "no-store");
  return androidRelease();
});

app.get("/api/android/apk", async (_req, reply) => {
  const release = androidRelease();
  reply.header("content-disposition", `attachment; filename="MacroDaddy-v${release.versionName}.apk"`);
  reply.header("cache-control", "no-store, no-cache, must-revalidate, private");
  reply.header("pragma", "no-cache");
  reply.header("expires", "0");
  return reply.sendFile("macrotrack.apk");
});

app.get("/api/android/health-connect-version", async (_req, reply) => {
  reply.header("cache-control", "no-store");
  return HEALTH_CONNECT_RELEASE;
});

app.get("/api/android/health-connect-apk", async (_req, reply) => {
  reply.header("content-disposition", `attachment; filename="MacroDaddy-Health-Connect-v${HEALTH_CONNECT_RELEASE.versionName}.apk"`);
  reply.header("cache-control", "no-store, no-cache, must-revalidate, private");
  return reply.sendFile("health-connect-webhook.apk");
});

app.get("/api/health", async () => ({ ok: true, time: new Date().toISOString() }));

// SPA fallback: any non-/api route serves index.html so client-side routing works.
app.setNotFoundHandler((req, reply) => {
  if (req.raw.url?.startsWith("/api/")) {
    reply.code(404).send({ error: "not found" });
    return;
  }
  reply.sendFile("index.html");
});

app.listen({ port: PORT, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
