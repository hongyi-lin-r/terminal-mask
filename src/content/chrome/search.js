function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function supportsCustomHighlights() {
  return (
    typeof CSS !== 'undefined' &&
    Boolean(CSS.highlights) &&
    typeof Highlight === 'function'
  );
}

/**
 * Reusable TreeWalker text-search highlighter shared by BOTH Live DOM Mask
 * (non-mutating CSS Custom Highlight API) and Shadow DOM TUI Reader (<mark>).
 */
export function createTextSearch(options) {
  const {
    getRoot,
    markClass,
    currentClass,
    highlightName = 'tm-search-hit',
    currentHighlightName = 'tm-search-hit-current',
    useCustomHighlights = false,
    excludeSelector = '',
    markInjectedAttr = false,
    maxNodes = 400
  } = options;

  let marks = [];
  let ranges = [];
  let currentIdx = -1;

  function canUseHighlights() {
    return Boolean(useCustomHighlights && supportsCustomHighlights());
  }

  function clear() {
    if (ranges.length > 0 && supportsCustomHighlights()) {
      CSS.highlights.delete(highlightName);
      CSS.highlights.delete(currentHighlightName);
    }
    ranges = [];

    for (let i = 0; i < marks.length; i += 1) {
      const mark = marks[i];
      const parent = mark.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(mark.textContent), mark);
      }
    }
    marks = [];
    currentIdx = -1;
  }

  function focusCurrent() {
    if (canUseHighlights() && ranges.length > 0) {
      const curRange = ranges[currentIdx];
      if (curRange) {
        CSS.highlights.set(currentHighlightName, new Highlight(curRange));
        const anchorEl =
          curRange.startContainer && curRange.startContainer.nodeType === 1
            ? curRange.startContainer
            : curRange.startContainer && curRange.startContainer.parentElement;
        if (anchorEl && typeof anchorEl.scrollIntoView === 'function') {
          anchorEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      return;
    }

    for (let i = 0; i < marks.length; i += 1) {
      marks[i].classList.remove(currentClass);
    }
    const cur = marks[currentIdx];
    if (cur) {
      cur.classList.add(currentClass);
      cur.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function search(query) {
    clear();
    const root = getRoot();
    const q = String(query || '').trim();
    if (!q || !root) return 0;

    // RegExp with 'gi' avoids Unicode toLowerCase() length-drift bugs (e.g. 'İ')
    const reTest = new RegExp(escapeRegExp(q), 'i');
    const reExec = new RegExp(escapeRegExp(q), 'gi');

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (excludeSelector && parent.closest(excludeSelector)) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && reTest.test(node.nodeValue)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      }
    });

    const textNodes = [];
    let n;
    while ((n = walker.nextNode()) && textNodes.length < maxNodes) {
      textNodes.push(n);
    }

    if (canUseHighlights()) {
      for (let i = 0; i < textNodes.length; i += 1) {
        const tn = textNodes[i];
        const val = tn.nodeValue || '';
        reExec.lastIndex = 0;
        let match;
        while ((match = reExec.exec(val)) !== null) {
          if (match[0].length === 0) {
            reExec.lastIndex += 1;
            continue;
          }
          const range = new Range();
          range.setStart(tn, match.index);
          range.setEnd(tn, match.index + match[0].length);
          ranges.push(range);
        }
      }

      if (ranges.length > 0) {
        CSS.highlights.set(highlightName, new Highlight(...ranges));
        currentIdx = 0;
        focusCurrent();
      }
      return ranges.length;
    }

    for (let i = 0; i < textNodes.length; i += 1) {
      const tn = textNodes[i];
      const val = tn.nodeValue || '';
      reExec.lastIndex = 0;
      let match = reExec.exec(val);
      if (!match) continue;

      let idx = 0;
      const frag = document.createDocumentFragment();
      while (match !== null) {
        if (match[0].length === 0) {
          reExec.lastIndex += 1;
          match = reExec.exec(val);
          continue;
        }
        if (match.index > idx) frag.appendChild(document.createTextNode(val.slice(idx, match.index)));
        const mark = document.createElement('mark');
        mark.className = markClass;
        if (markInjectedAttr) mark.setAttribute('data-tm-injected', 'true');
        mark.textContent = match[0];
        frag.appendChild(mark);
        marks.push(mark);
        idx = match.index + match[0].length;
        match = reExec.exec(val);
      }
      if (idx < val.length) frag.appendChild(document.createTextNode(val.slice(idx)));
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    }

    if (marks.length > 0) {
      currentIdx = 0;
      focusCurrent();
    }
    return marks.length;
  }

  function jump(delta) {
    const total = canUseHighlights() ? ranges.length : marks.length;
    if (total === 0) return { index: 0, total: 0 };
    currentIdx = (currentIdx + delta + total) % total;
    focusCurrent();
    return { index: currentIdx + 1, total };
  }

  return { search, jump, clear };
}
