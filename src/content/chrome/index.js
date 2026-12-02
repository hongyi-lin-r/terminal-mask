import { VALID_IMAGE_MODES, VALID_THEMES } from '../../shared/constants.js';
import { buildShadowThemeCss } from '../../shared/themes.js';
import CHROME_CSS from './chrome.css';
import { createTextSearch } from './search.js';

let hostEl = null;
let shadow = null;
let topPathEl = null;
let topHostSpan = null;
let tabDomEl = null;
let tabTuiEl = null;
let imgCycleBtn = null;
let themeBtn = null;
let statusBarEl = null;
let statusModeEl = null;
let statusMsgEl = null;
let statusPosEl = null;
let promptBarEl = null;
let promptPrefixEl = null;
let promptInputEl = null;
let isMounted = false;
let isPromptOpenState = false;
let currentResolved = null;
let handlers = {};

let transientMsg = '';
let transientTimer = null;
let hoveredLinkText = '';
let lastHoveredAnchor = null;
let lastScrollLabel = '';
let lastTopPath = '';
let scrollRafId = 0;
const cmdHistory = [];
let historyIdx = -1;

let scrollListener = null;
let hoverListener = null;

const domSearch = createTextSearch({
  getRoot: () => document.body,
  markClass: 'tm-search-hit',
  currentClass: 'tm-search-hit-current',
  highlightName: 'tm-search-hit',
  currentHighlightName: 'tm-search-hit-current',
  useCustomHighlights: true,
  excludeSelector: '#terminal-mask-root, #terminal-mask-tui-root, #tm-hover-preview-host, #tm-media-portal, script, style, noscript, textarea, input',
  markInjectedAttr: true
});

function computeDomScrollPercent() {
  const doc = document.documentElement;
  const body = document.body;
  const scrollTop = window.scrollY || (doc ? doc.scrollTop : 0) || (body ? body.scrollTop : 0) || 0;
  const scrollHeight = Math.max(doc ? doc.scrollHeight : 0, body ? body.scrollHeight : 0);
  const clientHeight = window.innerHeight || (doc ? doc.clientHeight : 0) || 1;
  const max = scrollHeight - clientHeight;
  if (max <= 0) return 'ALL';
  if (scrollTop <= 2) return 'TOP';
  if (scrollTop >= max - 2) return 'BOT';
  return `${Math.round((scrollTop / max) * 100)}%`;
}

function updateScrollPositionNow() {
  scrollRafId = 0;
  if (!isMounted || !currentResolved || !statusPosEl) return;
  const mode = currentResolved.mode || 'dom';
  const nextLabel = mode === 'tui' && handlers.getTuiScrollPercent
    ? handlers.getTuiScrollPercent()
    : computeDomScrollPercent();
  if (nextLabel !== lastScrollLabel) {
    lastScrollLabel = nextLabel;
    statusPosEl.textContent = nextLabel;
  }
}

export function scheduleScrollUpdate() {
  if (!isMounted || scrollRafId) return;
  scrollRafId = window.requestAnimationFrame(updateScrollPositionNow);
}

function updateStatusMessage() {
  if (!isMounted || !statusMsgEl) return;
  if (transientMsg) {
    if (statusMsgEl.textContent !== transientMsg) statusMsgEl.textContent = transientMsg;
    statusMsgEl.classList.add('highlight');
  } else if (hoveredLinkText) {
    if (statusMsgEl.textContent !== hoveredLinkText) statusMsgEl.textContent = hoveredLinkText;
    statusMsgEl.classList.remove('highlight');
  } else {
    const def = 'Press ":" for commands (:help, :exclude, :mode, :theme) or "/" to search';
    if (statusMsgEl.textContent !== def) statusMsgEl.textContent = def;
    statusMsgEl.classList.remove('highlight');
  }
}

function updateTopBar() {
  if (!isMounted || !currentResolved) return;
  const mode = currentResolved.mode || 'dom';
  if (statusModeEl) {
    const modeText = mode === 'tui' ? 'TUI' : 'DOM';
    if (statusModeEl.textContent !== modeText) statusModeEl.textContent = modeText;
  }
  if (topHostSpan) {
    const host = window.location.hostname || 'local';
    const path = (window.location.pathname || '/').slice(0, 48);
    const nextPath = `~/web/${host}${path}`;
    if (nextPath !== lastTopPath) {
      lastTopPath = nextPath;
      topHostSpan.textContent = nextPath;
    }
  }
  if (tabDomEl && tabTuiEl) {
    tabDomEl.classList.toggle('active', mode === 'dom');
    tabDomEl.textContent = mode === 'dom' ? '[0:dom*]' : '[0:dom-]';
    tabTuiEl.classList.toggle('active', mode === 'tui');
    tabTuiEl.textContent = mode === 'tui' ? '[1:tui*]' : '[1:tui-]';
  }
  if (imgCycleBtn) imgCycleBtn.textContent = `img:${currentResolved.imageMode}`;
  if (themeBtn) themeBtn.textContent = `theme:${currentResolved.theme}`;
}

export function updateStatusBar() {
  if (!isMounted || !currentResolved) return;
  updateTopBar();
  updateStatusMessage();
  updateScrollPositionNow();
}

export function showMessage(msg, durationMs) {
  transientMsg = String(msg || '');
  if (transientTimer) clearTimeout(transientTimer);
  updateStatusMessage();
  if (transientMsg) {
    transientTimer = setTimeout(() => {
      transientMsg = '';
      updateStatusMessage();
    }, durationMs || 3800);
  }
}

export function setHoveredLink(text) {
  const next = text || '';
  if (next === hoveredLinkText) return;
  hoveredLinkText = next;
  updateStatusMessage();
}

export function openPrompt(prefix) {
  if (!isMounted || !promptBarEl || !promptInputEl) return;
  isPromptOpenState = true;
  statusBarEl.classList.add('tm-hidden');
  promptBarEl.classList.add('open');
  promptPrefixEl.textContent = prefix || ':';
  promptInputEl.value = '';
  historyIdx = cmdHistory.length;
  promptInputEl.focus();
}

export function closePrompt() {
  if (!isMounted || !promptBarEl) return;
  isPromptOpenState = false;
  promptBarEl.classList.remove('open');
  statusBarEl.classList.remove('tm-hidden');
  if (promptInputEl) promptInputEl.blur();
}

export const isPromptOpen = () => isPromptOpenState;
export const searchDom = (q) => domSearch.search(q);
export const jumpDomSearch = (d) => domSearch.jump(d);
export const clearDomSearch = () => domSearch.clear();

function ensureChromeHost(themeId) {
  if (hostEl && hostEl.isConnected) {
    const ts = shadow.getElementById('tm-chrome-theme');
    if (ts) ts.textContent = buildShadowThemeCss(themeId);
    return;
  }

  hostEl = document.createElement('div');
  hostEl.id = 'terminal-mask-root';
  hostEl.setAttribute('data-tm-injected', 'true');
  shadow = hostEl.attachShadow({ mode: 'closed' });

  const themeStyle = document.createElement('style');
  themeStyle.id = 'tm-chrome-theme';
  themeStyle.textContent = buildShadowThemeCss(themeId);

  const style = document.createElement('style');
  style.textContent = CHROME_CSS;

  const topBar = document.createElement('div');
  topBar.className = 'tm-bar tm-top';

  const topLeft = document.createElement('div');
  topLeft.className = 'tm-group';
  topPathEl = document.createElement('span');
  topPathEl.className = 'tm-path';
  const userSpan = document.createElement('span');
  userSpan.textContent = 'user@terminal-mask: ';
  topHostSpan = document.createElement('span');
  topHostSpan.className = 'tm-path-host';
  topPathEl.appendChild(userSpan);
  topPathEl.appendChild(topHostSpan);
  topLeft.appendChild(topPathEl);

  const topRight = document.createElement('div');
  topRight.className = 'tm-group';

  tabDomEl = document.createElement('button');
  tabDomEl.type = 'button';
  tabDomEl.className = 'tm-tab';
  tabDomEl.title = 'Switch to Live DOM Mask (Alt+T)';
  tabDomEl.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    if (handlers.onCommand) handlers.onCommand(':mode dom');
  });

  tabTuiEl = document.createElement('button');
  tabTuiEl.type = 'button';
  tabTuiEl.className = 'tm-tab';
  tabTuiEl.title = 'Switch to TUI Reader Overlay (Alt+T)';
  tabTuiEl.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    if (handlers.onCommand) handlers.onCommand(':mode tui');
  });

  imgCycleBtn = document.createElement('button');
  imgCycleBtn.type = 'button';
  imgCycleBtn.className = 'tm-chip';
  imgCycleBtn.title = 'Cycle image mode (tags -> ascii -> hide -> show)';
  imgCycleBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    const idx = VALID_IMAGE_MODES.indexOf((currentResolved && currentResolved.imageMode) || 'tags');
    const next = VALID_IMAGE_MODES[(idx + 1) % VALID_IMAGE_MODES.length];
    if (handlers.onCommand) handlers.onCommand(`:img ${next}`);
  });

  themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'tm-chip';
  themeBtn.title = 'Cycle theme (stealth -> crt -> amber -> solarized)';
  themeBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    const idx = VALID_THEMES.indexOf((currentResolved && currentResolved.theme) || 'stealth');
    const next = VALID_THEMES[(idx + 1) % VALID_THEMES.length];
    if (handlers.onCommand) handlers.onCommand(`:theme ${next}`);
  });

  const offBtn = document.createElement('button');
  offBtn.type = 'button';
  offBtn.className = 'tm-chip danger';
  offBtn.textContent = '[x:off]';
  offBtn.title = 'Disable terminal-mask on this site (Alt+M)';
  offBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    if (handlers.onCommand) handlers.onCommand(':off');
  });

  topRight.appendChild(tabDomEl);
  topRight.appendChild(tabTuiEl);
  topRight.appendChild(imgCycleBtn);
  topRight.appendChild(themeBtn);
  topRight.appendChild(offBtn);
  topBar.appendChild(topLeft);
  topBar.appendChild(topRight);

  const bottomBar = document.createElement('div');
  bottomBar.className = 'tm-bar tm-bottom';

  statusBarEl = document.createElement('div');
  statusBarEl.style.cssText = 'display:flex;align-items:center;justify-content:space-between;width:100%;gap:10px;';

  const bottomLeft = document.createElement('div');
  bottomLeft.className = 'tm-group';
  statusModeEl = document.createElement('span');
  statusModeEl.className = 'tm-mode-pill';
  statusMsgEl = document.createElement('span');
  statusMsgEl.className = 'tm-status-msg';
  statusMsgEl.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    openPrompt(':');
  });
  bottomLeft.appendChild(statusModeEl);
  bottomLeft.appendChild(statusMsgEl);

  const bottomRight = document.createElement('div');
  bottomRight.className = 'tm-group';
  const cmdBtn = document.createElement('button');
  cmdBtn.type = 'button';
  cmdBtn.className = 'tm-chip';
  cmdBtn.textContent = ':cmd';
  cmdBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    openPrompt(':');
  });
  statusPosEl = document.createElement('span');
  statusPosEl.className = 'tm-status-pos';
  bottomRight.appendChild(cmdBtn);
  bottomRight.appendChild(statusPosEl);

  statusBarEl.appendChild(bottomLeft);
  statusBarEl.appendChild(bottomRight);

  promptBarEl = document.createElement('div');
  promptBarEl.className = 'tm-prompt-wrap';
  promptPrefixEl = document.createElement('span');
  promptPrefixEl.className = 'tm-prompt-prefix';
  promptPrefixEl.textContent = ':';
  promptInputEl = document.createElement('input');
  promptInputEl.className = 'tm-prompt-input';
  promptInputEl.type = 'text';
  promptInputEl.placeholder = 'mode dom|tui | theme crt | img ascii | exclude | open <url|#> | off | help';
  const promptHint = document.createElement('span');
  promptHint.className = 'tm-prompt-hint';
  promptHint.textContent = '[Enter: run • Esc: close]';

  promptInputEl.addEventListener('keydown', (ev) => {
    if (!ev.isTrusted) return;
    ev.stopPropagation();
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closePrompt();
      return;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (cmdHistory.length > 0) {
        historyIdx = Math.max(0, historyIdx - 1);
        promptInputEl.value = cmdHistory[historyIdx] || '';
      }
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (historyIdx < cmdHistory.length - 1) {
        historyIdx += 1;
        promptInputEl.value = cmdHistory[historyIdx] || '';
      } else {
        historyIdx = cmdHistory.length;
        promptInputEl.value = '';
      }
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const raw = promptInputEl.value.trim();
      const prefix = promptPrefixEl.textContent || ':';
      closePrompt();
      if (raw) {
        cmdHistory.push(raw);
        if (cmdHistory.length > 50) cmdHistory.shift();
        const full = raw.startsWith(':') || raw.startsWith('/') ? raw : prefix + raw;
        if (handlers.onCommand) handlers.onCommand(full);
      }
    }
  });

  promptBarEl.appendChild(promptPrefixEl);
  promptBarEl.appendChild(promptInputEl);
  promptBarEl.appendChild(promptHint);

  bottomBar.appendChild(statusBarEl);
  bottomBar.appendChild(promptBarEl);

  shadow.appendChild(themeStyle);
  shadow.appendChild(style);
  shadow.appendChild(topBar);
  shadow.appendChild(bottomBar);

  (document.body || document.documentElement).appendChild(hostEl);
}

export function showExcludedToast(pattern) {
  const existing = document.getElementById('terminal-mask-toast-root');
  if (existing) existing.remove();

  const toastHost = document.createElement('div');
  toastHost.id = 'terminal-mask-toast-root';
  toastHost.setAttribute('data-tm-injected', 'true');
  const sh = toastHost.attachShadow({ mode: 'closed' });
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;bottom:16px;right:16px;z-index:2147483647;' +
    'background:#0d1117;color:#c9d1d9;border:1px solid #d29922;' +
    'padding:10px 14px;font-family:ui-monospace,Consolas,Menlo,monospace;font-size:12px;' +
    'box-shadow:0 8px 24px rgba(0,0,0,0.5);';
  box.textContent = `terminal-mask: excluded by "${pattern}" (unexclude in extension popup)`;
  sh.appendChild(box);
  (document.body || document.documentElement).appendChild(toastHost);
  setTimeout(() => toastHost.remove(), 3200);
}

export function mountChrome(resolved, nextHandlers) {
  currentResolved = resolved;
  handlers = nextHandlers || handlers;
  isMounted = true;
  ensureChromeHost(resolved.theme);
  updateStatusBar();

  if (!scrollListener) {
    scrollListener = () => scheduleScrollUpdate();
    window.addEventListener('scroll', scrollListener, { passive: true });
  }

  if (!hoverListener) {
    hoverListener = (ev) => {
      if (!currentResolved || currentResolved.mode !== 'dom') return;
      const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (a === lastHoveredAnchor) return;
      lastHoveredAnchor = a;
      setHoveredLink(a ? `-> ${a.href}` : '');
    };
    document.addEventListener('mouseover', hoverListener, { passive: true });
  }
}

export function teardownChrome() {
  isMounted = false;
  isPromptOpenState = false;
  transientMsg = '';
  hoveredLinkText = '';
  lastHoveredAnchor = null;
  lastScrollLabel = '';
  lastTopPath = '';
  if (scrollRafId) {
    window.cancelAnimationFrame(scrollRafId);
    scrollRafId = 0;
  }
  if (transientTimer) {
    clearTimeout(transientTimer);
    transientTimer = null;
  }
  clearDomSearch();
  if (scrollListener) {
    window.removeEventListener('scroll', scrollListener);
    scrollListener = null;
  }
  if (hoverListener) {
    document.removeEventListener('mouseover', hoverListener);
    hoverListener = null;
  }
  if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
  hostEl = null;
  shadow = null;
  topHostSpan = null;
}
