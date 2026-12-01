# Contributing to `terminal-mask`

Thank you for your interest in contributing! `terminal-mask` is built with plain ES modules, a tiny `esbuild` bundle step, and zero runtime dependencies so it works identically on **macOS, Linux, and Windows**.

## Local Development Setup

Requires **Node.js 18+**:

```bash
npm install
npm run build      # Builds unpacked extension into dist/
npm run dev        # Watch mode (rebuilds dist/ on file save)
npm test           # Run unit tests (Node built-in test runner)
npm run check      # Verify manifest, assets, and zero .innerHTML
npm run zip        # Create dist/terminal-mask-vX.Y.Z.zip
```

Load `dist/` in Chrome:
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` directory.

## Project Layout

- `src/shared/` — Pure, DOM-light ES modules (themes, exclusions, commands, media labels, TUI extractor). Always add unit tests under `tests/unit/` when changing these.
- `src/background/` — Manifest V3 service worker (dynamic script registration, on-demand injector, badge updates).
- `src/content/` — Live DOM Mask, Shadow DOM TUI Reader, media viewer (hover/expand/zoom/Video PiP), tmux chrome, and Vim keybindings.
- `src/popup/` — Extension popup UI & Excluded Sites manager.
- `scripts/` — Pure Node cross-platform build, integrity check, icon generator, and zip packager.

## Adding a New Theme

1. Add the palette object in `src/shared/themes.js` and its ID to `VALID_THEMES` in `src/shared/constants.js`.
2. Add the matching CSS custom properties block in `src/styles/themes.css` and `src/popup/popup.css`.
3. Add a button in `src/popup/popup.html` (`data-theme="<id>"`).
4. Run `npm test && npm run build && npm run check`.

## Pull Request Checklist

- [ ] No `.innerHTML` usage anywhere in `src/` (keeps Trusted Types CSP sites working).
- [ ] Scripts use Node APIs (`path.join`, `fs.cpSync`, etc.) so macOS, Linux, and Windows all pass CI.
- [ ] `npm test`, `npm run build`, and `npm run check` all succeed cleanly.
