import { MONO_FONT_STACK } from './constants.js';

export const THEMES = Object.freeze({
  stealth: {
    id: 'stealth',
    label: 'Stealth Dev',
    bg: '#0d1117',
    bgAlt: '#161b22',
    bgElevated: '#1c2128',
    fg: '#c9d1d9',
    dim: '#7d8590',
    accent: '#58a6ff',
    accent2: '#3fb950',
    warn: '#d29922',
    danger: '#f85149',
    link: '#79c0ff',
    border: '#30363d',
    selectionBg: '#264f78',
    selectionFg: '#ffffff',
    scanlines: false,
    glow: 'none'
  },
  crt: {
    id: 'crt',
    label: 'Green CRT',
    bg: '#050a05',
    bgAlt: '#091409',
    bgElevated: '#0d1f0d',
    fg: '#33ff33',
    dim: '#1f8a1f',
    accent: '#66ff66',
    accent2: '#00ff99',
    warn: '#ccff33',
    danger: '#ff5555',
    link: '#80ff80',
    border: '#195419',
    selectionBg: '#1c6b1c',
    selectionFg: '#e8ffe8',
    scanlines: true,
    glow: '0 0 6px rgba(51, 255, 51, 0.35)'
  },
  amber: {
    id: 'amber',
    label: 'Retro Amber',
    bg: '#0d0800',
    bgAlt: '#171002',
    bgElevated: '#211704',
    fg: '#ffb000',
    dim: '#9e6b00',
    accent: '#ffd166',
    accent2: '#ff922b',
    warn: '#ffe066',
    danger: '#ff6b35',
    link: '#ffc947',
    border: '#4d3300',
    selectionBg: '#664400',
    selectionFg: '#fff4d6',
    scanlines: true,
    glow: '0 0 6px rgba(255, 176, 0, 0.3)'
  },
  solarized: {
    id: 'solarized',
    label: 'Solarized Dark',
    bg: '#002b36',
    bgAlt: '#073642',
    bgElevated: '#0c4352',
    fg: '#93a1a1',
    dim: '#586e75',
    accent: '#2aa198',
    accent2: '#859900',
    warn: '#b58900',
    danger: '#dc322f',
    link: '#268bd2',
    border: '#184b59',
    selectionBg: '#1b5868',
    selectionFg: '#fdf6e3',
    scanlines: false,
    glow: 'none'
  }
});

export function getThemePalette(themeId) {
  return THEMES[themeId] || THEMES.stealth;
}

export function buildShadowThemeCss(themeId) {
  const t = getThemePalette(themeId);
  return `
    :host {
      --tm-font: ${MONO_FONT_STACK};
      --tm-bg: ${t.bg};
      --tm-bg-alt: ${t.bgAlt};
      --tm-bg-elevated: ${t.bgElevated};
      --tm-fg: ${t.fg};
      --tm-dim: ${t.dim};
      --tm-accent: ${t.accent};
      --tm-accent2: ${t.accent2};
      --tm-warn: ${t.warn};
      --tm-danger: ${t.danger};
      --tm-link: ${t.link};
      --tm-border: ${t.border};
      --tm-selection-bg: ${t.selectionBg};
      --tm-selection-fg: ${t.selectionFg};
      --tm-glow: ${t.glow};
    }
  `;
}
