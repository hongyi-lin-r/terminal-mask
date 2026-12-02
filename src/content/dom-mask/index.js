import {
  applyMediaBatch,
  collectMediaBatch,
  mountMedia,
  scanMediaTree,
  setMediaMode,
  teardownMedia,
  updateMediaTheme
} from '../media/index.js';
import {
  applySolidSurfaceWrites,
  clearSolidSurfaces,
  collectSolidSurfaceWrites,
  markSolidSurfaces
} from './surfaces.js';
import { compactRawUriLinks, restoreRawUriLinks } from './uri-compactor.js';

let observer = null;
let observedBody = null;
let docObserver = null;
let scanTimer = null;
let scanIdleId = 0;
const pendingNodes = new Set();
let isActive = false;

// Tab disguise state
let originalTitle = null;
let originalFavicons = null;
let disguiseActive = false;
let disguiseTitleCurrent = '';
let titleObserver = null;

const TERMINAL_FAVICON_DATA_URL =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="5" fill="#0d1117" stroke="#30363d" stroke-width="2"/>' +
      '<path d="M7 11l6 5-6 5" fill="none" stroke="#3fb950" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<line x1="16" y1="21" x2="25" y2="21" stroke="#58a6ff" stroke-width="3" stroke-linecap="round"/>' +
    '</svg>'
  );

function computeDisguiseTitle() {
  const host = (window.location.hostname || 'local').replace(/^www\./, '');
  const seg = (window.location.pathname || '/').split('/').filter(Boolean).slice(-1)[0] || 'index';
  return `zsh — ~/${host}/${seg.slice(0, 20)}.log`;
}

export function applyTabDisguise(enabled) {
  if (enabled && !disguiseActive) {
    originalTitle = document.title;
    disguiseTitleCurrent = computeDisguiseTitle();
    document.title = disguiseTitleCurrent;

    const iconLinks = Array.from(document.querySelectorAll('link[rel*="icon"]'));
    originalFavicons = iconLinks.map((el) => ({ el, href: el.getAttribute('href') }));
    if (iconLinks.length > 0) {
      iconLinks.forEach((el) => el.setAttribute('href', TERMINAL_FAVICON_DATA_URL));
    } else if (document.head) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.href = TERMINAL_FAVICON_DATA_URL;
      link.setAttribute('data-tm-injected-favicon', 'true');
      document.head.appendChild(link);
    }

    const headTarget = document.head || document.documentElement;
    if (headTarget && !titleObserver) {
      titleObserver = new MutationObserver(() => {
        if (disguiseActive && document.title !== disguiseTitleCurrent) {
          originalTitle = document.title;
          document.title = disguiseTitleCurrent;
        }
      });
      titleObserver.observe(headTarget, { childList: true, characterData: true, subtree: true });
    }
    disguiseActive = true;
  } else if (enabled && disguiseActive) {
    const nextTitle = computeDisguiseTitle();
    if (nextTitle !== disguiseTitleCurrent) {
      disguiseTitleCurrent = nextTitle;
      document.title = disguiseTitleCurrent;
    }
  } else if (!enabled && disguiseActive) {
    disguiseActive = false;
    disguiseTitleCurrent = '';
    if (titleObserver) {
      titleObserver.disconnect();
      titleObserver = null;
    }
    if (originalTitle !== null) {
      document.title = originalTitle;
      originalTitle = null;
    }
    if (originalFavicons) {
      originalFavicons.forEach(({ el, href }) => {
        if (el.isConnected) {
          if (href === null) el.removeAttribute('href');
          else el.setAttribute('href', href);
        }
      });
      originalFavicons = null;
    }
    document.querySelectorAll('link[data-tm-injected-favicon="true"]').forEach((el) => el.remove());
  }
}

function hasQueuedAncestor(node, set) {
  let cur = node.parentElement;
  while (cur) {
    if (set.has(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function flushPendingScan() {
  scanTimer = null;
  scanIdleId = 0;
  if (!isActive) {
    pendingNodes.clear();
    return;
  }
  const batch = Array.from(pendingNodes);
  pendingNodes.clear();
  const batchSet = new Set(batch);
  const roots = [];
  for (let i = 0; i < batch.length; i += 1) {
    const node = batch[i];
    if (!node.isConnected || hasQueuedAncestor(node, batchSet)) continue;
    roots.push(node);
  }
  if (roots.length === 0) return;

  // Phase 1 (Read): collect all measurements across the whole batch before mutating DOM
  const classifiedMedia = collectMediaBatch(roots);
  const surfaceWrites = collectSolidSurfaceWrites(roots);

  // Phase 2 (Write): apply all mutations together with zero read/write interleaving
  applyMediaBatch(classifiedMedia);
  applySolidSurfaceWrites(surfaceWrites);
  for (let i = 0; i < roots.length; i += 1) {
    compactRawUriLinks(roots[i]);
  }
}

function schedulePendingScan() {
  if (scanTimer || scanIdleId) return;
  if (typeof window.requestIdleCallback === 'function') {
    scanIdleId = window.requestIdleCallback(flushPendingScan, { timeout: 220 });
  } else {
    scanTimer = setTimeout(flushPendingScan, 140);
  }
}

function bindBodyObserver() {
  if (!document.body) return;
  if (observer && observedBody === document.body) return;
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  observedBody = document.body;
  observer = new MutationObserver((mutations) => {
    if (!isActive) return;
    for (let i = 0; i < mutations.length; i += 1) {
      const added = mutations[i].addedNodes;
      for (let j = 0; j < added.length; j += 1) {
        const node = added[j];
        if (
          node.nodeType === 1 &&
          node.id !== 'terminal-mask-root' &&
          node.id !== 'terminal-mask-tui-root' &&
          node.id !== 'tm-hover-preview-host' &&
          node.id !== 'tm-media-portal' &&
          node.getAttribute('data-tm-injected') !== 'true'
        ) {
          pendingNodes.add(node);
        }
      }
    }
    if (pendingNodes.size > 0) schedulePendingScan();
  });
  observer.observe(observedBody, { childList: true, subtree: true });
}

function startObserver() {
  bindBodyObserver();
  // Detect Turbo/Hotwire-style <body> replacements and rebind immediately
  if (!docObserver && document.documentElement) {
    docObserver = new MutationObserver(() => {
      if (!isActive) return;
      if (document.body && document.body !== observedBody) {
        bindBodyObserver();
        pendingNodes.add(document.body);
        schedulePendingScan();
      }
    });
    docObserver.observe(document.documentElement, { childList: true });
  }
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  observedBody = null;
  if (docObserver) {
    docObserver.disconnect();
    docObserver = null;
  }
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (scanIdleId && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(scanIdleId);
    scanIdleId = 0;
  }
  pendingNodes.clear();
}

export function mountDomMask(resolved) {
  isActive = true;
  const html = document.documentElement;
  if (html) {
    html.setAttribute('data-terminal-mask', 'dom');
    html.setAttribute('data-terminal-mask-theme', resolved.theme || 'stealth');
    const useScanlines = resolved.crtScanlines && (resolved.theme === 'crt' || resolved.theme === 'amber');
    html.setAttribute('data-terminal-mask-scanlines', useScanlines ? '1' : '0');
  }

  if (document.body) {
    markSolidSurfaces(document.body);
    compactRawUriLinks(document.body);
  }
  mountMedia(resolved.imageMode);
  startObserver();
  applyTabDisguise(Boolean(resolved.disguiseTab));
}

export function updateDomMask(resolved) {
  if (!isActive) {
    mountDomMask(resolved);
    return;
  }
  const html = document.documentElement;
  if (html) {
    html.setAttribute('data-terminal-mask-theme', resolved.theme || 'stealth');
    const useScanlines = resolved.crtScanlines && (resolved.theme === 'crt' || resolved.theme === 'amber');
    html.setAttribute('data-terminal-mask-scanlines', useScanlines ? '1' : '0');
  }
  bindBodyObserver();
  if (document.body) {
    markSolidSurfaces(document.body);
    compactRawUriLinks(document.body);
  }
  setMediaMode(resolved.imageMode);
  updateMediaTheme();
  if (document.body) scanMediaTree(document.body);
  applyTabDisguise(Boolean(resolved.disguiseTab));
}

export function teardownDomMask() {
  isActive = false;
  stopObserver();
  clearSolidSurfaces();
  restoreRawUriLinks();
  teardownMedia();
  const html = document.documentElement;
  if (html && html.getAttribute('data-terminal-mask') === 'dom') {
    html.removeAttribute('data-terminal-mask');
    html.removeAttribute('data-terminal-mask-scanlines');
    html.removeAttribute('data-terminal-mask-theme');
  }
  applyTabDisguise(false);
}
