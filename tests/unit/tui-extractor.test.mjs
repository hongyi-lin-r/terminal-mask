import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTuiDocument } from '../../src/shared/tui-extractor.js';

function textNode(val) {
  return { nodeType: 3, nodeValue: val, textContent: val };
}

function el(tag, attrs = {}, children = []) {
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    href: attrs.href || '',
    src: attrs.src || '',
    alt: attrs.alt || '',
    value: attrs.value || '',
    childNodes: children,
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k);
    },
    querySelectorAll(sel) {
      const wanted = new Set(sel.split(',').map((s) => s.trim().toUpperCase()));
      const out = [];
      function walk(n) {
        for (const ch of n.childNodes || []) {
          if (ch.nodeType === 1) {
            if (wanted.has(ch.tagName)) out.push(ch);
            walk(ch);
          }
        }
      }
      walk(node);
      return out;
    },
    get textContent() {
      return children.map((c) => c.textContent || c.nodeValue || '').join('');
    }
  };
  return node;
}

test('extractTuiDocument serializes headings, refs, media, code, tables, and skips hidden/empty links', () => {
  const vidNode = el('video', { src: 'https://example.com/demo.mp4', title: 'Product Demo' });
  const mockBody = el('body', {}, [
    el('h1', {}, [textNode('Terminal Mask Docs')]),
    el('p', {}, [
      textNode('Read the '),
      el('a', { href: 'https://example.com/guide' }, [textNode('Guide')]),
      textNode(' or visit '),
      el('a', { href: 'https://example.com/faq' }, [textNode('FAQ')])
    ]),
    el('a', { href: '/wiki/Main_Page' }, []), // Empty icon-only link: must not dump raw URI
    el('div', { 'aria-hidden': 'true' }, [el('p', {}, [textNode('Hidden noise')])]),
    el('img', { src: 'https://example.com/diagram.png', alt: 'System Diagram' }),
    vidNode,
    el('pre', {}, [textNode('const x = 1;\nconsole.log(x);')]),
    el('table', {}, [
      el('tr', {}, [el('th', {}, [textNode('Key')]), el('th', {}, [textNode('Action')])]),
      el('tr', {}, [el('td', {}, [textNode('j/k')]), el('td', {}, [textNode('Scroll')])])
    ]),
    el('button', {}, [textNode('Submit')])
  ]);

  const doc = extractTuiDocument(mockBody);
  assert.equal(doc.blocks.length, 7);
  assert.equal(doc.blocks[0].type, 'heading');
  assert.equal(doc.blocks[0].text, 'Terminal Mask Docs');
  assert.equal(doc.refs.length, 3);
  assert.equal(doc.blocks[2].text, '[IMG: System Diagram]');
  assert.equal(doc.blocks[3].mediaType, 'VIDEO');
  assert.equal(doc.blocks[3].text, '[VID: Product Demo]');
  assert.equal(doc.blocks[3].element, vidNode);
  assert.equal(doc.blocks[4].type, 'code');
  assert.deepEqual(doc.blocks[5].rows, [['Key', 'Action'], ['j/k', 'Scroll']]);
});

test('extractTuiDocument fast-paths visible nodes via checkVisibility() while handling display:contents', () => {
  let computedCalls = 0;
  const visiblePara = {
    nodeType: 1,
    tagName: 'P',
    childNodes: [textNode('Fast visible text')],
    checkVisibility: () => true,
    getAttribute: () => null,
    hasAttribute: () => false
  };
  const displayContentsWrap = {
    nodeType: 1,
    tagName: 'DIV',
    childNodes: [visiblePara],
    checkVisibility: () => false,
    getAttribute: () => null,
    hasAttribute: () => false
  };
  const body = {
    nodeType: 1,
    tagName: 'BODY',
    childNodes: [displayContentsWrap],
    checkVisibility: () => true,
    getAttribute: () => null,
    hasAttribute: () => false
  };

  const doc = extractTuiDocument(body, {
    getComputedStyle: (node) => {
      computedCalls += 1;
      if (node === displayContentsWrap) return { display: 'contents', visibility: 'visible' };
      return { display: 'block', visibility: 'visible' };
    }
  });

  assert.equal(computedCalls, 1);
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].text, 'Fast visible text');
});
