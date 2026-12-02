let scannedSurfaces = new WeakSet();
let pendingChunkIdleId = 0;
let pendingChunkTimer = null;
let pendingQueue = [];

const SURFACE_SELECTOR = 'header, nav, footer, aside, div, section, article, main, form';
const MAX_NEW_PER_PASS = 400;

function isOwnElement(el) {
  return (
    el.id === 'terminal-mask-root' ||
    el.id === 'terminal-mask-tui-root' ||
    el.id === 'tm-hover-preview-host' ||
    el.id === 'tm-media-portal' ||
    el.getAttribute('data-tm-injected') === 'true'
  );
}

function evaluateCandidateList(candidates, startIdx, budget) {
  const vh = window.innerHeight;
  const writes = [];
  let evaluated = 0;
  let idx = startIdx;

  for (; idx < candidates.length && evaluated < budget; idx += 1) {
    const el = candidates[idx];
    if (!el || !el.isConnected || scannedSurfaces.has(el) || isOwnElement(el)) {
      continue;
    }
    scannedSurfaces.add(el);
    evaluated += 1;
    try {
      const style = window.getComputedStyle(el);
      if (style.position === 'fixed' || style.position === 'sticky') {
        let isTop = false;
        let isBottom = false;
        if (style.position === 'fixed') {
          const rect = el.getBoundingClientRect();
          if (rect.height > 0 && rect.height <= 120) {
            if (rect.top >= -2 && rect.top < 30 && rect.bottom < vh - 60) {
              isTop = true;
            } else if (rect.bottom > vh - 32 && rect.bottom <= vh + 2 && rect.top > 60) {
              isBottom = true;
            }
          }
        }
        writes.push({ el, isTop, isBottom });
      }
    } catch (_) {
      // Ignore detached nodes
    }
  }

  return { writes, nextIdx: idx, evaluated };
}

function cancelPendingChunks() {
  pendingQueue = [];
  if (pendingChunkTimer) {
    clearTimeout(pendingChunkTimer);
    pendingChunkTimer = null;
  }
  if (pendingChunkIdleId && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(pendingChunkIdleId);
    pendingChunkIdleId = 0;
  }
}

function flushNextChunk() {
  pendingChunkIdleId = 0;
  pendingChunkTimer = null;
  if (pendingQueue.length === 0) return;

  const writes = [];
  let remainingBudget = MAX_NEW_PER_PASS;

  while (pendingQueue.length > 0 && remainingBudget > 0) {
    const job = pendingQueue[0];
    const res = evaluateCandidateList(job.candidates, job.idx, remainingBudget);
    for (let i = 0; i < res.writes.length; i += 1) writes.push(res.writes[i]);
    remainingBudget -= res.evaluated;
    job.idx = res.nextIdx;
    if (job.idx >= job.candidates.length) {
      pendingQueue.shift();
    }
  }

  applySolidSurfaceWrites(writes);

  if (pendingQueue.length > 0) {
    scheduleNextChunk();
  }
}

function scheduleNextChunk() {
  if (pendingChunkIdleId || pendingChunkTimer || pendingQueue.length === 0) return;
  if (typeof window.requestIdleCallback === 'function') {
    pendingChunkIdleId = window.requestIdleCallback(flushNextChunk, { timeout: 300 });
  } else {
    pendingChunkTimer = setTimeout(flushNextChunk, 60);
  }
}

/**
 * Pure read pass across one or more roots; queues leftover candidates into idle chunks
 * so large pages scan beyond the first 400 nodes without blocking frames.
 */
export function collectSolidSurfaceWrites(roots) {
  if (!roots || roots.length === 0) return [];
  const allWrites = [];
  let remainingBudget = MAX_NEW_PER_PASS;

  for (let r = 0; r < roots.length; r += 1) {
    const rootNode = roots[r];
    if (!rootNode || !rootNode.querySelectorAll) continue;
    const candidates = Array.from(rootNode.querySelectorAll(SURFACE_SELECTOR));
    if (rootNode.nodeType === 1 && rootNode.matches && rootNode.matches(SURFACE_SELECTOR)) {
      candidates.unshift(rootNode);
    }
    if (candidates.length === 0) continue;

    if (remainingBudget > 0) {
      const res = evaluateCandidateList(candidates, 0, remainingBudget);
      for (let i = 0; i < res.writes.length; i += 1) allWrites.push(res.writes[i]);
      remainingBudget -= res.evaluated;
      if (res.nextIdx < candidates.length) {
        pendingQueue.push({ candidates, idx: res.nextIdx });
      }
    } else {
      pendingQueue.push({ candidates, idx: 0 });
    }
  }

  if (pendingQueue.length > 0) {
    scheduleNextChunk();
  }

  return allWrites;
}

export function applySolidSurfaceWrites(writes) {
  if (!writes || writes.length === 0) return;
  for (let i = 0; i < writes.length; i += 1) {
    const item = writes[i];
    if (!item.el.isConnected) continue;
    item.el.setAttribute('data-tm-surface', 'solid');
    if (item.isTop) item.el.setAttribute('data-tm-fixed-top', '1');
    else if (item.isBottom) item.el.setAttribute('data-tm-fixed-bottom', '1');
  }
}

/**
 * 2-Pass Read -> Write batching for fixed/sticky surfaces so we never interleave
 * getComputedStyle()/getBoundingClientRect() with setAttribute() (zero layout thrashing).
 */
export function markSolidSurfaces(rootNode) {
  if (!rootNode) return;
  const writes = collectSolidSurfaceWrites([rootNode]);
  applySolidSurfaceWrites(writes);
}

export function clearSolidSurfaces() {
  cancelPendingChunks();
  scannedSurfaces = new WeakSet();
  document.querySelectorAll('[data-tm-surface], [data-tm-fixed-top], [data-tm-fixed-bottom]').forEach((el) => {
    el.removeAttribute('data-tm-surface');
    el.removeAttribute('data-tm-fixed-top');
    el.removeAttribute('data-tm-fixed-bottom');
  });
}
