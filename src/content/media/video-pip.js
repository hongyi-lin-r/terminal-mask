import { hidePreview, positionPreview, showPreview } from './hover-preview.js';
import { registerPortalEntry, removePortalEntry, schedulePortalLayout } from './portal.js';

const videoBindings = new WeakMap();
const activeControllers = new Set();
let frameCanvas = null;

function formatVideoTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getOrCreateBinding(videoEl) {
  let entry = videoBindings.get(videoEl);
  if (!entry) {
    entry = { controller: null, pendingPipController: null, portalId: null, elevatedEls: [] };
    videoBindings.set(videoEl, entry);
  }
  return entry;
}

function clearVideoElevation(videoEl) {
  const entry = videoBindings.get(videoEl);
  if (!entry) return;
  for (let i = 0; i < entry.elevatedEls.length; i += 1) {
    entry.elevatedEls[i].removeAttribute('data-tm-vid-elevated');
  }
  entry.elevatedEls = [];
  if (videoEl && videoEl.hasAttribute('data-tm-orig-controls')) {
    const orig = videoEl.getAttribute('data-tm-orig-controls') === '1';
    videoEl.controls = orig;
    if (!orig) videoEl.removeAttribute('controls');
    videoEl.removeAttribute('data-tm-orig-controls');
  }
}

function applyVideoElevation(videoEl, playerBox) {
  const entry = getOrCreateBinding(videoEl);
  clearVideoElevation(videoEl);
  if (!videoEl.hasAttribute('data-tm-orig-controls')) {
    videoEl.setAttribute('data-tm-orig-controls', videoEl.controls ? '1' : '0');
  }
  videoEl.controls = true;

  let cur = videoEl.parentElement;
  for (let depth = 0; cur && depth < 5 && cur !== document.body && cur !== document.documentElement; depth += 1) {
    cur.setAttribute('data-tm-vid-elevated', '1');
    entry.elevatedEls.push(cur);
    if (cur === playerBox) break;
    cur = cur.parentElement;
  }
}

function abortBindingController(videoEl) {
  const entry = videoBindings.get(videoEl);
  if (!entry) return;
  if (entry.portalId) {
    const pid = entry.portalId;
    entry.portalId = null;
    removePortalEntry(pid);
  }
  clearVideoElevation(videoEl);
  if (entry.controller) {
    entry.controller.abort();
    activeControllers.delete(entry.controller);
    entry.controller = null;
  }
  if (entry.pendingPipController) {
    entry.pendingPipController.abort();
    activeControllers.delete(entry.pendingPipController);
    entry.pendingPipController = null;
  }
}

export function teardownVideoBindings() {
  for (const ctrl of activeControllers) {
    try {
      ctrl.abort();
    } catch (_) {
      // Ignore
    }
  }
  activeControllers.clear();
  document.querySelectorAll('[data-tm-vid-elevated="1"]').forEach((el) => {
    el.removeAttribute('data-tm-vid-elevated');
  });
  document.querySelectorAll('video[data-tm-orig-controls]').forEach((v) => {
    const orig = v.getAttribute('data-tm-orig-controls') === '1';
    v.controls = orig;
    if (!orig) v.removeAttribute('controls');
    v.removeAttribute('data-tm-orig-controls');
  });
}

/**
 * Walks up 1..5 ancestors to see if this <video> lives inside a dedicated
 * positioned/overlay player container (Instagram Reels, Threads, X, TikTok, etc.).
 * Returns null for simple inline flow <video> elements inside articles.
 */
export function findVideoPlayerBox(videoEl) {
  if (!videoEl || !videoEl.parentElement) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let best = null;
  let cur = videoEl.parentElement;

  for (let depth = 0; cur && depth < 5; depth += 1, cur = cur.parentElement) {
    const tag = (cur.tagName || '').toUpperCase();
    if (tag === 'BODY' || tag === 'HTML' || tag === 'MAIN') break;
    // Never walk up into a multi-video carousel/feed container or article wrapper
    if (cur.querySelectorAll('video').length > 1) break;
    if (cur.querySelectorAll('p').length >= 3) break;

    const rect = cur.getBoundingClientRect();
    if (rect.height > vh * 1.15 && rect.width > vw * 0.92) break;

    const cs = window.getComputedStyle(cur);
    const hasOverlaySiblings = cur.childElementCount >= 2;
    const isPositionedOrClipped =
      cs.position === 'relative' ||
      cs.position === 'absolute' ||
      cs.position === 'fixed' ||
      cs.overflow === 'hidden' ||
      cs.overflow === 'clip';

    if (isPositionedOrClipped) {
      if (rect.width >= 110 && rect.height >= 80) {
        best = cur;
        if (hasOverlaySiblings) return cur;
      } else if (!best) {
        // Fallback for off-screen / lazy carousel slide before layout finishes
        best = cur;
      }
    }
  }

  return best;
}

function captureVideoFrameDataUrl(videoEl) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return '';
  }
  try {
    if (!frameCanvas) frameCanvas = document.createElement('canvas');
    const maxW = 300;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const cw = Math.max(48, Math.round(videoEl.videoWidth * scale));
    const ch = Math.max(48, Math.round(videoEl.videoHeight * scale));
    frameCanvas.width = cw;
    frameCanvas.height = ch;
    const ctx = frameCanvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(videoEl, 0, 0, cw, ch);
    return frameCanvas.toDataURL('image/jpeg', 0.72);
  } catch (_) {
    // Cross-origin video without CORS taints canvas — fall back gracefully
    return '';
  }
}

function findContainerPosterImg(videoEl, containerEl) {
  const roots = [];
  if (containerEl) roots.push(containerEl);
  if (containerEl && containerEl.parentElement && containerEl.parentElement !== document.body) {
    roots.push(containerEl.parentElement);
  }
  if (videoEl.parentElement && !roots.includes(videoEl.parentElement)) {
    roots.push(videoEl.parentElement);
  }

  for (let r = 0; r < roots.length; r += 1) {
    const imgs = roots[r].querySelectorAll('img');
    for (let i = 0; i < imgs.length; i += 1) {
      const img = imgs[i];
      if (img.closest && img.closest('.tm-img-viewer')) continue;
      const src = img.currentSrc || img.src || img.getAttribute('src') || '';
      if (!src) continue;
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      // Skip tiny profile avatars/icons
      if ((w > 0 && w <= 48) || (h > 0 && h <= 48)) continue;
      return src;
    }
  }
  return '';
}

export function resolveVideoPreview(videoEl, containerEl, label) {
  const poster = videoEl.poster || videoEl.getAttribute('poster') || '';
  const siblingPoster = poster || findContainerPosterImg(videoEl, containerEl);
  const src = siblingPoster || captureVideoFrameDataUrl(videoEl);

  const dims =
    videoEl.videoWidth && videoEl.videoHeight ? ` (${videoEl.videoWidth}x${videoEl.videoHeight})` : '';
  const dur = formatVideoTime(videoEl.duration);
  const durPart = dur ? ` • ${dur}` : '';
  const hint = src ? '' : ' — click for PiP or [inline]';
  const caption = `${label}${dims}${durPart}${hint}`;
  return { src, caption };
}

function isCollapsedState(videoEl) {
  const maskMode = document.documentElement && document.documentElement.getAttribute('data-terminal-mask');
  const mediaState = videoEl.getAttribute('data-tm-media-state');
  return (
    maskMode === 'tui' ||
    mediaState === 'vid-collapsed' ||
    mediaState === 'vid-collapsed-inplace' ||
    mediaState === 'hidden'
  );
}

export function pauseIfCollapsedAutoplay(videoEl) {
  if (!videoEl || (videoEl.tagName || '').toUpperCase() !== 'VIDEO') return;
  if (document.pictureInPictureElement === videoEl) return;
  if (videoEl.hasAttribute('data-tm-pip-entering')) return;
  try {
    if (!videoEl.paused) {
      videoEl.pause();
      videoEl.setAttribute('data-tm-paused-by-mask', '1');
    }
  } catch (_) {
    // Ignore
  }
}

export function attachCollapsedPlayGuard(videoEl, signal) {
  if (!videoEl || (videoEl.tagName || '').toUpperCase() !== 'VIDEO') return;
  pauseIfCollapsedAutoplay(videoEl);
  videoEl.addEventListener(
    'play',
    () => {
      if (document.pictureInPictureElement === videoEl) return;
      if (videoEl.hasAttribute('data-tm-pip-entering')) return;
      if (isCollapsedState(videoEl)) {
        pauseIfCollapsedAutoplay(videoEl);
      }
    },
    { signal }
  );
}

export function guardHiddenVideo(videoEl) {
  if (!videoEl || (videoEl.tagName || '').toUpperCase() !== 'VIDEO') return;
  abortBindingController(videoEl);
  const entry = getOrCreateBinding(videoEl);
  const ctrl = new AbortController();
  entry.controller = ctrl;
  activeControllers.add(ctrl);
  attachCollapsedPlayGuard(videoEl, ctrl.signal);
}

export function resumeIfPausedByMask(videoEl) {
  if (!videoEl || (videoEl.tagName || '').toUpperCase() !== 'VIDEO') return;
  if (videoEl.getAttribute('data-tm-paused-by-mask') === '1') {
    videoEl.removeAttribute('data-tm-paused-by-mask');
    try {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      // Ignore
    }
  }
}

function playForPiP(videoEl) {
  videoEl.removeAttribute('data-tm-paused-by-mask');
  if (videoEl.paused) {
    try {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      // Ignore
    }
  }
}

export function triggerVideoPiP(videoEl, onStatus) {
  if (!videoEl || typeof videoEl.requestPictureInPicture !== 'function') {
    if (onStatus) onStatus('PiP not supported in this browser');
    return;
  }

  if (document.pictureInPictureElement === videoEl) {
    document.exitPictureInPicture().catch(() => {});
    return;
  }

  if (videoEl.disablePictureInPicture || videoEl.hasAttribute('disablepictureinpicture')) {
    videoEl.setAttribute('data-tm-orig-disable-pip', '1');
    videoEl.disablePictureInPicture = false;
    videoEl.removeAttribute('disablepictureinpicture');
  }

  if (videoEl.readyState >= 1) {
    videoEl.setAttribute('data-tm-pip-entering', '1');
    videoEl
      .requestPictureInPicture()
      .then(() => {
        videoEl.removeAttribute('data-tm-pip-entering');
        playForPiP(videoEl);
      })
      .catch((err) => {
        videoEl.removeAttribute('data-tm-pip-entering');
        if (onStatus) onStatus(`PiP failed (${err && err.name ? err.name : 'error'}) — try [inline]`);
      });
    return;
  }

  if (onStatus) onStatus('loading video metadata...');
  const entry = getOrCreateBinding(videoEl);
  if (entry.pendingPipController) {
    entry.pendingPipController.abort();
    activeControllers.delete(entry.pendingPipController);
  }
  const pendingCtrl = new AbortController();
  entry.pendingPipController = pendingCtrl;
  activeControllers.add(pendingCtrl);

  videoEl.setAttribute('data-tm-pip-entering', '1');
  try {
    const src = videoEl.currentSrc || videoEl.src || '';
    if (src && !src.startsWith('blob:')) {
      videoEl.load();
    }
    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(() => {});
  } catch (_) {
    // Ignore
  }

  const onReadyForPiP = () => {
    pendingCtrl.abort();
    activeControllers.delete(pendingCtrl);
    if (entry.pendingPipController === pendingCtrl) entry.pendingPipController = null;
    videoEl
      .requestPictureInPicture()
      .then(() => {
        videoEl.removeAttribute('data-tm-pip-entering');
        playForPiP(videoEl);
      })
      .catch(() => {
        videoEl.removeAttribute('data-tm-pip-entering');
        if (onStatus) onStatus('ready — click again for PiP');
      });
  };

  videoEl.addEventListener('loadedmetadata', onReadyForPiP, { once: true, signal: pendingCtrl.signal });
  videoEl.addEventListener('canplay', onReadyForPiP, { once: true, signal: pendingCtrl.signal });
}

/**
 * Mounts an overlay-proof video pill bar inside our closed Shadow DOM portal
 * (so Instagram/Threads/X overlays can never hide or intercept hover/clicks).
 * Returns an optional inline anchor spacer when the video is not inside a player box.
 */
export function mountVideoPipControl(videoEl, mediaId, baseLabel, playerBox) {
  abortBindingController(videoEl);
  const entry = getOrCreateBinding(videoEl);
  const ctrl = new AbortController();
  entry.controller = ctrl;
  activeControllers.add(ctrl);

  const collapsedState = playerBox ? 'vid-collapsed-inplace' : 'vid-collapsed';
  videoEl.setAttribute('data-tm-media-state', collapsedState);

  let anchorEl = playerBox;
  let spacerEl = null;
  if (!anchorEl) {
    spacerEl = document.createElement('span');
    spacerEl.className = 'tm-video-anchor';
    spacerEl.setAttribute('data-tm-injected', 'true');
    spacerEl.setAttribute('data-tm-for', mediaId);
    anchorEl = spacerEl;
  }

  const bar = document.createElement('span');
  bar.className = 'tm-video-bar';

  const pipBtn = document.createElement('button');
  pipBtn.type = 'button';
  pipBtn.className = 'tm-video-pip-btn';
  pipBtn.title = 'Hover to preview • Click to open in Picture-in-Picture (PiP)';

  const inlineBtn = document.createElement('button');
  inlineBtn.type = 'button';
  inlineBtn.className = 'tm-video-inline-btn';
  inlineBtn.textContent = 'inline';
  inlineBtn.title = 'Toggle inline video player';

  const rawBase = baseLabel.replace(/\]$/, '');
  const cleanBase = rawBase === '[VID: video' ? '[VID' : rawBase;

  function refreshLabel(extraMsg) {
    const inPip = document.pictureInPictureElement === videoEl;
    pipBtn.classList.toggle('in-pip', inPip);
    if (extraMsg) {
      pipBtn.textContent = `${cleanBase} • ${extraMsg}]`;
      return;
    }
    const dur = formatVideoTime(videoEl.duration);
    const durPart = dur ? ` ${dur}` : '';
    pipBtn.textContent = inPip
      ? `${cleanBase}${durPart} • IN PiP]`
      : `${cleanBase}${durPart} • PiP]`;
  }

  refreshLabel();

  // Hover preview for videos (poster / sibling thumbnail / live video frame)
  pipBtn.addEventListener('mouseenter', (ev) => {
    const preview = resolveVideoPreview(videoEl, playerBox || videoEl.parentElement, baseLabel);
    showPreview(preview.src, preview.caption, ev);
  });
  pipBtn.addEventListener('mousemove', (ev) => positionPreview(ev));
  pipBtn.addEventListener('mouseleave', hidePreview);

  attachCollapsedPlayGuard(videoEl, ctrl.signal);
  videoEl.addEventListener('enterpictureinpicture', () => refreshLabel(), { signal: ctrl.signal });
  videoEl.addEventListener(
    'leavepictureinpicture',
    () => {
      if (isCollapsedState(videoEl)) {
        pauseIfCollapsedAutoplay(videoEl);
      }
      refreshLabel();
    },
    { signal: ctrl.signal }
  );
  videoEl.addEventListener('loadedmetadata', () => refreshLabel(), { signal: ctrl.signal });

  pipBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    hidePreview();
    triggerVideoPiP(videoEl, (msg) => refreshLabel(msg));
  });

  inlineBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    hidePreview();
    if (videoEl.getAttribute('data-tm-media-state') === 'expanded') {
      videoEl.setAttribute('data-tm-media-state', collapsedState);
      clearVideoElevation(videoEl);
      pauseIfCollapsedAutoplay(videoEl);
      inlineBtn.textContent = 'inline';
    } else {
      videoEl.setAttribute('data-tm-media-state', 'expanded');
      applyVideoElevation(videoEl, playerBox);
      resumeIfPausedByMask(videoEl);
      inlineBtn.textContent = 'collapse';
    }
    schedulePortalLayout();
  });

  bar.appendChild(pipBtn);
  bar.appendChild(inlineBtn);

  entry.portalId = registerPortalEntry({
    anchorEl,
    targetEl: videoEl,
    contentEl: bar,
    offsetX: playerBox ? 8 : 0,
    offsetY: playerBox ? 8 : 0,
    clampInBox: Boolean(playerBox),
    onCleanup: () => {
      if (spacerEl && spacerEl.parentNode) spacerEl.parentNode.removeChild(spacerEl);
    }
  });

  return spacerEl;
}
