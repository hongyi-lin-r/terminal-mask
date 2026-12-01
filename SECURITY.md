# Security & Privacy Policy

## Privacy Pledge

`terminal-mask` runs **100% locally inside your browser**:
- Zero analytics, telemetry, or tracking.
- Zero external network requests from the extension.
- Settings (`siteRules`, `excludedSites`, theme, mode) are stored strictly in `chrome.storage.local`.
- Off by default: unmasked and excluded tabs receive **zero** injected JavaScript or CSS.

## Why Each Permission Is Requested

| Permission | Purpose |
| :--- | :--- |
| `storage` | Persist your theme, mode, per-site rules, and `excludedSites` locally. |
| `activeTab` | Read the active tab's hostname in the popup and apply toggles cleanly. |
| `scripting` | Dynamically register `document_start` masking only for enabled sites and inject into already-open tabs when you toggle `Alt+M` or click Enable. |
| `host_permissions` (`http://*/*`, `https://*/*`) | Required by Chrome MV3 to support `chrome.scripting.registerContentScripts()` for any website you choose to mask. |

## Trusted Types & CSP Safety

All DOM updates in `terminal-mask` avoid `.innerHTML` (enforced in CI via `npm run check`) so strict Trusted Types CSP websites (such as GitHub, Gmail, and Google Docs) remain safe and functional.

## Reporting a Vulnerability

Please report security issues privately to the repository maintainers via GitHub Security Advisories rather than opening a public issue.
