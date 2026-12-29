# Security policy

## Reporting a vulnerability

Please report security issues privately by email to **byecyrus@gmail.com** instead of opening a public issue. Include:

- A description of the issue and where you found it.
- Steps to reproduce (a minimal example helps a lot).
- The client you used (web, desktop, Android, iOS) and its version.

Please do not test against accounts or data that are not yours, and do not access or modify other people's encrypted content while researching a report.

## What to expect

This is a small project maintained in spare time, so replies are best-effort — usually within a few days. Confirmed issues will be fixed in a release, and credit will be given in the release notes unless you prefer to stay anonymous.

## Scope and supported versions

Security fixes are made for the latest release on `main` and the newest published `native-v*` release. Older releases should be updated rather than patched in place.

Areas of particular interest: authentication and session handling, passkeys and recovery flows, the end-to-end encryption key wrapping in `core/vesten-core` and the web client, media upload and serving authorization on the server, and the client auto-updaters.

## Design notes

Content is encrypted on the client before it reaches the server. The server stores ciphertext plus the minimum routing metadata described in the [privacy notes in the README](README.md#privacy-notes). If you find a way for the server (or a network observer) to learn message, post, or plan contents, that is exactly the kind of issue we want to hear about.
