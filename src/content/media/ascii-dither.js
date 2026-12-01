const ASCII_RAMP = '@%#*+=-:. ';

let filterSvgEl = null;
let asciiCanvas = null;
let asciiCtx = null;
let asciiObserver = null;

export function ensureSvgFilters() {
  if (filterSvgEl && filterSvgEl.isConnected) return;
  const svgNS = 'http://www.w3.org/2000/svg';
  const makeSvgEl = (tag, attrs) => {
    const el = document.createElementNS(svgNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => el.setAttribute(k, attrs[k]));
    return el;
  };

  const svg = makeSvgEl('svg', {
    id: 'terminal-mask-svg-filters',
    'data-tm-injected': 'true',
    'aria-hidden': 'true'
  });
  svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';

  const defs = makeSvgEl('defs');

  const crtFilter = makeSvgEl('filter', { id: 'tm-dither-crt', 'color-interpolation-filters': 'sRGB' });
  crtFilter.appendChild(makeSvgEl('feColorMatrix', {
    type: 'matrix',
    values: '0.05 0.05 0.05 0 0  0.30 0.59 0.11 0 0.02  0.05 0.05 0.05 0 0  0 0 0 1 0'
  }));
  const crtTransfer = makeSvgEl('feComponentTransfer');
  crtTransfer.appendChild(makeSvgEl('feFuncG', { type: 'discrete', tableValues: '0 0.25 0.55 0.85 1' }));
  crtFilter.appendChild(crtTransfer);

  const amberFilter = makeSvgEl('filter', { id: 'tm-dither-amber', 'color-interpolation-filters': 'sRGB' });
  amberFilter.appendChild(makeSvgEl('feColorMatrix', {
    type: 'matrix',
    values: '0.35 0.65 0.15 0 0.03  0.22 0.42 0.08 0 0  0.02 0.02 0.02 0 0  0 0 0 1 0'
  }));
  const amberTransfer = makeSvgEl('feComponentTransfer');
  amberTransfer.appendChild(makeSvgEl('feFuncR', { type: 'discrete', tableValues: '0 0.35 0.7 1' }));
  amberTransfer.appendChild(makeSvgEl('feFuncG', { type: 'discrete', tableValues: '0 0.2 0.45 0.7' }));
  amberFilter.appendChild(amberTransfer);

  const solFilter = makeSvgEl('filter', { id: 'tm-dither-solarized', 'color-interpolation-filters': 'sRGB' });
  solFilter.appendChild(makeSvgEl('feColorMatrix', {
    type: 'matrix',
    values: '0.08 0.14 0.06 0 0  0.22 0.45 0.15 0 0.04  0.24 0.48 0.20 0 0.06  0 0 0 1 0'
  }));

  defs.appendChild(crtFilter);
  defs.appendChild(amberFilter);
  defs.appendChild(solFilter);
  svg.appendChild(defs);

  (document.body || document.documentElement).appendChild(svg);
  filterSvgEl = svg;
}

export function removeSvgFilters() {
  if (filterSvgEl && filterSvgEl.parentNode) filterSvgEl.parentNode.removeChild(filterSvgEl);
  filterSvgEl = null;
}

export function tryRenderAsciiCanvas(imgEl, hintW) {
  if (imgEl.tagName !== 'IMG' || !imgEl.complete || !imgEl.naturalWidth) return null;
  try {
    const cols = Math.min(64, Math.max(24, Math.round((hintW || imgEl.naturalWidth) / 8)));
    const aspect = imgEl.naturalHeight / imgEl.naturalWidth;
    const rows = Math.min(32, Math.max(10, Math.round(cols * aspect * 0.5)));

    if (!asciiCanvas) {
      asciiCanvas = document.createElement('canvas');
      asciiCtx = asciiCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!asciiCtx) return null;
    asciiCanvas.width = cols;
    asciiCanvas.height = rows;
    asciiCtx.clearRect(0, 0, cols, rows);
    asciiCtx.drawImage(imgEl, 0, 0, cols, rows);
    const pixels = asciiCtx.getImageData(0, 0, cols, rows).data;

    const lines = [];
    for (let y = 0; y < rows; y += 1) {
      let row = '';
      for (let x = 0; x < cols; x += 1) {
        const i = (y * cols + x) * 4;
        const a = pixels[i + 3] / 255;
        const lum = (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) * a;
        const idx = Math.min(ASCII_RAMP.length - 1, Math.floor((lum / 255) * ASCII_RAMP.length));
        row += ASCII_RAMP[ASCII_RAMP.length - 1 - idx];
      }
      lines.push(row);
    }
    return lines.join('\n');
  } catch (_) {
    return null;
  }
}

export function observeForLazyAscii(el, onVisible) {
  if (typeof IntersectionObserver === 'undefined') {
    onVisible(el);
    return;
  }
  if (!asciiObserver) {
    asciiObserver = new IntersectionObserver(
      (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (!entry.isIntersecting) continue;
          const target = entry.target;
          asciiObserver.unobserve(target);
          onVisible(target);
        }
      },
      { rootMargin: '200px 0px' }
    );
  }
  asciiObserver.observe(el);
}

export function teardownAsciiDither() {
  if (asciiObserver) {
    asciiObserver.disconnect();
    asciiObserver = null;
  }
  asciiCanvas = null;
  asciiCtx = null;
  removeSvgFilters();
}
