# Vesten 0.2.7

Fixes mobile app icons, full-screen mobile chat layout, Android notification permission prompting, and smooth mobile rendering.

## Highlights

- **Android and iOS app icons**: rebuilt all 5 Android launcher icon densities (`mdpi` to `xxxhdpi`) from the hand-drawn campfire art with `#FAF0E2` adaptive background and round icon XML, and synced Android and iOS icons into the native projects during CI builds.
- **Full-screen mobile chats**: hides the outer topbar and bottom tabbar inside open conversations on phones, moves the back arrow inline with a single-row header, uses `interactive-widget=resizes-content` for clean keyboard resizing, and frees roughly 180 px of vertical space.
- **Mobile smoothness and profile polish**: adds top safe-area inset handling, removes heavy stacked backdrop blur inside mobile WebView lists, and turns the You settings navigation into a clean horizontal swipe strip.
- **Android notifications**: declares `POST_NOTIFICATIONS` for Android 13+ and prompts once after sign-in on native apps.

## Downloads

- **Windows**: `Vesten_0.2.7_x64-setup.exe`
- **macOS**: `Vesten_0.2.7_universal.dmg` or `Vesten_0.2.7_macos-universal-app.zip`
- **Linux**: `.deb`, `.rpm`, or `.AppImage`
- **Android**: `Vesten_0.2.7_android.apk`
- **iOS**: `Vesten_0.2.7_ios-simulator.zip` or `Vesten_0.2.7_ios-unsigned.ipa`

Vesten is open source under `AGPL-3.0-only`.
