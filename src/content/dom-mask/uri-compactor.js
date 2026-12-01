import { compactUriLabel } from '../../shared/media-labels.js';

let scannedUris = new WeakSet();

/**
 * Non-destructive raw-URI compaction: sets a data attribute rendered via CSS ::after
 * so page-owned text nodes (React/Vue/Svelte) are NEVER mutated.
 */
export function compactRawUriLinks(rootNode) {
  if (!rootNode || !rootNode.querySelectorAll) return;
  const links = rootNode.querySelectorAll('a[href]');
  let evaluated = 0;
  for (let i = 0; i < links.length && evaluated < 500; i += 1) {
    const a = links[i];
    if (
      scannedUris.has(a) ||
      a.hasAttribute('data-tm-compact-uri') ||
      a.childElementCount > 0 ||
      a.closest('#terminal-mask-root, #terminal-mask-tui-root')
    ) {
      continue;
    }
    scannedUris.add(a);
    evaluated += 1;
    const raw = (a.textContent || '').trim();
    if (raw.length > 36 && /^https?:\/\/\S+$/i.test(raw)) {
      const compacted = compactUriLabel(raw);
      if (compacted && compacted !== raw) {
        a.setAttribute('data-tm-compact-uri', compacted);
        if (!a.title) {
          a.title = raw;
          a.setAttribute('data-tm-added-title', '1');
        }
      }
    }
  }
}

export function restoreRawUriLinks() {
  scannedUris = new WeakSet();
  document.querySelectorAll('a[data-tm-compact-uri]').forEach((a) => {
    a.removeAttribute('data-tm-compact-uri');
    if (a.getAttribute('data-tm-added-title') === '1') {
      a.removeAttribute('title');
      a.removeAttribute('data-tm-added-title');
    }
  });
}
