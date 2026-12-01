# terminal-mask

Transform any website into an interactive terminal right inside Chrome—preserving scrolling, navigation, forms, and single-page apps while staying **100% local and off by default**.

## Highlights

- **Zero Overhead When Off**: Uses dynamic `chrome.scripting.registerContentScripts()` so unmasked and excluded tabs receive **zero** injected JS/CSS and use **0 MB** extra RAM.
- **Dual Switchable Modes (`Alt+T` or `:mode`)**:
  - **Live DOM Mask (`dom`)**: Restyles live websites in-place with monospace typography, flat terminal borders, opaque fixed/modal surfaces, calm hover-only link underlines, and compacted raw URIs.
  - **TUI Reader Overlay (`tui`)**: Full-screen Shadow DOM terminal buffer (`lynx`/`tmux` style) with line numbers, `content-visibility: auto` virtualization, toggleable `[n]` link refs (`:refs`), and `[Focus Main]` / `[Show Full Page]` scope switching.
- **Smart Stealth Media**:
  - **Images**: Collapse into compact `[IMG: name]` badges → **hover** for Shadow DOM preview → **click** to expand with `-` / `100%` / `+` zoom → **re-click image** to collapse without redirecting → **click image name** to open the link/image. Also includes **ASCII / Dither** mode.
  - **Videos**: Collapse and auto-pause to save GPU/battery → **click `[VID: ... • click for PiP]`** to resume and launch Chrome **Picture-in-Picture** (with `[inline]` fallback).
- **4 Built-in Themes**: `stealth` (Dev/Tmux), `crt` (Green Phosphor + scanlines), `amber` (Retro Amber), and `solarized` (Solarized Dark).
- **First-Class Site Exclusion**: Blocklist domains + subdomains (`figma.com`), wildcards (`*.google.com`), ports (`localhost:3000`), or URL path globs (`youtube.com/watch*`)—guaranteed never masked even in Global Mode.
- **Tab Disguise**: Optionally mask tab title (`zsh — ~/host/page.log`) and favicon with a terminal icon.

---

## Install & Build (macOS, Linux & Windows)

Requires **Node.js 20+**. All scripts are pure Node (no platform-specific shell tools):

```bash
npm install
npm run build      # Builds unpacked Chrome extension into dist/
```

Then load into Chrome:
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the **`dist/`** directory.
3. Visit any website and press `Alt+M` (or click the toolbar icon) to toggle `terminal-mask`.

### Developer Scripts

```bash
npm run dev        # Watch mode: rebuilds dist/ on save
npm test           # Run unit tests (Node built-in test runner)
npm run check      # Verify manifest, dist assets, and zero .innerHTML
npm run zip        # Create terminal-mask-vX.Y.Z.zip for releases / CWS
npm run icons      # Regenerate src/icons/*.png
```

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Alt+M` | Toggle `terminal-mask` on/off for the current site |
| `Alt+T` | Switch between Live DOM Mask and TUI Reader mode |
| `:` | Open bottom terminal command bar |
| `/` | Search and highlight text on the page (`n` / `N` to jump, `Esc` to clear) |
| `j` / `k` | Scroll down / up |
| `d` / `u` | Half-page scroll down / up |
| `gg` / `G` | Jump to top / bottom |
| `H` / `L` | Browser back / forward |

*(Vim keys automatically yield whenever focus is inside an input, textarea, select, or `contenteditable` element.)*

## Command Bar (`:`) Cheatsheet

- `:mode dom` / `:mode tui` (or `:dom` / `:tui`) — switch rendering mode
- `:theme stealth|crt|amber|solarized` — switch color theme
- `:img tags|ascii|hide|show` — switch media handling
- `:refs [on|off]` — toggle numbered `[n]` link indices in TUI Reader
- `:<number>` or `:open <number|url>` — follow numbered ref in TUI mode or navigate to URL
- `:exclude [pattern]` / `:unexclude <pattern>` / `:exclusions` — manage excluded sites
- `:disguise [on|off]` — toggle tab title & terminal favicon disguise
- `:vim [on|off]` — toggle Vim scroll keys
- `:back` / `:forward` / `:top` / `:bottom` / `:reload` — navigation
- `:off` / `:q` — disable `terminal-mask` on the current site

---

## Privacy & Permissions

`terminal-mask` runs **100% locally** with zero analytics, zero telemetry, and zero external requests:

| Permission | Why it's needed |
| :--- | :--- |
| `storage` | Saves your local theme, mode, site rules, and `excludedSites` in `chrome.storage.local`. |
| `scripting` | Dynamically registers `document_start` masking only for enabled sites and injects into already-open tabs when you toggle `Alt+M`. |
| `http://*/*`, `https://*/*` | Required by Chrome MV3 to register dynamic content scripts and inspect the active tab URL when you toggle or exclude a site. |

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## License

[MIT](LICENSE)
