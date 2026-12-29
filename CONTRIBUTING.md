# Contributing to Vesten

Thanks for helping build a calmer, private place for friends. This guide covers local setup and the conventions used in this repository.

## Getting started

You will need Node.js 20 or newer, Rust (stable) for the desktop app and shared core, and PostgreSQL 14 or newer if you want to run the server locally.

```bash
git clone https://github.com/Cyrusbye720/vesten.git
cd vesten
npm install
npm run typecheck
npm test
npm run build
```

Run the pieces locally with:

```bash
npm run dev:server   # API + WebSocket server (needs DATABASE_URL and the other env vars in server/src/config.ts)
npm run dev:web      # Vite web app on http://localhost:5173
cargo run -p vesten-desktop   # desktop app (Rust + iced)
```

Android uses the Gradle wrapper in `apps/android/`; iOS is generated with XcodeGen from `apps/ios/project.yml`.

## How to contribute

1. Open an issue first for anything larger than a small fix so it can be scoped.
2. Work on a branch from `main` and keep changes focused: one feature or fix per pull request.
3. Match the existing style of the surrounding code.

## Before opening a pull request

- Run `npm run typecheck` and `npm test` and make sure both pass.
- For Rust changes, run `cargo test` for the touched crate.
- For UI changes, include a screenshot or short screen recording.
- Make sure new user-facing strings work in the web UI without breaking the layout on mobile widths.

## Commit style

Use concise conventional commits, one concern per commit:

```
feat(chat): paste images into the composer
fix(embers): stop preview cropping on tall photos
chore(release): bump version to 0.7.12
```

## Security issues

Please do not open a public issue for vulnerabilities. See [SECURITY.md](SECURITY.md) for how to report them privately.

## Conduct

Participation in this project is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).
