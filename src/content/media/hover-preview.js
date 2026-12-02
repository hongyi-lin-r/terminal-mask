import { getThemePalette } from '../../shared/themes.js';
import PREVIEW_CSS from './hover-preview.css';

let previewHost = null;
let previewShadow = null;
let previewBox = null;
let previewCaption = null;
let previewImg = null;

function getActiveThemePalette() {
  const id = (document.documentElement && document.documentElement.getAttribute('data-terminal-mask-theme')) || 'stealth';
  return getThemePalette(id);
}

function ensurePreviewBox() {
  const palette = getActiveThemePalette();
  if (previewHost && previewHost.isConnected && previewBox) {
    previewBox.style.background = palette.bgAlt;
    previewBox.style.borderColor = palette.accent;
    previewCaption.style.color = palette.dim;
    previewImg.style.background = palette.bg;
    return previewBox;
  }

  previewHost = document.createElement('div');
  previewHost.id = 'tm-hover-preview-host';
  previewHost.setAttribute('data-tm-injected', 'true');
  previewShadow = previewHost.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = PREVIEW_CSS;

  previewBox = document.createElement('div');
  previewBox.id = 'tm-hover-preview';
  previewBox.className = 'tm-preview-box';
  previewBox.style.background = palette.bgAlt;
  previewBox.style.borderColor = palette.accent;

  previewCaption = document.createElement('div');
  previewCaption.className = 'tm-preview-caption';
  previewCaption.style.color = palette.dim;

  previewImg = document.createElement('img');
  previewImg.alt = '';
  previewImg.style.background = palette.bg;

  previewBox.appendChild(previewCaption);
  previewBox.appendChild(previewImg);
  previewShadow.appendChild(style);
  previewShadow.appendChild(previewBox);
  (document.body || document.documentElement).appendChild(previewHost);
  return previewBox;
}

export function positionPreview(event) {
  if (!previewBox || previewBox.style.display === 'none' || !event) return;
  const margin = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let x = event.clientX + margin;
  let y = event.clientY + margin;
  const rect = previewBox.getBoundingClientRect();
  if (x + rect.width > vw - 12) x = Math.max(12, event.clientX - rect.width - margin);
  if (y + rect.height > vh - 40) y = Math.max(36, event.clientY - rect.height - margin);
  previewBox.style.left = `${x}px`;
  previewBox.style.top = `${y}px`;
}

export function showPreview(src, captionText, event) {
  if (!src && !captionText) return;
  ensurePreviewBox();
  previewCaption.textContent = captionText || src;
  if (src) {
    if (previewImg.src !== src) previewImg.src = src;
    previewImg.style.display = 'block';
  } else {
    previewImg.style.display = 'none';
  }
  previewBox.style.display = 'block';
  positionPreview(event);
}

export function hidePreview() {
  if (previewBox) previewBox.style.display = 'none';
}

export function removePreviewBox() {
  if (previewHost && previewHost.parentNode) previewHost.parentNode.removeChild(previewHost);
  previewHost = null;
  previewShadow = null;
  previewBox = null;
  previewCaption = null;
  previewImg = null;
}
