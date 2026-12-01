# Changelog

All notable changes to `terminal-mask` will be documented in this file.

## [1.1.0] - 2026-12-01

### Added
- **Interactive Image Viewer** (DOM Mask & TUI Reader): hover `[IMG: ...]` for Shadow DOM preview, click to expand with `-` / `100%` / `+` zoom controls, re-click anywhere on the image to collapse without redirecting, and click only the image name to follow a wrapping link.
- **Collapsed Video -> Picture-in-Picture (PiP)**: `<video>` elements collapse and pause automatically to save GPU/battery; clicking `[VID: ... • click for PiP]` resumes and enters Chrome PiP (with `[inline]` fallback).
- **Dynamic Content Script Registration**: unmasked and excluded tabs now incur zero injected JS/CSS and zero memory overhead.
- **Modular `src/` -> `dist/` `esbuild` Pipeline**: cross-platform (macOS, Linux, Windows) pure-Node build, integrity checker, icon generator, and ZIP packager.

### Changed
- De-cluttered dense websites by removing always-on link underlines (underline on hover only), compacting raw `https://...` URI link text, hiding TUI `[n]` refs by default (`:refs` to toggle), and shortening `[IMG: ...]` labels.
- Optimized scroll/mouseover via `requestAnimationFrame` + diffed updates, 2-pass Read->Write DOM batching, `WeakSet` tracking, vector-native SVG styling (no per-SVG GPU filters), `checkVisibility()` TUI fast path, `content-visibility: auto` TUI rows, and delegated TUI events.

## [1.0.0] - 2026-12-01

### Added
- Initial release with Live DOM Mask, TUI Reader overlay, 4 terminal themes (`stealth`, `crt`, `amber`, `solarized`), `:` command bar, `/` search, Vim scroll keys, tab title/favicon disguise, and first-class Site Exclusion.
