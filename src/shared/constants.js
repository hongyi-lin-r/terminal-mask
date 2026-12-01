export const STORAGE_KEY = 'terminalMaskSettings';
export const SESSION_CACHE_KEY = '__terminal_mask_cache__';
export const DYNAMIC_SCRIPT_ID = 'terminal-mask-dynamic';

export const VALID_MODES = Object.freeze(['dom', 'tui']);
export const VALID_THEMES = Object.freeze(['stealth', 'crt', 'amber', 'solarized']);
export const VALID_IMAGE_MODES = Object.freeze(['tags', 'ascii', 'hide', 'show']);

// Cross-OS monospace font stack: macOS (SF Mono/Menlo), Windows (Cascadia/Consolas), Linux (Ubuntu/DejaVu/Liberation)
export const MONO_FONT_STACK =
  'ui-monospace, "SF Mono", "Cascadia Code", "Cascadia Mono", Consolas, "JetBrains Mono", "Fira Code", Menlo, Monaco, "Ubuntu Mono", "DejaVu Sans Mono", "Liberation Mono", monospace';

export const DEFAULT_SETTINGS = Object.freeze({
  globalEnabled: false,
  excludedSites: [],
  siteRules: {},
  defaultMode: 'dom',
  theme: 'stealth',
  imageMode: 'tags',
  disguiseTab: false,
  vimKeys: true,
  showLineNumbers: true,
  showRefs: false,
  crtScanlines: true
});
