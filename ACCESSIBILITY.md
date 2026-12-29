# Accessibility statement

Vesten aims for a calm, usable experience for everyone, including people who navigate by keyboard, use a screen reader, or need reduced motion or larger targets.

## Commitments

- The web app targets WCAG 2.2 AA: semantic landmarks, visible focus rings, keyboard navigation for primary flows (search, chat switching, dialogs with Escape to close), and aria labels on icon-only controls.
- Motion respects `prefers-reduced-motion`, and animations are kept subtle.
- Touch targets on mobile layouts are at least around 44px where practical.
- Status is never conveyed by color alone; text labels accompany presence, delivery, and seen states.
- Themes are checked for contrast in the shipped presets. Fully custom themes are user-controlled, so their contrast depends on the colors you pick.

## Known limitations

- Native apps (Android, iOS, desktop) aim for the same goals but their accessibility support varies by platform and release; some custom components may not yet expose complete screen-reader semantics.
- Voice notes and videos do not currently include transcripts or captions.
- Custom per-chat wallpapers and bubble colors can reduce text contrast if chosen poorly.

## Reporting a barrier

If you hit an accessibility problem, please open an issue with the steps to reproduce or email **byecyrus@gmail.com**. Engine details that help: client (web/desktop/Android/iOS), operating system, assistive technology used, and what you expected to happen.
