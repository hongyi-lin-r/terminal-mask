import { collapseWhitespace, compactUriLabel, formatMediaLabel } from './media-labels.js';

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK', 'HEAD', 'TITLE', 'AUDIO'
]);

const BLOCK_TAGS_RE =
  /^(DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|NAV|ASIDE|UL|OL|LI|P|H[1-6]|PRE|TABLE|BLOCKQUOTE|FORM|FIGURE|HR|DL|DT|DD)$/;

export function isNodeHidden(node, getComputed) {
  if (!node || node.nodeType !== 1) return false;
  if (node.id === 'terminal-mask-root' || node.id === 'terminal-mask-tui-root') return true;
  if (node.hidden) return true;
  if (typeof node.getAttribute === 'function') {
    if (node.getAttribute('aria-hidden') === 'true') return true;
    if (node.getAttribute('data-tm-injected') === 'true') return true;
    if (node.hasAttribute && node.hasAttribute('hidden')) return true;
  }
  if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) {
    return true;
  }
  if (typeof node.checkVisibility === 'function') {
    try {
      if (node.checkVisibility({ checkVisibilityCSS: true })) {
        return false;
      }
    } catch (_) {
      // Fall through
    }
  }
  if (typeof getComputed === 'function') {
    try {
      const style = getComputed(node);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) {
        return true;
      }
    } catch (_) {
      // Ignore
    }
  }
  return false;
}

/**
 * Serializes a DOM tree into clean terminal blocks and numbered link/action refs.
 */
export function extractTuiDocument(rootElement, options = {}) {
  const getComputed = options.getComputedStyle || null;
  const maxBlocks = options.maxBlocks || 1500;
  const blocks = [];
  const refs = [];
  let refCounter = 0;

  function registerRef(kind, label, href, element) {
    refCounter += 1;
    const entry = {
      id: refCounter,
      kind,
      label: collapseWhitespace(label) || href || kind,
      href: href || '',
      element: element || null
    };
    refs.push(entry);
    return entry;
  }

  function extractInlineSegments(node) {
    const segments = [];
    const children = node.childNodes || [];

    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (child.nodeType === 3) {
        const text = String(child.nodeValue || '').replace(/\s+/g, ' ');
        if (text.trim()) {
          segments.push({ type: 'text', text });
        } else if (text.length > 0 && segments.length > 0) {
          segments.push({ type: 'text', text: ' ' });
        }
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = (child.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag) || isNodeHidden(child, getComputed)) continue;

      if (tag === 'BR') {
        segments.push({ type: 'br' });
      } else if (tag === 'A') {
        const href = (child.getAttribute && child.getAttribute('href')) || child.href || '';
        const resolvedHref = child.href || href;
        const rawLabel = collapseWhitespace(child.textContent);
        const wrappedImg = !rawLabel && child.querySelector ? child.querySelector('img') : null;
        if (wrappedImg) {
          const src = (wrappedImg.getAttribute && wrappedImg.getAttribute('src')) || wrappedImg.src || '';
          const alt = (wrappedImg.getAttribute && wrappedImg.getAttribute('alt')) || wrappedImg.alt || '';
          const imgLabel = formatMediaLabel('IMG', alt, src);
          segments.push({ type: 'media', text: imgLabel, src, alt, href: resolvedHref });
        } else {
          const fallbackAttr = !rawLabel && child.getAttribute
            ? collapseWhitespace(child.getAttribute('aria-label') || child.getAttribute('title') || '')
            : '';
          const label = compactUriLabel(rawLabel || fallbackAttr);
          if (label) {
            const ref = registerRef('link', label, resolvedHref, child);
            segments.push({ type: 'link', text: label, ref: ref.id, href: ref.href });
          }
        }
      } else if (tag === 'IMG') {
        const src = (child.getAttribute && child.getAttribute('src')) || child.src || '';
        const alt = (child.getAttribute && child.getAttribute('alt')) || child.alt || '';
        const label = formatMediaLabel('IMG', alt, src);
        segments.push({ type: 'media', text: label, src, alt });
      } else if (tag === 'CODE' || tag === 'KBD') {
        const text = collapseWhitespace(child.textContent);
        if (text) segments.push({ type: 'code', text });
      } else if (tag === 'STRONG' || tag === 'B') {
        const text = collapseWhitespace(child.textContent);
        if (text) segments.push({ type: 'strong', text });
      } else if (tag === 'BUTTON') {
        const label = collapseWhitespace(child.textContent) || 'button';
        const ref = registerRef('button', label, '', child);
        segments.push({ type: 'button', text: label, ref: ref.id });
      } else {
        segments.push(...extractInlineSegments(child));
      }
    }
    return segments;
  }

  function segmentsText(segments) {
    return collapseWhitespace(segments.map((s) => s.text || '').join(' '));
  }

  function walk(node) {
    if (!node || blocks.length >= maxBlocks || node.nodeType !== 1) return;
    const tag = (node.tagName || '').toUpperCase();
    if (SKIP_TAGS.has(tag) || isNodeHidden(node, getComputed)) return;

    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag.slice(1));
      const segments = extractInlineSegments(node);
      const text = segmentsText(segments);
      if (text) blocks.push({ type: 'heading', level, text, segments });
      return;
    }

    if (tag === 'PRE') {
      const rawCode = String(node.textContent || '').replace(/^\n+|\n+$/g, '');
      if (rawCode.trim()) blocks.push({ type: 'code', text: rawCode });
      return;
    }

    if (tag === 'HR') {
      blocks.push({ type: 'hr', text: '─'.repeat(60) });
      return;
    }

    if (tag === 'IMG' || tag === 'VIDEO') {
      const src = (node.getAttribute && node.getAttribute('src')) || node.currentSrc || node.src || '';
      const alt = (node.getAttribute && (node.getAttribute('alt') || node.getAttribute('aria-label') || node.getAttribute('title'))) || node.alt || '';
      const label = formatMediaLabel(tag, alt, src);
      blocks.push({ type: 'media', text: label, src, alt, mediaType: tag, element: node });
      return;
    }

    if (tag === 'BLOCKQUOTE') {
      const segments = extractInlineSegments(node);
      const text = segmentsText(segments);
      if (text) blocks.push({ type: 'quote', text, segments });
      return;
    }

    if (tag === 'LI') {
      const segments = extractInlineSegments(node);
      const text = segmentsText(segments);
      if (text) blocks.push({ type: 'list-item', text, segments });
      return;
    }

    if (tag === 'P') {
      const segments = extractInlineSegments(node);
      const text = segmentsText(segments);
      if (text) blocks.push({ type: 'paragraph', text, segments });
      return;
    }

    if (tag === 'TABLE') {
      const rows = [];
      const trNodes = node.querySelectorAll ? node.querySelectorAll('tr') : [];
      for (let r = 0; r < trNodes.length && r < 80; r += 1) {
        const cells = trNodes[r].querySelectorAll ? trNodes[r].querySelectorAll('th, td') : [];
        const rowValues = [];
        for (let c = 0; c < cells.length; c += 1) {
          rowValues.push(collapseWhitespace(cells[c].textContent));
        }
        if (rowValues.some(Boolean)) rows.push(rowValues);
      }
      if (rows.length > 0) blocks.push({ type: 'table', rows });
      return;
    }

    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      const inputType = ((node.getAttribute && node.getAttribute('type')) || node.type || 'text').toLowerCase();
      if (inputType === 'hidden' || inputType === 'checkbox' || inputType === 'radio' || inputType === 'submit' || inputType === 'button') {
        return;
      }
      const placeholder =
        (node.getAttribute && node.getAttribute('placeholder')) ||
        (node.getAttribute && node.getAttribute('aria-label')) ||
        (node.getAttribute && node.getAttribute('name')) ||
        inputType;
      const ref = registerRef('input', placeholder, '', node);
      blocks.push({ type: 'input', ref: ref.id, inputType, placeholder, value: node.value || '' });
      return;
    }

    if (tag === 'BUTTON') {
      const label = collapseWhitespace(node.textContent) || 'button';
      const ref = registerRef('button', label, '', node);
      blocks.push({ type: 'button', ref: ref.id, text: label });
      return;
    }

    if (tag === 'A') {
      const href = (node.getAttribute && node.getAttribute('href')) || node.href || '';
      const resolvedHref = node.href || href;
      const rawLabel = collapseWhitespace(node.textContent);
      const wrappedImg = !rawLabel && node.querySelector ? node.querySelector('img') : null;
      if (wrappedImg) {
        const src = (wrappedImg.getAttribute && wrappedImg.getAttribute('src')) || wrappedImg.src || '';
        const alt = (wrappedImg.getAttribute && wrappedImg.getAttribute('alt')) || wrappedImg.alt || '';
        const imgLabel = formatMediaLabel('IMG', alt, src);
        blocks.push({ type: 'media', text: imgLabel, src, alt, href: resolvedHref, mediaType: 'IMG' });
        return;
      }
      const fallbackAttr = !rawLabel && node.getAttribute
        ? collapseWhitespace(node.getAttribute('aria-label') || node.getAttribute('title') || '')
        : '';
      const label = compactUriLabel(rawLabel || fallbackAttr);
      if (label) {
        const ref = registerRef('link', label, resolvedHref, node);
        blocks.push({
          type: 'paragraph',
          text: label,
          segments: [{ type: 'link', text: label, ref: ref.id, href: ref.href }]
        });
      }
      return;
    }

    const children = node.childNodes || [];
    let hasBlockChild = false;
    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch.nodeType === 1) {
        const cTag = (ch.tagName || '').toUpperCase();
        if (!SKIP_TAGS.has(cTag) && BLOCK_TAGS_RE.test(cTag)) {
          hasBlockChild = true;
          break;
        }
      }
    }

    if (!hasBlockChild) {
      const segments = extractInlineSegments(node);
      const text = segmentsText(segments);
      if (text) {
        blocks.push({ type: 'paragraph', text, segments });
        return;
      }
    }

    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch.nodeType === 1) {
        walk(ch);
      } else if (ch.nodeType === 3) {
        const loneText = collapseWhitespace(ch.nodeValue);
        if (loneText && loneText.length > 1) {
          blocks.push({
            type: 'paragraph',
            text: loneText,
            segments: [{ type: 'text', text: loneText }]
          });
        }
      }
    }
  }

  if (rootElement) walk(rootElement);
  return { blocks, refs };
}
