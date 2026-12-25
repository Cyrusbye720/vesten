# Vesten

Vesten is a private, friends-first messaging app built around end-to-end encryption. Every message, post, comment, plan, reaction, sticker, and attachment is encrypted on your device before upload. There is no public feed, no follower counter, and no ads.

Web app: [vesten.tech](https://vesten.tech)

## Highlights

* **Private circles**: friend requests by handle, inner circle lists, blocks, and reporting.
* **Encrypted messaging**: 1-to-1 DMs and group Crews with replies, edits, deletes, forwarding, pinned messages, disappearing timers (`24h`, `7d`, off), per-chat read-receipt and typing controls, search, and offline queueing.
* **Rich media & stickers**: photos, videos with fullscreen playback, voice notes with waveform scrubbing, custom sticker studio, clickable link previews, custom per-chat wallpapers, and temporary encrypted client-side media caching.
* **Moments & Embers**: friend posts and expiring full-screen Embers with privacy controls.
* **Plans**: encrypted event cards with RSVPs and `.ics` calendar export.
* **Customization**: Rose Gold default theme (with Blush Chalk light mode and additional presets), interactive HSV color wheel, bubble customization, and per-chat themes.
* **Multi-account & device pairing**: switch between saved accounts, pair desktop sessions with a pairing code, and use optional recovery email or passkeys.
* **Native apps**: Windows, macOS, Linux (`apps/desktop/` Rust + iced), Android (`apps/android/` Kotlin + Jetpack Compose with FCM push, inline reply, and home screen widget), and iOS (`apps/ios/` Swift + SwiftUI), sharing core cryptography in `core/vesten-core/`.

## Downloads

Installers and mobile packages are published on the [Releases](https://github.com/Cyrusbye720/vesten/releases) page:

* Windows x64: setup installer and portable executable
* macOS universal: `.dmg` and `.zip`
* Linux x64: `.deb` and `.tar.gz`
* Android: signed `.apk` (updates install in place across releases)
* iOS simulator: `.zip` archive

Desktop and mobile apps check `https://vesten.tech/api/updates/latest` for new releases.

## Local development

Requirements: Node 20+, npm, Rust (stable), and PostgreSQL 14+.

```bash
npm install
npm run typecheck
npm test
npm run build
```

Configure the backend through environment variables before running `npm run dev:server` and `npm run dev:web`.

## Privacy notes

Content is encrypted client-side before leaving your device. As with any hosted messaging service, account handles, membership relationships, timestamps, and encrypted blob sizes are visible to the service to route messages and enforce access controls. Losing both your password and recovery codes makes encrypted content unrecoverable.

## License

Vesten is released under the PolyForm Noncommercial License 1.0.0 (`PolyForm-Noncommercial-1.0.0`). See [LICENSE](LICENSE) for details.
