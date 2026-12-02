import { isSafeNavigableUrl } from '../../shared/exclusions.js';
import { buildShadowThemeCss } from '../../shared/themes.js';
import { extractTuiDocument } from '../../shared/tui-extractor.js';
import { createTextSearch } from '../chrome/search.js';
import { applyTabDisguise } from '../dom-mask/index.js';
import { createImageViewer } from '../media/image-viewer.js';
import { attachCollapsedPlayGuard, triggerVideoPiP } from '../media/video-pip.js';
import { setShowRefs } from '../state.js';
import TUI_CSS from './tui.css';

let hostEl = null;
let shadow = null;
let viewportEl = null;
let contentEl = null;
let previewEl = null;
let isActiveState = false;
let fullPageScope = false;
let currentRefs = [];
let mediaRegistry = [];
let currentResolved = null;
let hoveredLinkEl = null;
let hoveredMediaEl = null;
let onStatusChange = null;
let onLinkHover = null;
let tuiMediaAbort = null;
let tuiMutationObserver = null;
let tuiMutationTimer = null;
let lastRenderKey = '';

const tuiSearch = createTextSearch({
  getRoot: () => contentEl,
  markClass: 'tui-search-hit',
  currentClass: 'current',
  maxNodes: 800
});

function showTuiPreview(src, label, event) {
  if (!previewEl || !src) return;
  const cap = previewEl.querySelector('.tui-preview-cap');
  const img = previewEl.querySelector('img');
  cap.textContent = label || src;
  if (img.src !== src) img.src = src;
  previewEl.style.display = 'block';
  positionTuiPreview(event);
}

function positionTuiPreview(event) {
  if (!previewEl || previewEl.style.display === 'none' || !event) return;
  const margin = 14;
  let x = event.clientX + margin;
  let y = event.clientY + margin;
  const rect = previewEl.getBoundingClientRect();
  if (x + rect.width > window.innerWidth - 12) x = Math.max(12, event.clientX - rect.width - margin);
  if (y + rect.height > window.innerHeight - 40) y = Math.max(36, event.clientY - rect.height - margin);
  previewEl.style.left = `${x}px`;
  previewEl.style.top = `${y}px`;
}

function hideTuiPreview() {
  if (previewEl) previewEl.style.display = 'none';
}

function openTuiImgViewer(badge, item) {
  badge.style.display = 'none';
  const viewer = createImageViewer({
    src: item.src,
    alt: item.alt,
    displayName: item.alt || item.label.replace(/^\[IMG:\s*|\]$/g, '') || 'image',
    href: item.href,
    openNameInNewTab: true,
    classPrefix: 'tui',
    initialBaseWidth: 420,
    maxBaseWidth: 720,
    onCollapse: () => {
      viewer.remove();
      badge.style.display = '';
    }
  });
  badge.insertAdjacentElement('afterend', viewer);
}

function ensureHost(themeId) {
  if (hostEl && hostEl.isConnected) {
    const themeStyle = shadow.getElementById('tui-theme-style');
    if (themeStyle) themeStyle.textContent = buildShadowThemeCss(themeId);
    return;
  }

  hostEl = document.createElement('div');
  hostEl.id = 'terminal-mask-tui-root';
  hostEl.setAttribute('data-tm-injected', 'true');
  shadow = hostEl.attachShadow({ mode: 'closed' });

  const themeStyle = document.createElement('style');
  themeStyle.id = 'tui-theme-style';
  themeStyle.textContent = buildShadowThemeCss(themeId);

  const baseStyle = document.createElement('style');
  baseStyle.textContent = TUI_CSS;

  viewportEl = document.createElement('div');
  viewportEl.className = 'tui-viewport';
  viewportEl.setAttribute('tabindex', '-1');

  contentEl = document.createElement('div');
  contentEl.className = 'tui-container';
  viewportEl.appendChild(contentEl);

  previewEl = document.createElement('div');
  previewEl.className = 'tui-preview';
  const previewCap = document.createElement('div');
  previewCap.className = 'tui-preview-cap';
  const previewImg = document.createElement('img');
  previewImg.alt = '';
  previewEl.appendChild(previewCap);
  previewEl.appendChild(previewImg);

  viewportEl.addEventListener(
    'scroll',
    () => {
      if (typeof onStatusChange === 'function') onStatusChange();
    },
    { passive: true }
  );

  contentEl.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    const target = ev.target;
    if (!target || typeof target.closest !== 'function') return;

    const linkEl = target.closest('a.tui-link[data-ref-id]');
    if (linkEl) {
      ev.preventDefault();
      activateTuiRef(Number(linkEl.getAttribute('data-ref-id')), ev.metaKey || ev.ctrlKey);
      return;
    }

    const refBtn = target.closest('button.tui-btn[data-ref-id]');
    if (refBtn) {
      ev.preventDefault();
      activateTuiRef(Number(refBtn.getAttribute('data-ref-id')), false);
      return;
    }

    const mediaBadge = target.closest('.tui-media-tag[data-media-idx]');
    if (mediaBadge) {
      ev.preventDefault();
      ev.stopPropagation();
      hideTuiPreview();
      const item = mediaRegistry[Number(mediaBadge.getAttribute('data-media-idx'))];
      if (item && item.src) openTuiImgViewer(mediaBadge, item);
    }
  });

  contentEl.addEventListener(
    'mouseover',
    (ev) => {
      const target = ev.target;
      if (!target || typeof target.closest !== 'function') return;

      const linkEl = target.closest('a.tui-link[data-ref-id]');
      if (linkEl !== hoveredLinkEl) {
        hoveredLinkEl = linkEl;
        if (typeof onLinkHover === 'function') {
          if (linkEl) {
            const refId = linkEl.getAttribute('data-ref-id');
            onLinkHover(`[${refId}] -> ${linkEl.getAttribute('data-href') || linkEl.textContent}`);
          } else {
            onLinkHover('');
          }
        }
      }

      const mediaBadge = target.closest('.tui-media-tag[data-media-idx]');
      if (mediaBadge !== hoveredMediaEl) {
        hoveredMediaEl = mediaBadge;
        if (mediaBadge) {
          const item = mediaRegistry[Number(mediaBadge.getAttribute('data-media-idx'))];
          if (item && item.src) showTuiPreview(item.src, item.label, ev);
        } else {
          hideTuiPreview();
        }
      }
    },
    { passive: true }
  );

  contentEl.addEventListener(
    'mousemove',
    (ev) => {
      if (hoveredMediaEl) positionTuiPreview(ev);
    },
    { passive: true }
  );

  contentEl.addEventListener(
    'mouseleave',
    () => {
      if (hoveredLinkEl) {
        hoveredLinkEl = null;
        if (typeof onLinkHover === 'function') onLinkHover('');
      }
      if (hoveredMediaEl) {
        hoveredMediaEl = null;
        hideTuiPreview();
      }
    },
    { passive: true }
  );

  shadow.appendChild(themeStyle);
  shadow.appendChild(baseStyle);
  shadow.appendChild(viewportEl);
  shadow.appendChild(previewEl);

  (document.body || document.documentElement).appendChild(hostEl);
}

function appendMediaElement(parent, segOrBlock) {
  const imgMode = (currentResolved && currentResolved.imageMode) || 'tags';
  if (imgMode === 'hide') return;

  if (segOrBlock.mediaType === 'VIDEO') {
    const videoEl = segOrBlock.element;
    const cleanBase = (segOrBlock.text || '[VID: video]').replace(/\]$/, '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tui-vid-btn';

    const refreshVid = (extraMsg) => {
      const inPip = Boolean(videoEl && document.pictureInPictureElement === videoEl);
      btn.classList.toggle('in-pip', inPip);
      if (extraMsg) btn.textContent = `${cleanBase} • ${extraMsg}]`;
      else if (inPip) btn.textContent = `${cleanBase} • IN PiP (click to exit)]`;
      else btn.textContent = `${cleanBase} • click for PiP]`;
    };
    refreshVid();

    if (videoEl && tuiMediaAbort) {
      attachCollapsedPlayGuard(videoEl, tuiMediaAbort.signal);
      videoEl.addEventListener('enterpictureinpicture', () => refreshVid(), { signal: tuiMediaAbort.signal });
      videoEl.addEventListener('leavepictureinpicture', () => refreshVid(), { signal: tuiMediaAbort.signal });
    }

    btn.addEventListener('click', (ev) => {
      if (!ev.isTrusted) return;
      ev.preventDefault();
      ev.stopPropagation();
      triggerVideoPiP(videoEl, (msg) => refreshVid(msg));
    });

    parent.appendChild(btn);
    return;
  }

  const src = segOrBlock.src || '';
  const label = segOrBlock.text || '[IMG]';

  if ((imgMode === 'show' || imgMode === 'ascii') && src) {
    const img = document.createElement('img');
    img.className = 'tui-media-expanded' + (imgMode === 'ascii' ? ' dither' : '');
    img.src = src;
    img.alt = segOrBlock.alt || '';
    parent.appendChild(img);
    return;
  }

  const badge = document.createElement('span');
  badge.className = 'tui-media-tag';
  badge.textContent = label;
  badge.title = src ? 'Hover to preview • Click to expand & zoom' : label;

  if (src) {
    const idx = mediaRegistry.length;
    mediaRegistry.push({ src, alt: segOrBlock.alt || '', href: segOrBlock.href || '', label });
    badge.setAttribute('data-media-idx', String(idx));
  }
  parent.appendChild(badge);
}

function renderSegments(container, segments) {
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (seg.type === 'text') {
      container.appendChild(document.createTextNode(seg.text));
    } else if (seg.type === 'br') {
      container.appendChild(document.createElement('br'));
    } else if (seg.type === 'code') {
      const el = document.createElement('span');
      el.className = 'tui-inline-code';
      el.textContent = seg.text;
      container.appendChild(el);
    } else if (seg.type === 'strong') {
      const el = document.createElement('span');
      el.className = 'tui-strong';
      el.textContent = seg.text;
      container.appendChild(el);
    } else if (seg.type === 'link') {
      const a = document.createElement('a');
      a.className = 'tui-link';
      a.textContent = seg.text;
      a.href = seg.href || '#';
      a.setAttribute('data-ref-id', String(seg.ref));
      if (seg.href) a.setAttribute('data-href', seg.href);
      container.appendChild(a);
      if (currentResolved && currentResolved.showRefs) {
        const refTag = document.createElement('span');
        refTag.className = 'tui-ref';
        refTag.textContent = `[${seg.ref}]`;
        container.appendChild(refTag);
      }
    } else if (seg.type === 'button') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tui-btn';
      btn.textContent = `[${seg.ref}: ${seg.text}]`;
      btn.setAttribute('data-ref-id', String(seg.ref));
      container.appendChild(btn);
    } else if (seg.type === 'media') {
      appendMediaElement(container, seg);
    }
  }
}

function createRow(lineNum, showLineNumbers, bodyEl) {
  const row = document.createElement('div');
  row.className = 'tui-row';
  if (showLineNumbers) {
    const gutter = document.createElement('div');
    gutter.className = 'tui-gutter';
    gutter.textContent = String(lineNum).padStart(3, '0');
    row.appendChild(gutter);
  }
  bodyEl.classList.add('tui-body');
  row.appendChild(bodyEl);
  return row;
}

function pickExtractionRoot() {
  if (fullPageScope || !document.body) return { root: document.body, scope: 'full' };
  const modal = document.querySelector('[aria-modal="true"], dialog[open]');
  if (modal && modal.id !== 'terminal-mask-root' && modal.id !== 'terminal-mask-tui-root') {
    if ((modal.textContent || '').trim().length >= 120) return { root: modal, scope: 'modal' };
  }
  const primary = document.querySelector('main, [role="main"], article');
  if (primary && (primary.textContent || '').trim().length >= 180) {
    return { root: primary, scope: 'main' };
  }
  return { root: document.body, scope: 'full' };
}

function computeRenderKey(resolved) {
  return [
    (resolved && resolved.imageMode) || 'tags',
    resolved && resolved.showLineNumbers === false ? '0' : '1',
    resolved && resolved.showRefs ? '1' : '0',
    fullPageScope ? 'full' : 'auto',
    window.location.href
  ].join('|');
}

function resetTuiMediaAbort() {
  if (tuiMediaAbort) {
    tuiMediaAbort.abort();
  }
  tuiMediaAbort = new AbortController();
}

function guardAllPageVideosInTui() {
  if (!tuiMediaAbort || !document.body) return;
  const videos = document.body.querySelectorAll('video');
  for (let i = 0; i < videos.length; i += 1) {
    attachCollapsedPlayGuard(videos[i], tuiMediaAbort.signal);
  }
}

function startTuiMutationObserver() {
  if (tuiMutationObserver || !document.body) return;
  tuiMutationObserver = new MutationObserver((mutations) => {
    if (!isActiveState) return;
    let relevant = false;
    for (let i = 0; i < mutations.length; i += 1) {
      const nodes = mutations[i].addedNodes;
      for (let j = 0; j < nodes.length; j += 1) {
        const node = nodes[j];
        if (
          node.nodeType === 1 &&
          node.id !== 'terminal-mask-root' &&
          node.id !== 'terminal-mask-tui-root' &&
          node.id !== 'tm-hover-preview-host' &&
          node.id !== 'tm-media-portal' &&
          node.id !== 'terminal-mask-toast-root' &&
          node.getAttribute('data-tm-injected') !== 'true'
        ) {
          relevant = true;
          break;
        }
      }
      if (relevant) break;
    }
    if (!relevant) return;
    if (tuiMutationTimer) clearTimeout(tuiMutationTimer);
    tuiMutationTimer = setTimeout(() => {
      tuiMutationTimer = null;
      if (isActiveState) refreshTuiReader();
    }, 280);
  });
  tuiMutationObserver.observe(document.body, { childList: true, subtree: true });
}

function stopTuiMutationObserver() {
  if (tuiMutationTimer) {
    clearTimeout(tuiMutationTimer);
    tuiMutationTimer = null;
  }
  if (tuiMutationObserver) {
    tuiMutationObserver.disconnect();
    tuiMutationObserver = null;
  }
}

export function refreshTuiReader() {
  if (!isActiveState || !contentEl) return;
  const prevScroll = viewportEl ? viewportEl.scrollTop : 0;
  resetTuiMediaAbort();
  guardAllPageVideosInTui();
  tuiSearch.clear();
  contentEl.textContent = '';
  mediaRegistry = [];
  hoveredLinkEl = null;
  hoveredMediaEl = null;
  lastRenderKey = computeRenderKey(currentResolved);

  const picked = pickExtractionRoot();
  const extracted = extractTuiDocument(picked.root, { getComputedStyle: window.getComputedStyle });
  currentRefs = extracted.refs;

  const banner = document.createElement('div');
  banner.className = 'tui-banner';
  const titleEl = document.createElement('div');
  titleEl.className = 'tui-banner-title';
  titleEl.textContent = `$ curl -sL "${window.location.href}" | tui-render`;
  const metaEl = document.createElement('div');
  metaEl.className = 'tui-banner-meta';
  const metaText = document.createElement('span');
  metaText.textContent = `TITLE: ${document.title || '(untitled)'}  |  SCOPE: ${picked.scope.toUpperCase()}  |  BLOCKS: ${extracted.blocks.length}  |  REFS: ${extracted.refs.length}`;

  const scopeBtn = document.createElement('button');
  scopeBtn.type = 'button';
  scopeBtn.className = 'tui-btn';
  scopeBtn.textContent = fullPageScope ? '[Focus Main]' : '[Show Full Page]';
  scopeBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    fullPageScope = !fullPageScope;
    refreshTuiReader();
  });

  const refsBtn = document.createElement('button');
  refsBtn.type = 'button';
  refsBtn.className = 'tui-btn';
  const refsOn = Boolean(currentResolved && currentResolved.showRefs);
  refsBtn.textContent = refsOn ? '[Refs: On]' : '[Refs: Off]';
  refsBtn.title = 'Toggle numbered [n] link indices (:refs)';
  refsBtn.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    setShowRefs('toggle');
  });

  metaEl.appendChild(metaText);
  metaEl.appendChild(scopeBtn);
  metaEl.appendChild(refsBtn);
  banner.appendChild(titleEl);
  banner.appendChild(metaEl);
  contentEl.appendChild(banner);

  if (extracted.blocks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tui-empty';
    empty.textContent = '(no readable text nodes found — press :reload or :mode dom for dynamic SPAs)';
    contentEl.appendChild(empty);
    return;
  }

  const showLines = !currentResolved || currentResolved.showLineNumbers !== false;
  let lineNo = 1;
  const frag = document.createDocumentFragment();

  for (let i = 0; i < extracted.blocks.length; i += 1) {
    const block = extracted.blocks[i];
    const body = document.createElement('div');

    if (block.type === 'heading') {
      body.className = `tui-h${Math.min(6, Math.max(1, block.level || 1))}`;
      const prefix = document.createElement('span');
      prefix.className = 'tui-prefix';
      prefix.textContent = '#'.repeat(block.level || 1);
      body.appendChild(prefix);
      renderSegments(body, block.segments || [{ type: 'text', text: block.text }]);
    } else if (block.type === 'paragraph') {
      renderSegments(body, block.segments || [{ type: 'text', text: block.text }]);
    } else if (block.type === 'list-item') {
      body.className = 'tui-li';
      const bullet = document.createElement('span');
      bullet.className = 'tui-prefix';
      bullet.textContent = '*';
      body.appendChild(bullet);
      renderSegments(body, block.segments || [{ type: 'text', text: block.text }]);
    } else if (block.type === 'quote') {
      body.className = 'tui-quote';
      renderSegments(body, block.segments || [{ type: 'text', text: block.text }]);
    } else if (block.type === 'code') {
      const pre = document.createElement('pre');
      pre.className = 'tui-code-box';
      pre.textContent = block.text;
      body.appendChild(pre);
    } else if (block.type === 'hr') {
      body.className = 'tui-hr';
      body.textContent = '─'.repeat(72);
    } else if (block.type === 'media') {
      appendMediaElement(body, block);
      if (!body.hasChildNodes()) continue;
    } else if (block.type === 'table') {
      const table = document.createElement('table');
      table.className = 'tui-table';
      for (let r = 0; r < block.rows.length; r += 1) {
        const tr = document.createElement('tr');
        for (let c = 0; c < block.rows[r].length; c += 1) {
          const td = document.createElement('td');
          td.textContent = block.rows[r][c];
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      body.appendChild(table);
    } else if (block.type === 'button') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tui-btn';
      btn.textContent = `[${block.ref}: ${block.text}]`;
      btn.setAttribute('data-ref-id', String(block.ref));
      body.appendChild(btn);
    } else if (block.type === 'input') {
      const wrap = document.createElement('div');
      wrap.className = 'tui-input-wrap';
      const tag = document.createElement('span');
      tag.className = 'tui-ref';
      tag.textContent = `[${block.ref}>]`;
      const inp = document.createElement('input');
      inp.className = 'tui-input';
      inp.type = block.inputType === 'password' ? 'password' : 'text';
      inp.placeholder = block.placeholder || 'input...';
      inp.value = block.value || '';
      const refEntry = currentRefs.find((r) => r.id === block.ref);
      inp.addEventListener('input', () => {
        if (refEntry && refEntry.element) {
          refEntry.element.value = inp.value;
          refEntry.element.dispatchEvent(new Event('input', { bubbles: true }));
          refEntry.element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      inp.addEventListener('keydown', (ev) => {
        if (!ev.isTrusted) return;
        if (ev.key === 'Enter' && refEntry && refEntry.element) {
          const form = refEntry.element.form || (refEntry.element.closest && refEntry.element.closest('form'));
          if (form) {
            if (typeof form.requestSubmit === 'function') form.requestSubmit();
            else form.submit();
          } else {
            refEntry.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          }
          setTimeout(refreshTuiReader, 450);
        }
      });
      wrap.appendChild(tag);
      wrap.appendChild(inp);
      body.appendChild(wrap);
    } else {
      continue;
    }

    frag.appendChild(createRow(lineNo, showLines, body));
    lineNo += 1;
  }

  contentEl.appendChild(frag);
  if (viewportEl) viewportEl.scrollTop = prevScroll;
  if (typeof onStatusChange === 'function') onStatusChange();
}

export function activateTuiRef(refId, openInNewTab) {
  const entry = currentRefs.find((r) => r.id === Number(refId));
  if (!entry) return { ok: false, message: `Ref [${refId}] not found` };

  if (entry.kind === 'link') {
    if (openInNewTab && entry.href && isSafeNavigableUrl(entry.href)) {
      window.open(entry.href, '_blank', 'noopener');
      return { ok: true, message: `Opened [${refId}] in new tab` };
    }
    if (entry.element && typeof entry.element.click === 'function' && entry.element.isConnected) {
      entry.element.click();
      setTimeout(() => {
        if (isActiveState) refreshTuiReader();
      }, 450);
      return { ok: true, message: `Following [${refId}] ${entry.label}` };
    }
    if (entry.href && isSafeNavigableUrl(entry.href)) {
      window.location.assign(entry.href);
      return { ok: true, message: `Navigating to ${entry.href}` };
    }
  }

  if (entry.kind === 'button' && entry.element && entry.element.isConnected) {
    entry.element.click();
    setTimeout(() => {
      if (isActiveState) refreshTuiReader();
    }, 450);
    return { ok: true, message: `Clicked [${refId}] ${entry.label}` };
  }

  if (entry.kind === 'input' && shadow) {
    const inputs = shadow.querySelectorAll('.tui-input-wrap');
    for (const w of inputs) {
      const tag = w.querySelector('.tui-ref');
      if (tag && tag.textContent === `[${refId}>]`) {
        const inp = w.querySelector('.tui-input');
        if (inp) {
          inp.focus();
          inp.scrollIntoView({ block: 'center' });
          return { ok: true, message: `Focused input [${refId}]` };
        }
      }
    }
  }

  return { ok: false, message: `Cannot activate [${refId}]` };
}

export const searchTui = (q) => tuiSearch.search(q);
export const jumpTuiSearch = (d) => tuiSearch.jump(d);
export const clearTuiSearch = () => tuiSearch.clear();
export const scrollTuiBy = (dy) => viewportEl && viewportEl.scrollBy({ top: dy, behavior: 'auto' });
export const scrollTuiToTop = () => { if (viewportEl) viewportEl.scrollTop = 0; };
export const scrollTuiToBottom = () => { if (viewportEl) viewportEl.scrollTop = viewportEl.scrollHeight; };
export const isTuiActive = () => isActiveState;

export function getTuiScrollPercent() {
  if (!viewportEl) return 'TOP';
  const max = viewportEl.scrollHeight - viewportEl.clientHeight;
  if (max <= 0) return 'ALL';
  const top = viewportEl.scrollTop;
  if (top <= 2) return 'TOP';
  if (top >= max - 2) return 'BOT';
  return `${Math.round((top / max) * 100)}%`;
}

export function mountTuiReader(resolved, callbacks) {
  isActiveState = true;
  currentResolved = resolved;
  onStatusChange = callbacks && callbacks.onStatusChange ? callbacks.onStatusChange : null;
  onLinkHover = callbacks && callbacks.onLinkHover ? callbacks.onLinkHover : null;

  const html = document.documentElement;
  if (html) {
    html.setAttribute('data-terminal-mask', 'tui');
    html.setAttribute('data-terminal-mask-theme', resolved.theme || 'stealth');
    const useScanlines = resolved.crtScanlines && (resolved.theme === 'crt' || resolved.theme === 'amber');
    html.setAttribute('data-terminal-mask-scanlines', useScanlines ? '1' : '0');
  }

  ensureHost(resolved.theme);
  refreshTuiReader();
  startTuiMutationObserver();
  applyTabDisguise(Boolean(resolved.disguiseTab));
}

export function updateTuiReader(resolved) {
  currentResolved = resolved;
  if (!isActiveState) {
    mountTuiReader(resolved, { onStatusChange, onLinkHover });
    return;
  }
  const html = document.documentElement;
  if (html) {
    html.setAttribute('data-terminal-mask-theme', resolved.theme || 'stealth');
    const useScanlines = resolved.crtScanlines && (resolved.theme === 'crt' || resolved.theme === 'amber');
    html.setAttribute('data-terminal-mask-scanlines', useScanlines ? '1' : '0');
  }
  ensureHost(resolved.theme);
  const nextKey = computeRenderKey(resolved);
  if (nextKey !== lastRenderKey) {
    refreshTuiReader();
  }
  applyTabDisguise(Boolean(resolved.disguiseTab));
}

export function teardownTuiReader() {
  isActiveState = false;
  stopTuiMutationObserver();
  if (tuiMediaAbort) {
    tuiMediaAbort.abort();
    tuiMediaAbort = null;
  }
  lastRenderKey = '';
  hideTuiPreview();
  tuiSearch.clear();
  currentRefs = [];
  mediaRegistry = [];
  hoveredLinkEl = null;
  hoveredMediaEl = null;
  if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
  hostEl = null;
  shadow = null;
  viewportEl = null;
  contentEl = null;
  previewEl = null;
  const html = document.documentElement;
  if (html && html.getAttribute('data-terminal-mask') === 'tui') {
    html.removeAttribute('data-terminal-mask');
    html.removeAttribute('data-terminal-mask-scanlines');
    html.removeAttribute('data-terminal-mask-theme');
  }
  applyTabDisguise(false);
}
