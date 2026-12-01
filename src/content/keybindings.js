let isMounted = false;
let lastGTime = 0;
let ctx = {};

function isEditableEventTarget(ev) {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
  for (let i = 0; i < path.length; i += 1) {
    const el = path[i];
    if (!el || el.nodeType !== 1) continue;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    if (el.getAttribute && el.getAttribute('role') === 'textbox') return true;
  }
  return false;
}

function onKeyDown(ev) {
  if (!isMounted || !ev.isTrusted || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ctx.isPromptOpen && ctx.isPromptOpen()) return;
  if (isEditableEventTarget(ev)) return;

  const resolved = ctx.getResolved ? ctx.getResolved() : null;
  if (!resolved || !resolved.enabled) return;

  if (ev.key === ':') {
    ev.preventDefault();
    if (ctx.openPrompt) ctx.openPrompt(':');
    return;
  }

  if (ev.key === '/') {
    ev.preventDefault();
    if (ctx.openPrompt) ctx.openPrompt('/');
    return;
  }

  if (ev.key === 'Escape') {
    if (ctx.onEscape) ctx.onEscape();
    return;
  }

  if (ev.key === 'n') {
    const res = ctx.onJumpSearch ? ctx.onJumpSearch(1) : null;
    if (res && res.total > 0) ev.preventDefault();
    return;
  }

  if (ev.key === 'N') {
    const res = ctx.onJumpSearch ? ctx.onJumpSearch(-1) : null;
    if (res && res.total > 0) ev.preventDefault();
    return;
  }

  if (!resolved.vimKeys) return;

  const halfPage = Math.max(240, Math.round(window.innerHeight * 0.5));

  switch (ev.key) {
    case 'j':
      ev.preventDefault();
      ctx.scrollBy(88);
      break;
    case 'k':
      ev.preventDefault();
      ctx.scrollBy(-88);
      break;
    case 'd':
      ev.preventDefault();
      ctx.scrollBy(halfPage);
      break;
    case 'u':
      ev.preventDefault();
      ctx.scrollBy(-halfPage);
      break;
    case 'g': {
      const now = Date.now();
      if (now - lastGTime < 500) {
        ev.preventDefault();
        ctx.scrollToTop();
        lastGTime = 0;
      } else {
        lastGTime = now;
      }
      break;
    }
    case 'G':
      ev.preventDefault();
      ctx.scrollToBottom();
      break;
    case 'H':
      ev.preventDefault();
      window.history.back();
      break;
    case 'L':
      ev.preventDefault();
      window.history.forward();
      break;
    default:
      break;
  }
}

export function mountKeybindings(nextCtx) {
  ctx = nextCtx || {};
  if (isMounted) return;
  isMounted = true;
  window.addEventListener('keydown', onKeyDown, true);
}

export function teardownKeybindings() {
  if (!isMounted) return;
  isMounted = false;
  window.removeEventListener('keydown', onKeyDown, true);
}
