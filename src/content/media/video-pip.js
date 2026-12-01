const videoBindings = new WeakMap();
const activeControllers = new Set();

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
    entry = { controller: null, pendingPipController: null };
    videoBindings.set(videoEl, entry);
  }
  return entry;
}

function abortBindingController(videoEl) {
  const entry = videoBindings.get(videoEl);
  if (!entry) return;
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
      const maskMode = document.documentElement && document.documentElement.getAttribute('data-terminal-mask');
      const mediaState = videoEl.getAttribute('data-tm-media-state');
      if (maskMode === 'tui' || mediaState === 'vid-collapsed' || mediaState === 'hidden') {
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
    // Avoid calling load() on MediaSource blob: URLs because it detaches active MSE players
    if (!src.startsWith('blob:')) {
      videoEl.load();
    }
    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(() => {});
  } catch (_) {
    // Ignore
  }

  videoEl.addEventListener(
    'loadedmetadata',
    () => {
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
    },
    { once: true, signal: pendingCtrl.signal }
  );
}

export function buildVideoPipBar(videoEl, mediaId, baseLabel) {
  abortBindingController(videoEl);
  const entry = getOrCreateBinding(videoEl);
  const ctrl = new AbortController();
  entry.controller = ctrl;
  activeControllers.add(ctrl);

  const bar = document.createElement('span');
  bar.className = 'tm-video-bar';
  bar.setAttribute('data-tm-injected', 'true');
  bar.setAttribute('data-tm-for', mediaId);

  const pipBtn = document.createElement('button');
  pipBtn.type = 'button';
  pipBtn.className = 'tm-video-pip-btn';
  pipBtn.title = 'Click to open video in Picture-in-Picture (PiP)';

  const inlineBtn = document.createElement('button');
  inlineBtn.type = 'button';
  inlineBtn.className = 'tm-video-inline-btn';
  inlineBtn.textContent = 'inline';
  inlineBtn.title = 'Toggle inline video player';

  const cleanBase = baseLabel.replace(/\]$/, '');

  function refreshLabel(extraMsg) {
    if (!bar.isConnected) return;
    const inPip = document.pictureInPictureElement === videoEl;
    pipBtn.classList.toggle('in-pip', inPip);
    if (extraMsg) {
      pipBtn.textContent = `${cleanBase} • ${extraMsg}]`;
      return;
    }
    const dur = formatVideoTime(videoEl.duration);
    const durPart = dur ? ` ${dur}` : '';
    pipBtn.textContent = inPip
      ? `${cleanBase}${durPart} • IN PiP (click to exit)]`
      : `${cleanBase}${durPart} • click for PiP]`;
  }

  refreshLabel();

  attachCollapsedPlayGuard(videoEl, ctrl.signal);
  videoEl.addEventListener('enterpictureinpicture', () => refreshLabel(), { signal: ctrl.signal });
  videoEl.addEventListener(
    'leavepictureinpicture',
    () => {
      if (videoEl.getAttribute('data-tm-media-state') === 'vid-collapsed') {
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
    triggerVideoPiP(videoEl, (msg) => refreshLabel(msg));
  });

  inlineBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (videoEl.getAttribute('data-tm-media-state') === 'expanded') {
      videoEl.setAttribute('data-tm-media-state', 'vid-collapsed');
      pauseIfCollapsedAutoplay(videoEl);
      inlineBtn.textContent = 'inline';
    } else {
      videoEl.setAttribute('data-tm-media-state', 'expanded');
      resumeIfPausedByMask(videoEl);
      inlineBtn.textContent = 'collapse';
    }
  });

  bar.appendChild(pipBtn);
  bar.appendChild(inlineBtn);
  return bar;
}
