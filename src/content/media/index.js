import { extractDisplayName, formatMediaLabel } from '../../shared/media-labels.js';
import {
  ensureSvgFilters,
  observeForLazyAscii,
  teardownAsciiDither,
  tryRenderAsciiCanvas
} from './ascii-dither.js';
import { hidePreview, positionPreview, removePreviewBox, showPreview } from './hover-preview.js';
import { createImageViewer } from './image-viewer.js';
import { buildVideoPipBar, guardHiddenVideo, teardownVideoBindings } from './video-pip.js';

let activeImageMode = 'tags';
let isMounted = false;
let processedMedia = new WeakSet();
let mediaIdCounter = 0;

function getTagUpper(el) {
  return (el && el.tagName ? el.tagName : '').toUpperCase();
}

function firstSrcsetCandidate(el) {
  const srcset =
    (el.getAttribute && (el.getAttribute('srcset') || el.getAttribute('data-srcset'))) || '';
  if (!srcset) return '';
  const first = srcset.split(',')[0];
  if (!first) return '';
  return first.trim().split(/\s+/)[0] || '';
}

function resolveLiveMediaSrc(el) {
  if (!el) return '';
  return (
    el.currentSrc ||
    el.src ||
    (el.getAttribute &&
      (el.getAttribute('src') ||
        el.getAttribute('data-src') ||
        el.getAttribute('data-lazy-src') ||
        el.getAttribute('data-original'))) ||
    firstSrcsetCandidate(el) ||
    ''
  );
}

function getMediaId(el) {
  let id = el.getAttribute('data-tm-media-id');
  if (!id) {
    mediaIdCounter += 1;
    id = `tm-m-${mediaIdCounter}`;
    el.setAttribute('data-tm-media-id', id);
  }
  return id;
}

function removeInjectedSiblings(el) {
  const id = el.getAttribute('data-tm-media-id');
  if (!id) return;
  let next = el.nextElementSibling;
  while (next && next.getAttribute('data-tm-injected') === 'true' && next.getAttribute('data-tm-for') === id) {
    const toRemove = next;
    next = next.nextElementSibling;
    toRemove.remove();
  }
}

function readElementDimensions(el) {
  if (getTagUpper(el) === 'IMG') {
    const attrW = el.clientWidth || el.naturalWidth || el.width || 0;
    const attrH = el.clientHeight || el.naturalHeight || el.height || 0;
    if (attrW > 0 && attrH > 0) return { w: Math.round(attrW), h: Math.round(attrH) };
  }
  const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
  return {
    w: Math.round(rect.width || el.clientWidth || el.width || el.naturalWidth || 0),
    h: Math.round(rect.height || el.clientHeight || el.height || el.naturalHeight || 0)
  };
}

function classifyMediaReadOnly(el) {
  if (!el || el.nodeType !== 1) return null;
  if (
    el.id === 'terminal-mask-svg-filters' ||
    (el.closest &&
      (el.closest('#terminal-mask-root') ||
        el.closest('#terminal-mask-tui-root') ||
        el.closest('#tm-hover-preview-host') ||
        el.closest('#terminal-mask-svg-filters') ||
        el.closest('.tm-img-viewer')))
  ) {
    return null;
  }

  const tag = getTagUpper(el);
  if (tag === 'IMG') {
    const { w, h } = readElementDimensions(el);
    return { el, tag, kind: w > 0 && h > 0 && w <= 36 && h <= 36 ? 'icon' : 'content', w, h };
  }
  if (tag === 'VIDEO' || tag === 'IFRAME') {
    const { w, h } = readElementDimensions(el);
    return { el, tag, kind: 'content', w, h };
  }
  if (tag === 'SVG') {
    const { w, h } = readElementDimensions(el);
    return w >= 96 && h >= 96 ? { el, tag, kind: 'content', w, h } : null;
  }
  return null;
}

function renderAsciiForImg(el, mediaId, hintW) {
  if (!isMounted || activeImageMode !== 'ascii' || !el.isConnected) return;
  const asciiText = tryRenderAsciiCanvas(el, hintW);
  if (asciiText) {
    removeInjectedSiblings(el);
    el.setAttribute('data-tm-media-state', 'ascii-canvas');
    const pre = document.createElement('pre');
    pre.className = 'tm-ascii-art';
    pre.setAttribute('data-tm-injected', 'true');
    pre.setAttribute('data-tm-for', mediaId);
    pre.title = 'Click to toggle original image';
    pre.textContent = asciiText;
    pre.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      pre.remove();
      el.setAttribute('data-tm-media-state', 'expanded');
    });
    el.insertAdjacentElement('afterend', pre);
  } else {
    el.setAttribute('data-tm-media-state', 'dither');
  }
}

function applyClassifiedMedia(item) {
  const { el, tag, kind, w, h } = item;
  if (!isMounted || !el.isConnected) return;

  const mediaId = getMediaId(el);
  const prevMode = el.getAttribute('data-tm-applied-mode');
  if (prevMode === activeImageMode && el.getAttribute('data-tm-media-state') !== 'expanded') {
    return;
  }

  removeInjectedSiblings(el);
  el.setAttribute('data-tm-applied-mode', activeImageMode);

  if (kind === 'icon') {
    el.setAttribute('data-tm-media-state', activeImageMode === 'hide' ? 'hidden' : 'icon');
    return;
  }

  if (activeImageMode === 'show') {
    el.setAttribute('data-tm-media-state', 'show');
    return;
  }

  if (activeImageMode === 'hide') {
    el.setAttribute('data-tm-media-state', 'hidden');
    if (tag === 'VIDEO') guardHiddenVideo(el);
    return;
  }

  if (activeImageMode === 'ascii') {
    el.setAttribute('data-tm-media-state', 'dither');
    if (tag === 'IMG') {
      observeForLazyAscii(el, (target) => renderAsciiForImg(target, getMediaId(target), target.naturalWidth || w || 320));
    }
    return;
  }

  const initialSrc = resolveLiveMediaSrc(el);
  const alt = el.getAttribute('alt') || el.getAttribute('aria-label') || el.getAttribute('title') || '';
  const label = formatMediaLabel(tag, alt, initialSrc);

  if (tag === 'VIDEO') {
    el.setAttribute('data-tm-media-state', 'vid-collapsed');
    const videoBar = buildVideoPipBar(el, mediaId, label);
    el.insertAdjacentElement('afterend', videoBar);
    return;
  }

  el.setAttribute('data-tm-media-state', 'collapsed');

  const badge = document.createElement('span');
  badge.className = 'tm-media-tag';
  badge.setAttribute('data-tm-injected', 'true');
  badge.setAttribute('data-tm-for', mediaId);
  badge.textContent = label;
  badge.title = tag === 'IMG'
    ? 'Hover to preview • Click to expand & zoom'
    : 'Click to expand media inline';

  if (tag === 'IMG') {
    badge.addEventListener('mouseenter', (ev) => {
      const liveSrc = resolveLiveMediaSrc(el);
      if (!liveSrc) return;
      const dimsW = el.naturalWidth || w || 0;
      const dimsH = el.naturalHeight || h || 0;
      const dims = dimsW && dimsH ? ` (${dimsW}x${dimsH})` : '';
      const caption = `${extractDisplayName(alt, liveSrc)}${dims}`;
      showPreview(liveSrc, caption, ev);
    });
    badge.addEventListener('mousemove', (ev) => positionPreview(ev));
    badge.addEventListener('mouseleave', hidePreview);
  }

  badge.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    hidePreview();

    if (tag === 'IMG') {
      const liveSrc = resolveLiveMediaSrc(el);
      if (liveSrc) {
        badge.setAttribute('data-tm-hidden', '1');
        const parentLink = el.closest ? el.closest('a[href]') : null;
        const viewer = createImageViewer({
          src: liveSrc,
          alt,
          href: parentLink ? parentLink.href : '',
          openNameInNewTab: !parentLink || parentLink.target === '_blank',
          classPrefix: 'tm',
          mediaId,
          initialBaseWidth: el.naturalWidth || el.width || w || 320,
          maxBaseWidth: Math.round(window.innerWidth * 0.72),
          onCollapse: () => {
            viewer.remove();
            badge.removeAttribute('data-tm-hidden');
          }
        });
        badge.insertAdjacentElement('afterend', viewer);
        return;
      }
    }

    if (el.getAttribute('data-tm-media-state') === 'expanded') {
      el.setAttribute('data-tm-media-state', 'collapsed');
      badge.textContent = label;
    } else {
      el.setAttribute('data-tm-media-state', 'expanded');
      badge.textContent = `[HIDE ${tag === 'VIDEO' ? 'VID' : 'MEDIA'}]`;
    }
  });

  el.insertAdjacentElement('afterend', badge);

  if (tag === 'IMG' && !el.complete && !el.getAttribute('data-tm-load-bound')) {
    el.setAttribute('data-tm-load-bound', '1');
    el.addEventListener(
      'load',
      () => {
        if (isMounted && el.isConnected) {
          processedMedia.delete(el);
          el.removeAttribute('data-tm-applied-mode');
          const reclassified = classifyMediaReadOnly(el);
          if (reclassified) {
            processedMedia.add(el);
            applyClassifiedMedia(reclassified);
          }
        }
      },
      { once: true }
    );
  }
}

export function collectMediaBatch(roots) {
  if (!isMounted || !roots || roots.length === 0) return [];
  const classified = [];
  for (let r = 0; r < roots.length; r += 1) {
    const rootNode = roots[r];
    if (!rootNode) continue;
    if (rootNode.nodeType === 1 && /^(IMG|VIDEO|IFRAME|SVG)$/.test(getTagUpper(rootNode))) {
      if (!processedMedia.has(rootNode)) {
        processedMedia.add(rootNode);
        const item = classifyMediaReadOnly(rootNode);
        if (item) classified.push(item);
      }
    }
    if (rootNode.querySelectorAll) {
      const nodes = rootNode.querySelectorAll('img, video, iframe, svg');
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i];
        if (processedMedia.has(el)) continue;
        processedMedia.add(el);
        const item = classifyMediaReadOnly(el);
        if (item) classified.push(item);
      }
    }
  }
  return classified;
}

export function applyMediaBatch(classified) {
  if (!isMounted || !classified) return;
  for (let i = 0; i < classified.length; i += 1) {
    applyClassifiedMedia(classified[i]);
  }
}

export function scanMediaTree(rootNode) {
  if (!isMounted || !rootNode) return;
  const classified = collectMediaBatch([rootNode]);
  applyMediaBatch(classified);
}

export function mountMedia(imageMode) {
  activeImageMode = imageMode || 'tags';
  isMounted = true;
  processedMedia = new WeakSet();
  ensureSvgFilters();
  if (document.body) scanMediaTree(document.body);
}

export function setMediaMode(imageMode) {
  const next = imageMode || 'tags';
  if (activeImageMode === next && isMounted) return;
  activeImageMode = next;
  if (!isMounted) return;
  teardownAsciiDither();
  teardownVideoBindings();
  ensureSvgFilters();
  processedMedia = new WeakSet();
  document.querySelectorAll('[data-tm-media-id]').forEach((el) => {
    el.removeAttribute('data-tm-applied-mode');
    el.removeAttribute('data-tm-media-state');
  });
  document
    .querySelectorAll('[data-tm-injected="true"].tm-media-tag, [data-tm-injected="true"].tm-ascii-art, [data-tm-injected="true"].tm-img-viewer, [data-tm-injected="true"].tm-video-bar')
    .forEach((n) => n.remove());
  hidePreview();
  if (document.body) scanMediaTree(document.body);
}

export function teardownMedia() {
  isMounted = false;
  processedMedia = new WeakSet();
  hidePreview();
  removePreviewBox();
  teardownAsciiDither();
  teardownVideoBindings();
  document
    .querySelectorAll('[data-tm-injected="true"].tm-media-tag, [data-tm-injected="true"].tm-ascii-art, [data-tm-injected="true"].tm-img-viewer, [data-tm-injected="true"].tm-video-bar')
    .forEach((n) => n.remove());
  document.querySelectorAll('[data-tm-media-id]').forEach((el) => {
    if (el.getAttribute('data-tm-orig-disable-pip') === '1') {
      el.disablePictureInPicture = true;
      el.setAttribute('disablepictureinpicture', '');
      el.removeAttribute('data-tm-orig-disable-pip');
    }
    el.removeAttribute('data-tm-media-id');
    el.removeAttribute('data-tm-applied-mode');
    el.removeAttribute('data-tm-media-state');
    el.removeAttribute('data-tm-load-bound');
    el.removeAttribute('data-tm-pip-bound');
    el.removeAttribute('data-tm-pip-entering');
    el.removeAttribute('data-tm-paused-by-mask');
  });
}
