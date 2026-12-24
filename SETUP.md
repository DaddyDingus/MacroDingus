# MacroDaddy deployment and recovery

## Installed web updates

The device keeps an account-scoped diary. With a previously verified profile, opening the app during an outage can show saved data for up to 90 days. Sign in online first and allow favorites and recent foods to load. New meals from saved foods, single-item edits and weigh-ins are recorded locally, then sent while open under the original account. SQLite commits each receipt and its changes together. Rejected changes stay visible for review. Other operations, including server lookups, multi-item moves and coaching, require a connection. Unsynced changes are outside server backups.

Use `npm run publish` at the project root. It builds and verifies the public file list in `foundation-web.txt` and checks the permanent Android fallback. The installed shell downloads compatible changes from its existing HTTPS origin and tries the complete build on the next launch. A failed first render restores the last working version. Browsers keep their own service worker. Change `compatibility` in `frontend/offline-web.json` when the frontend requires a new bridge or a breaking native contract. Install the resulting signed APK over the existing app to keep device data. Native and launcher changes also require an APK. Never copy a build or edit versions by hand.

MacroDaddy adopts DaddysVibe Mobile App Foundation v8. Its PWA and Android WebView use the same live Fastify deployment at `https://macrodaddy.tail984e80.ts.net`.

This checklist is agent-owned. At the beginning of every task, inspect `.daddysvibe/setup.json` and automatically finish every available pending step. Ask the owner only for an unavailable credential, permission, off-server signing backup destination, or real-device confirmation. Use `npm run publish` for every user-facing release; never manually copy an APK into the runtime image.

## Protected identity and secrets

- Permanent Android package: `net.daddysserver.macrotrack`
- Signing alias: `macrotrack`
- Signing certificate SHA-256: `47:5B:41:46:3F:7A:B7:C9:6E:EA:25:54:FB:84:E6:3E:13:8A:09:54:53:DD:D9:8B:BA:57:05:4F:16:E6:AF:9D`
- Working signing files: `android/macrotrack-release.jks` and `android/.signing-password`
- Persistent application data: `./data` mounted at `/app/data`
- Persistent Tailscale state: `./macrodaddy-tailscale-state` mounted at `/var/lib/tailscale`

The signing files and `.env` must remain mode `0600`; the Tailscale state directory must remain private. They are gitignored. Back up both signing files together in a mode-`0700` directory on protected storage and keep another encrypted copy off this server. Never regenerate the key after an APK has been installed.

The OIDC transaction secret, encrypted delegated OIDC tokens, session hashes, integration keys, and Tailscale credentials must remain outside source control. AI provider credentials belong only in the central gateway. Account exports intentionally omit photos and secrets.

## Authentik

Authentik `2025.8` or newer is required. MacroDaddy reuses the existing `MacroDaddy` application and public `macrodaddy` provider; do not create duplicates.

Apply `deploy/authentik-blueprint.yaml` to reconcile that existing resource, or configure it directly with:

- issuer: `https://auth.tail984e80.ts.net/application/o/macrodaddy/`
- client ID: `macrodaddy`
- client type: public, UUID subject mode
- strict redirect: `https://macrodaddy.tail984e80.ts.net/api/auth/oidc/callback`
- back-channel logout URI: `https://macrodaddy.tail984e80.ts.net/api/auth/backchannel-logout`
- signing key: the existing Authentik self-signed certificate
- scope mappings: `openid`, `profile`, `email`, and `offline_access`

MacroDaddy encrypts the delegated access/refresh token set in its server-side
session and never exposes it to browser JavaScript. Existing sessions from
before the gateway migration must sign out and back in once.

The app validates signed form-encoded back-channel logout tokens through issuer discovery/JWKS. The shared Authentik `2026.8.0` issuer emits canonical `typ=logout+jwt`; legacy `typ=JWT` logout tokens are rejected.

Test an invalid token with:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST -H 'content-type: application/x-www-form-urlencoded' \
  --data 'logout_token=invalid' \
  https://macrodaddy.tail984e80.ts.net/api/auth/backchannel-logout
```

It must return `400` and preserve all sessions. For authentication releases, also test subject-wide and `sid`-only revocation using an Authentik-signed token or Authentik's own back-channel task. Administrative session deletion or deactivation must terminate the matching local access.

## Tailscale

The dedicated node is `macrodaddy.tail984e80.ts.net`. Preserve `macrodaddy-tailscale-state`; restoring it preserves the node identity and HTTPS name. `TS_AUTHKEY` is only the initial enrollment credential because `TS_AUTH_ONCE=true`. If the state is irrecoverable, create a reusable non-ephemeral Tailscale key, restore `.env`, and enroll a replacement deliberately rather than while the old node still exists.

`macrodaddy-tailscale-config/serve.json` proxies HTTPS to `macrotrack:3000`. `AllowFunnel=true` is an intentional existing reachability deviation described in `FOUNDATION.md`; do not change it as incidental cleanup.

## Build and deployment

From the registered project root run `npm run publish`. The publisher builds both packages, verifies a fresh SQLite backup, signs native changes, deploys the container, and checks health, web assets and the versioned APK. The legacy Android package and signing key must be retained. The version is managed through `android/release.json`.

Confirm the application ID and certificate fingerprint above before publishing. Test the installed APK's Authentik redirect, file picker/camera, external links, HTTPS download handoff, update/install flow, and Back behavior.

## Backup and recovery

The server uses SQLite online backups every 24 hours and retains 14 under `DATA_DIR/backups`, each with a companion `.photos` tree. More → Data & backups shows status and can trigger one manually. These snapshots remain on the same data volume and are not a substitute for an off-server backup.

For full disaster recovery, copy all of `DATA_DIR`—database, WAL/SHM as applicable, photos, runtime secrets, backups, and integration state—to another disk or machine. Use SQLite's online backup API while the service is running, or stop the service before copying the live database files. Gateway credentials are backed up with the gateway, not this app.

The verified 2026-08-24 off-server recovery set in Backblaze B2 contains the current online SQLite snapshot, progress photos, both permanent Android signing files, and a dedicated Tailscale identity archive. Local-to-remote hashes matched, and download response headers reported AES-256 SSE-B2 encryption. Historical app-local AI key files are deliberately excluded and are no longer used at runtime. Refresh the dedicated Tailscale archive after an intentional node identity change rather than folding its private state into the generic nightly sync.

To recover Android signing, restore both protected files to `android/`, set mode `0600`, and verify the certificate fingerprint before building. To recover Tailscale, restore the state directory first; use `TS_AUTHKEY` only if no restorable state exists. After recovery, deploy, check `/api/health`, `/api/android/version`, Authentik login/logout, a valid and invalid back-channel logout, row counts, photos, and APK signature.

## Recipes cooking batch integration

The existing token-authenticated `POST /api/integrations/recipe-log/ping` also accepts `operation: "search"` with `q` and optional `remote`, or `operation: "food"` with `id`. Local search shares the normal food-search function and uses only the token owner's ranking/history; remote search and resolution use the same OpenFoodFacts adapter. No browser session or caller-selected user ID is accepted.

`POST /api/integrations/recipe-log` optionally accepts a UUID `requestId`. It derives a user-scoped receipt ID for the diary row and writes food and log in one transaction, so concurrent retries return the same entry. Recipes measured batches provide distinct external food IDs; later batches cannot rewrite the nutrition of previous batches. Existing clients without a request ID retain their original behavior.
