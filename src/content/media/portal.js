import { buildShadowThemeCss } from '../../shared/themes.js';
import { createImageViewer } from './image-viewer.js';
import PORTAL_CSS from './portal.css';

let portalHost = null;
let portalShadow = null;
let themeStyleEl = null;
let layerEl = null;
let lightboxEl = null;
let layoutRafId = 0;
let listenersBound = false;
let intersectionObs = null;
let resizeObs = null;

// Map<id, { id, anchorEl, targetEl, wrapperEl, offsetX, offsetY, clampInBox, onCleanup }>
const entries = new Map();
let entryIdSeq = 0;

function getActiveThemeId() {
  return (
    (document.documentElement && document.documentElement.getAttribute('data-terminal-mask-theme')) ||
    'stealth'
  );
}

function ensurePortal() {
  const themeId = getActiveThemeId();
  if (portalHost && portalHost.isConnected && layerEl) {
    if (themeStyleEl) themeStyleEl.textContent = buildShadowThemeCss(themeId);
    return;
  }

  portalHost = document.createElement('div');
  portalHost.id = 'tm-media-portal';
  portalHost.setAttribute('data-tm-injected', 'true');
  portalShadow = portalHost.attachShadow({ mode: 'closed' });

  themeStyleEl = document.createElement('style');
  themeStyleEl.textContent = buildShadowThemeCss(themeId);

  const baseStyle = document.createElement('style');
  baseStyle.textContent = PORTAL_CSS;

  layerEl = document.createElement('div');
  layerEl.className = 'tm-portal-layer';

  portalShadow.appendChild(themeStyleEl);
  portalShadow.appendChild(baseStyle);
  portalShadow.appendChild(layerEl);
  (document.body || document.documentElement).appendChild(portalHost);

  if (!listenersBound) {
    listenersBound = true;
    window.addEventListener('scroll', schedulePortalLayout, { passive: true, capture: true });
    window.addEventListener('resize', schedulePortalLayout, { passive: true });
    document.addEventListener('transitionend', schedulePortalLayout, { passive: true, capture: true });
    document.addEventListener('pointerup', schedulePortalLayout, { passive: true, capture: true });
  }

  if (!intersectionObs && typeof IntersectionObserver === 'function') {
    intersectionObs = new IntersectionObserver(() => schedulePortalLayout(), {
      threshold: [0, 0.05, 0.25, 0.5, 1]
    });
  }
  if (!resizeObs && typeof ResizeObserver === 'function') {
    resizeObs = new ResizeObserver(() => schedulePortalLayout());
  }
}

export function syncPortalTheme() {
  if (themeStyleEl) {
    themeStyleEl.textContent = buildShadowThemeCss(getActiveThemeId());
  }
}

function layoutNow() {
  layoutRafId = 0;
  if (entries.size === 0 || !layerEl) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const topSafe = 36;
  const bottomSafe = vh - 40;

  // Phase 1 (Read): measure all anchor rects first
  const measurements = [];
  const deadIds = [];

  for (const [id, item] of entries) {
    if (!item.targetEl.isConnected || !item.anchorEl.isConnected) {
      deadIds.push(id);
      continue;
    }
    const rect = item.anchorEl.getBoundingClientRect();
    measurements.push({ item, rect });
  }

  // Phase 2 (Write): remove dead entries & position visible pills via translate3d
  for (let i = 0; i < deadIds.length; i += 1) {
    removePortalEntry(deadIds[i]);
  }

  for (let i = 0; i < measurements.length; i += 1) {
    const { item, rect } = measurements[i];
    const hidden =
      (rect.width < 2 && rect.height < 2) ||
      rect.bottom < topSafe ||
      rect.top > bottomSafe ||
      rect.right < 4 ||
      rect.left > vw - 4;

    if (hidden) {
      item.wrapperEl.classList.add('hidden');
      continue;
    }

    let x = rect.left + item.offsetX;
    let y = rect.top + item.offsetY;

    if (item.clampInBox) {
      const minY = Math.max(topSafe, rect.top + item.offsetY);
      const maxY = Math.max(minY, Math.min(bottomSafe - 30, rect.bottom - 34));
      y = Math.min(Math.max(y, minY), maxY);
    }

    x = Math.max(6, Math.min(x, vw - 120));
    y = Math.max(topSafe, Math.min(y, bottomSafe - 28));

    item.wrapperEl.classList.remove('hidden');
    if (item.clampInBox && rect.width >= 140) {
      item.wrapperEl.style.maxWidth = `${Math.max(140, Math.min(440, Math.round(rect.width - 12)))}px`;
    } else {
      item.wrapperEl.style.maxWidth = '';
    }
    item.wrapperEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }
}

export function schedulePortalLayout() {
  if (entries.size === 0 || layoutRafId) return;
  layoutRafId = window.requestAnimationFrame(layoutNow);
}

/**
 * Registers an overlay-proof UI element inside the closed Shadow DOM portal,
 * tracking `anchorEl`'s viewport position automatically.
 */
export function registerPortalEntry({
  anchorEl,
  targetEl,
  contentEl,
  offsetX = 0,
  offsetY = 0,
  clampInBox = false,
  onCleanup = null
}) {
  ensurePortal();
  entryIdSeq += 1;
  const id = `tm-p-${entryIdSeq}`;

  const wrapperEl = document.createElement('div');
  wrapperEl.className = 'tm-portal-item';
  wrapperEl.appendChild(contentEl);
  layerEl.appendChild(wrapperEl);

  entries.set(id, {
    id,
    anchorEl,
    targetEl: targetEl || anchorEl,
    wrapperEl,
    offsetX,
    offsetY,
    clampInBox,
    onCleanup
  });

  if (intersectionObs && anchorEl) {
    try {
      intersectionObs.observe(anchorEl);
    } catch (_) {
      // Ignore
    }
  }
  if (resizeObs && anchorEl) {
    try {
      resizeObs.observe(anchorEl);
    } catch (_) {
      // Ignore
    }
  }

  schedulePortalLayout();
  return id;
}

export function removePortalEntry(id) {
  const item = entries.get(id);
  if (!item) return;
  entries.delete(id);
  if (intersectionObs && item.anchorEl) {
    try {
      intersectionObs.unobserve(item.anchorEl);
    } catch (_) {
      // Ignore
    }
  }
  if (resizeObs && item.anchorEl) {
    try {
      resizeObs.unobserve(item.anchorEl);
    } catch (_) {
      // Ignore
    }
  }
  if (item.wrapperEl && item.wrapperEl.parentNode) {
    item.wrapperEl.parentNode.removeChild(item.wrapperEl);
  }
  if (typeof item.onCleanup === 'function') {
    try {
      item.onCleanup();
    } catch (_) {
      // Ignore cleanup errors
    }
  }
}

export function closePortalLightbox() {
  if (lightboxEl && lightboxEl.parentNode) {
    lightboxEl.parentNode.removeChild(lightboxEl);
  }
  lightboxEl = null;
}

export function openPortalLightbox({ src, alt, href, displayName, initialBaseWidth }) {
  ensurePortal();
  closePortalLightbox();

  lightboxEl = document.createElement('div');
  lightboxEl.className = 'tm-lightbox';
  lightboxEl.addEventListener('click', (ev) => {
    if (ev.target === lightboxEl) {
      ev.preventDefault();
      ev.stopPropagation();
      closePortalLightbox();
    }
  });

  const viewer = createImageViewer({
    src,
    alt: alt || '',
    displayName,
    href: href || '',
    openNameInNewTab: true,
    classPrefix: 'tm',
    initialBaseWidth: initialBaseWidth || 420,
    maxBaseWidth: Math.round(window.innerWidth * 0.78),
    onCollapse: () => closePortalLightbox()
  });

  lightboxEl.appendChild(viewer);
  portalShadow.appendChild(lightboxEl);
}

export function teardownPortal() {
  if (layoutRafId) {
    window.cancelAnimationFrame(layoutRafId);
    layoutRafId = 0;
  }
  closePortalLightbox();
  for (const id of Array.from(entries.keys())) {
    removePortalEntry(id);
  }
  if (listenersBound) {
    listenersBound = false;
    window.removeEventListener('scroll', schedulePortalLayout, { capture: true });
    window.removeEventListener('resize', schedulePortalLayout);
    document.removeEventListener('transitionend', schedulePortalLayout, { capture: true });
    document.removeEventListener('pointerup', schedulePortalLayout, { capture: true });
  }
  if (intersectionObs) {
    intersectionObs.disconnect();
    intersectionObs = null;
  }
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
  if (portalHost && portalHost.parentNode) {
    portalHost.parentNode.removeChild(portalHost);
  }
  portalHost = null;
  portalShadow = null;
  themeStyleEl = null;
  layerEl = null;
}
