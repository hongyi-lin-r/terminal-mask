import { isSafeNavigableUrl } from '../../shared/exclusions.js';
import { extractDisplayName } from '../../shared/media-labels.js';

const MIN_ZOOM = 25;
const MAX_ZOOM = 400;
const ZOOM_STEP = 25;

/**
 * Reusable zoomable & collapsible inline image viewer shared by BOTH Live DOM Mask
 * (`classPrefix: 'tm'`) and TUI Reader (`classPrefix: 'tui'`).
 * - Click `-` / `+` to zoom out/in, click percentage to reset to 100%.
 * - Click almost anywhere on the expanded image/stage to collapse cleanly (no redirect).
 * - Click ONLY the image name to follow the wrapping link (or open image in a new tab).
 */
export function createImageViewer(options) {
  const {
    src,
    alt = '',
    displayName,
    href = '',
    openNameInNewTab = false,
    classPrefix = 'tm',
    mediaId = '',
    initialBaseWidth = 360,
    maxBaseWidth = 720,
    onNameClick,
    onCollapse
  } = options;

  let zoomPct = 100;
  let baseWidth = Math.min(Math.max(initialBaseWidth || 320, 120), Math.max(320, maxBaseWidth));

  const viewer = document.createElement('div');
  viewer.className = `${classPrefix}-img-viewer`;
  if (mediaId) {
    viewer.setAttribute('data-tm-injected', 'true');
    viewer.setAttribute('data-tm-for', mediaId);
  }

  const bar = document.createElement('div');
  bar.className = `${classPrefix}-img-viewer-bar`;

  const nameEl = document.createElement('span');
  nameEl.className = `${classPrefix}-img-viewer-name`;
  nameEl.textContent = displayName || extractDisplayName(alt, src);
  nameEl.title = href
    ? `Click name to open link: ${href}`
    : 'Click name to open image in new tab';
  nameEl.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!ev.isTrusted) return;
    if (typeof onNameClick === 'function') {
      onNameClick(ev);
      return;
    }
    const target = href || src;
    if (!target || !isSafeNavigableUrl(target)) return;
    if (openNameInNewTab || ev.metaKey || ev.ctrlKey || !href) {
      window.open(target, '_blank', 'noopener');
    } else {
      window.location.assign(target);
    }
  });

  const controls = document.createElement('div');
  controls.className = `${classPrefix}-img-viewer-controls`;

  const btnMinus = document.createElement('button');
  btnMinus.type = 'button';
  btnMinus.className = `${classPrefix}-img-zoom-btn`;
  btnMinus.textContent = '-';
  btnMinus.title = 'Zoom out';

  const zoomLabel = document.createElement('span');
  zoomLabel.className = `${classPrefix}-img-zoom-level`;
  zoomLabel.textContent = '100%';
  zoomLabel.title = 'Click to reset zoom to 100%';

  const btnPlus = document.createElement('button');
  btnPlus.type = 'button';
  btnPlus.className = `${classPrefix}-img-zoom-btn`;
  btnPlus.textContent = '+';
  btnPlus.title = 'Zoom in';

  const stage = document.createElement('div');
  stage.className = `${classPrefix}-img-viewer-stage`;
  stage.title = 'Click anywhere on image to collapse';

  const viewImg = document.createElement('img');
  viewImg.className = `${classPrefix}-img-viewer-img`;
  viewImg.src = src;
  viewImg.alt = alt || '';

  function applyZoom() {
    zoomLabel.textContent = `${zoomPct}%`;
    const targetW = Math.max(48, Math.round((baseWidth * zoomPct) / 100));
    viewImg.style.width = `${targetW}px`;
    viewImg.style.maxWidth = zoomPct === 100 ? '100%' : 'none';
  }

  viewImg.addEventListener('load', () => {
    if (viewImg.naturalWidth > 0) {
      baseWidth = Math.min(viewImg.naturalWidth, Math.max(320, maxBaseWidth));
      applyZoom();
    }
  });
  applyZoom();

  btnMinus.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    zoomPct = Math.max(MIN_ZOOM, zoomPct - ZOOM_STEP);
    applyZoom();
  });

  btnPlus.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    zoomPct = Math.min(MAX_ZOOM, zoomPct + ZOOM_STEP);
    applyZoom();
  });

  zoomLabel.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    zoomPct = 100;
    applyZoom();
  });

  bar.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  });

  stage.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (typeof onCollapse === 'function') onCollapse();
  });

  controls.appendChild(btnMinus);
  controls.appendChild(zoomLabel);
  controls.appendChild(btnPlus);
  bar.appendChild(nameEl);
  bar.appendChild(controls);
  stage.appendChild(viewImg);
  viewer.appendChild(bar);
  viewer.appendChild(stage);

  return viewer;
}
