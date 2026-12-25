# Vesten

Vesten is a private, friends-first social app for talking and making plans with the people you actually know. Every message, post, comment, plan, reaction, and shared file is encrypted on your device before it reaches the server. There is no public feed, no follower count, no advertising, and no contact upload.

Live instance: [vesten.tech](https://vesten.tech)

## What is inside

- **Accounts without email**, pick a handle, display name, and password. Vesten derives two keys from your password: one proves who you are to the server, and one never leaves your device and wraps your encrypted key backup.
- **Recovery kit**, ten single-use recovery codes. Each code wraps a copy of your key ring, so you can recover your account after a forgotten password. Recovery codes are rotated whenever the kit is regenerated.
- **Friends, not followers**, send friend requests by handle, accept or decline them, mark close friends as your inner circle, and block people when needed. Profile keys are shared only after both sides connect.
- **Direct messages and Crews**, one-to-one DMs and small group chats with encrypted titles and notes, replies, message edits, client-side thread search, offline encrypted outbox queueing, Crew member removal, ownership transfer, E2EE invite links, typing indicators, presence, emoji reactions, deletes, and unread counts.
- **Encrypted media**, send photos, videos, voice notes, and arbitrary files up to 25 MB. Media is encrypted in the browser before upload and decrypted only for members of the conversation or the audience of a Moment.
- **Moments and Embers**, chronological friend posts for all friends, Inner Circle, a Crew, selected friends, or only you, with edit and archive support. Embers are short-lived posts with a selectable lifetime (1 hour, 6 hours, 24 hours, or 72 hours) and a countdown. Embers never autoplay, never reveal view counts, and keep "warm" reactions visible only to the author. Everyone else sees only their own Warm state, while the author sees who warmed a post and receives one notification when someone warms it for the first time.
- **Plans**, create a Plan inside any conversation, edit it later, RSVP Going / Maybe / Can't make it, see who is coming, and export a `.ics` calendar file. Plan details and RSVPs are encrypted with the conversation key.
- **Notifications**, in-app notification rows, realtime WebSocket delivery, browser notifications, optional Web Push (VAPID) with Android/iOS permission prompts, and OS notifications in the native apps while they are open.
- **Settings and security**, profile, handle changes, discoverability, presence, typing indicators, light/dark/system theme, active session list with revocation, security event log, encrypted account export with step-up confirmation, and account deletion with handle confirmation.
- **Installable PWA and native apps**, installable in the browser with an offline shell and update prompts, plus native Windows, macOS, Linux, Android, and iOS builds from `src-tauri/`.
- **In-app legal pages**, Privacy Policy, Terms of Use, Community Guidelines, and Security & Encryption explain how the system works and what it cannot protect against.
- **Updates**, the app checks `/api/updates/latest`, which reads the latest GitHub Release for this repository and compares versions. No third-party update service or DemonZ API is used.

- **Optional email and passkeys**, config-driven email verification, security alerts, and explicit-reset password recovery via Resend HTTP API or SMTP relay (ports 587/465), plus WebAuthn passkeys with optional PRF vault unlock. Both are off by default until configured for a dedicated domain.

Not included in this release: voice and video calls (planned for a later release).

## Architecture

| Layer | Choice |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, React Router, TanStack Query, `libsodium-wrappers-sumo`, `vite-plugin-pwa` |
| Backend | Node 20, TypeScript, Hono, `@hono/node-ws`, PostgreSQL (`pg`), `@node-rs/argon2`, Zod, `web-push` |
| Hosting | GCP Compute Engine VM running the Node service on `127.0.0.1:8787`; PostgreSQL 17 on the same host |
| Edge | Dedicated Cloudflare Tunnel and proxied DNS record for `vesten.tech`; Cloudflare terminates TLS |
| Storage | PostgreSQL for metadata and ciphertext; encrypted media blobs on local disk under `DATA_DIR/media` |

The server is a single Hono process that serves the API, WebSocket upgrades, and the built static frontend. A Cloudflare Tunnel exposes only that process; no inbound firewall port is opened on the VM.

### Request and session flow

1. The browser asks `GET /api/auth/prelogin?handle=` for the account's KDF salt. Unknown handles receive a deterministic fake salt so the endpoint does not reveal whether an account exists.
2. The browser derives `authKey` and `wrapKey` from the password with Argon2id. `wrapKey` never leaves the device and unwraps the key backup stored by the server.
3. `authKey` is verified against the server's Argon2id hash. The session token is stored in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie (`__Host-hearth_session` in production).
4. Mutating API requests must include `X-Hearth-Client: web` and an `Origin` matching the configured app origin. Sensitive actions such as encrypted export and password rotation require a recent password confirmation (step-up).
5. WebSocket connections use a short-lived, single-use ticket from `POST /api/ws/ticket`.

### Encryption model

| Material | Created | Stored / shared as |
| --- | --- | --- |
| `authKey` | Argon2id(password, salt) | Server stores an Argon2id hash |
| `wrapKey` | second half of Argon2id output | Never sent to server |
| Key ring | X25519 box keypair, Ed25519 signing keypair, 32-byte `profileKey` | Encrypted backup returned at sign-in; wrapped by `wrapKey` and by each recovery code |
| Profile | JSON encrypted with `profileKey` | Ciphertext/nonce on server; `profileKey` sealed to friends via `profile_keys` |
| Conversation key | random 32 bytes | Sealed to each member's X25519 public key in `conversation_members.wrapped_key` |
| Message bodies, reactions, RSVPs, plans | JSON encrypted with conversation key (XChaCha20-Poly1305) | Ciphertext/nonce per row |
| Media | raw bytes encrypted with conversation or Moment key, nonce prepended | Opaque blob at `GET /api/media/:id` |
| Moment key | random 32 bytes | Sealed to each audience member's X25519 public key in `moment_keys` |
| Moment content, comments, warms | JSON encrypted with Moment key | Ciphertext/nonce per row |
| Recovery codes | 10 random 16-character codes | SHA-256 hash plus wrapped key ring per code |

Safety numbers are derived from both peers' public keys in sorted order. The server sees handles, ciphertext sizes, timestamps, conversation membership, and social graph metadata. It cannot read message text, captions, plan details, media contents, or display names.

## Repository layout

```
server/
  src/
    index.ts        HTTP server, static files, WebSocket upgrade, cleanup job
    config.ts       Environment-driven configuration
    db.ts           PostgreSQL pool, query helpers, schema bootstrap
    schema.ts       SQL schema
    util.ts         Auth/session middleware, validation, CSP, rate limiting
    ws.ts           Realtime hub and tickets
    notify.ts       Notification creation and delivery
    push.ts         Web Push sending
    routes/         auth, social, chat, moments, account, public
  test/             API and utility tests
web/
  src/
    components/     Shell, dialogs, media views, avatars
    context/        Auth, realtime, theme, PWA, notifications
    hooks/          Queries and media helpers
    lib/            Crypto, API client, formatting, ICS, push, storage
    pages/          Auth, chats, friends, moments, plans, settings, legal
    styles/         Base, shell, chat, and page styles
    sw.ts           Service worker
  test/             Crypto, ICS, and formatting tests
```

## Local development

Requirements: Node 20+, npm, and PostgreSQL 14+.

```bash
npm install
```

Create a database and a `.env` file or export environment variables (see below). For local development the defaults are:

```
PORT=8787
HOST=127.0.0.1
NODE_ENV=development
DATABASE_URL=postgres://hearth@127.0.0.1:5432/hearth
APP_ORIGIN=http://localhost:5173
WEB_DIR=../web/dist
DATA_DIR=./data
COOKIE_SECURE=false
APP_SECRET=change-me-in-production
GITHUB_REPO=Cyrusbye720/vesten
APP_VERSION=0.2.7
```

Start the API and the Vite dev server in separate terminals:

```bash
npm run dev:server
npm run dev:web
```

The Vite dev server proxies `/api` and `/ws` to `http://127.0.0.1:8787`. For a production-style local run, build first and open `http://localhost:8787`:

```bash
npm run build
npm start
```

## Native applications

Native builds use Tauri v2 (`src-tauri/`) with the same React UI compiled in native mode (`web/.env.native`). In native mode the app talks to `https://vesten.tech` directly, stores the session token and encrypted key ring in the OS app data directory, opens external links in the system browser, saves downloads through a native command, and shows local notifications from the OS notification center. Desktop builds (Windows NSIS, macOS `.app`, and Linux AppImage) check `/api/updates/tauri/{{target}}/{{arch}}/{{current_version}}` with minisign signature verification and install updates automatically with a restart prompt. On mobile, the OS notification center is used for alerts while the app is open; mobile background push is not configured in this release.

Native prerequisites: Rust (stable), the Tauri CLI (`@tauri-apps/cli`), and the platform toolchain (WebView2 on Windows, Xcode on macOS/iOS, WebKitGTK on Linux, Android SDK/NDK 29 and Java 21 for Android).

```bash
npm run native:dev                      # run the desktop shell against localhost:5173
npm run native:build                    # build desktop bundles for the current OS
npx tauri build --ci --bundles nsis     # Windows installer
npx tauri build --ci --target universal-apple-darwin --bundles app,dmg
npx tauri build --ci --bundles deb,rpm,appimage
npx tauri android init --ci && node scripts/patch-android.mjs
npx tauri android build --ci --apk --target aarch64 armv7 x86_64
npx tauri ios init --ci
npx tauri ios build --ci --target aarch64-sim --no-sign
npx tauri ios build --ci --target aarch64 --no-sign
```

The `native` GitHub Actions workflow runs type checks, tests, and the production build, then builds Windows, macOS, Linux, Android, and iOS artifacts. On version tags (`v*`) it publishes a GitHub Release with the installers, APK, unsigned device IPA, and simulator app. The Android job signs the universal APK with the `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` repository secrets. macOS builds are ad-hoc signed and not notarized, and the iOS device IPA is unsigned because no Apple Developer certificate is checked in.

Native authentication sends `X-Hearth-Client: native`, receives a session token in the JSON response instead of a cookie, and sends `Authorization: Bearer <token>` on subsequent requests. The server accepts the Tauri origins (`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`) for CORS; override them with the `NATIVE_ORIGINS` environment variable if needed.

## Configuration

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `APP_SECRET` | yes | Long random value; used for session primitives and fake salt derivation |
| `APP_ORIGIN` | yes | Public origin, e.g. `https://vesten.tech` |
| `NATIVE_ORIGINS` | no | Comma-separated allowed Tauri origins; defaults include `tauri://localhost`, `http://tauri.localhost`, and `https://tauri.localhost` |
| `COOKIE_SECURE` | production | Set `true` behind HTTPS |
| `WEB_DIR` | yes | Path to built frontend (`web/dist`) |
| `DATA_DIR` | yes | Directory for encrypted media |
| `HOST`, `PORT` | no | Defaults `127.0.0.1`, `8787` |
| `GITHUB_REPO` | no | Defaults `Cyrusbye720/vesten`; used for release checks |
| `GITHUB_TOKEN` | no | Raises GitHub API rate limits for update checks |
| `APP_VERSION` | no | Version reported by `/api/health` and baked into the UI at build time |
| `EMAIL_PROVIDER` | no | `none` (default), `resend`, or `smtp` |
| `EMAIL_FROM` | email | Verified sender address, required when email is enabled |
| `RESEND_API_KEY` | resend | API key when `EMAIL_PROVIDER=resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | smtp | Relay credentials when `EMAIL_PROVIDER=smtp` (port `587` or `465`) |
| `PASSKEYS_ENABLED` | no | `true` or `false`; set `true` once `RP_ID` points at your permanent domain |
| `RP_ID`, `RP_NAME` | no | WebAuthn relying party hostname (defaults to `APP_ORIGIN` hostname) and display name |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | no | Enable Web Push delivery |
| `MAX_UPLOAD_MB` | no | Defaults to 25 |

Generate VAPID keys once with `npx web-push generate-vapid-keys`.

## Tests and quality checks

```bash
npm run typecheck
npm run test
npm run build
```

Server tests cover handle validation, base64/pageToken helpers, CSP, error redaction, rate limiting, health, and the GitHub Releases update endpoint (with `fetch` mocked). Web tests cover password derivation, recovery kit wrapping and recovery, conversation key sealing, authenticated JSON/profile/blob encryption, safety numbers, version comparison, formatting, device labels, and ICS export.

## Deployment

The live instance runs on a GCP VM with PostgreSQL 17 and a dedicated Cloudflare Tunnel.

1. Build on the VM (`npm ci && npm run build`).
2. Write `/etc/hearth/hearth.env` with mode `600` containing the production values above.
3. Run the service under systemd as a non-root user on `127.0.0.1:8787`.
4. Point the Cloudflare Tunnel ingress for `vesten.tech` at `http://localhost:8787`.
5. Verify `https://vesten.tech/api/health` and sign in through the public origin.

A release is published as a GitHub Release with a `vX.Y.Z` tag. The running app compares its baked-in `APP_VERSION` with the latest release tag; `/api/updates/latest` caches GitHub's response for five minutes.

## Privacy and limitations

- Vesten's server operator can see account handles, when accounts were created, connection metadata, conversation membership, and the size and timing of encrypted content. The server cannot decrypt content.
- Anyone who obtains your password or an unlocked device can read your messages. Use a strong, unique password and lock your device.
- Recovery codes are the only account recovery path in this release. Store them offline; anyone with a code can recover the key ring, and each code is single-use.
- Losing both your password and all recovery codes makes encrypted content unrecoverable.
- Encryption keys for group conversations and Moments are sealed to current members. Removing a member prevents future access but cannot erase content they already decrypted.
- The service does not scan encrypted content. Abuse reports must include details you are able to share; see the in-app Community Guidelines.

## License

Vesten is released under the GNU Affero General Public License v3.0 only (`AGPL-3.0-only`). See [LICENSE](LICENSE) for the full text.

The AGPL requires anyone who runs a modified version of Vesten as a network service to make the corresponding source code available to that service's users. The copyright holder retains the right to offer separate commercial licensing terms.
