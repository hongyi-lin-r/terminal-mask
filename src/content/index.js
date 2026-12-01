/* global chrome */
import { parseCommand } from '../shared/commands.js';
import { MSG } from '../shared/messages.js';
import {
  clearDomSearch,
  isPromptOpen,
  jumpDomSearch,
  mountChrome,
  openPrompt,
  scheduleScrollUpdate,
  searchDom,
  setHoveredLink,
  showExcludedToast,
  showMessage,
  teardownChrome,
  updateStatusBar
} from './chrome/index.js';
import { mountDomMask, teardownDomMask, updateDomMask } from './dom-mask/index.js';
import { mountKeybindings, teardownKeybindings } from './keybindings.js';
import {
  addExclusion,
  applyEarlyFoucGuard,
  checkUrlChange,
  clearFoucGuard,
  getResolved,
  getSettings,
  initState,
  isExtensionContextValid,
  loadSettings,
  removeExclusion,
  setDisguiseTab,
  setImageMode,
  setShowRefs,
  setSiteEnabled,
  setSiteMode,
  setTheme,
  setVimKeys,
  subscribe,
  teardownState
} from './state.js';
import {
  activateTuiRef,
  clearTuiSearch,
  getTuiScrollPercent,
  isTuiActive,
  jumpTuiSearch,
  mountTuiReader,
  refreshTuiReader,
  scrollTuiBy,
  scrollTuiToBottom,
  scrollTuiToTop,
  searchTui,
  teardownTuiReader,
  updateTuiReader
} from './tui/index.js';

if (!globalThis.__TERMINAL_MASK_MAIN_LOADED__) {
  globalThis.__TERMINAL_MASK_MAIN_LOADED__ = true;

  const instanceId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const SUPERSEDE_EVENT = 'terminal-mask:supersede';
  let superseded = false;
  let activeMode = null;
  let bodyReadyPromise = null;
  let domReadyPromise = null;
  let runtimeMessageListener = null;

  // Ask any orphaned previous extension instance (after reload/update) to tear down cleanly
  document.dispatchEvent(new CustomEvent(SUPERSEDE_EVENT, { detail: instanceId }));

  applyEarlyFoucGuard();

  function waitForBody() {
    if (document.body) return Promise.resolve();
    if (!bodyReadyPromise) {
      bodyReadyPromise = new Promise((resolve) => {
        if (document.readyState !== 'loading') {
          resolve();
          return;
        }
        const obs = new MutationObserver(() => {
          if (document.body) {
            obs.disconnect();
            resolve();
          }
        });
        obs.observe(document.documentElement || document, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', () => {
          obs.disconnect();
          resolve();
        }, { once: true });
      });
    }
    return bodyReadyPromise;
  }

  function waitForDomReady() {
    if (document.readyState !== 'loading') return Promise.resolve();
    if (!domReadyPromise) {
      domReadyPromise = new Promise((resolve) => {
        document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
      });
    }
    return domReadyPromise;
  }

  function teardownAll() {
    activeMode = null;
    clearFoucGuard();
    teardownDomMask();
    teardownTuiReader();
    teardownChrome();
    teardownKeybindings();
  }

  function selfTeardown() {
    if (superseded) return;
    superseded = true;
    teardownAll();
    teardownState();
    document.removeEventListener(SUPERSEDE_EVENT, onSupersede);
    if (runtimeMessageListener) {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
          chrome.runtime.onMessage.removeListener(runtimeMessageListener);
        }
      } catch (_) {
        // Ignore invalidated context
      }
      runtimeMessageListener = null;
    }
  }

  function onSupersede(ev) {
    if (ev && ev.detail && ev.detail !== instanceId) {
      selfTeardown();
    }
  }

  document.addEventListener(SUPERSEDE_EVENT, onSupersede);
  initState(selfTeardown);

  async function executeCommand(rawInput) {
    const parsed = parseCommand(rawInput);
    const resolved = getResolved();
    const tuiOn = resolved.mode === 'tui' && isTuiActive();

    switch (parsed.type) {
      case 'noop':
        return;

      case 'error':
        showMessage(parsed.message);
        return;

      case 'mode':
        await setSiteMode(parsed.value);
        showMessage(`Mode -> ${parsed.value.toUpperCase()}`);
        return;

      case 'off':
        await setSiteEnabled(false);
        return;

      case 'theme':
        await setTheme(parsed.value);
        showMessage(`Theme -> ${parsed.value}`);
        return;

      case 'imageMode':
        await setImageMode(parsed.value);
        showMessage(`Images -> ${parsed.value}`);
        return;

      case 'exclude': {
        const res = await addExclusion(parsed.pattern || resolved.hostname);
        if (res.ok) showExcludedToast(res.pattern);
        else showMessage(`Invalid exclusion pattern: ${parsed.pattern || resolved.hostname}`);
        return;
      }

      case 'unexclude': {
        const res = await removeExclusion(parsed.pattern);
        showMessage(res.ok ? `Removed exclusion: ${res.pattern}` : `Not found: ${res.pattern}`);
        return;
      }

      case 'exclusions': {
        const list = getSettings().excludedSites;
        showMessage(list.length > 0 ? `Excluded (${list.length}): ${list.join(', ')}` : 'Excluded sites: (none)', 5000);
        return;
      }

      case 'open-ref':
        if (!tuiOn) {
          showMessage('Numbered refs [n] work in TUI mode. Run :mode tui first.');
          return;
        }
        showMessage(activateTuiRef(parsed.ref, false).message);
        return;

      case 'navigate':
        window.location.assign(parsed.url);
        return;

      case 'history':
        if (parsed.direction === 'back') window.history.back();
        else window.history.forward();
        return;

      case 'scroll':
        if (parsed.target === 'top') {
          if (tuiOn) scrollTuiToTop();
          else window.scrollTo({ top: 0, behavior: 'auto' });
        } else {
          if (tuiOn) scrollTuiToBottom();
          else window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
        }
        scheduleScrollUpdate();
        return;

      case 'reload':
        if (tuiOn) {
          refreshTuiReader();
          showMessage('TUI buffer refreshed');
        } else {
          window.location.reload();
        }
        return;

      case 'disguise': {
        const next = await setDisguiseTab(parsed.value);
        showMessage(`Tab disguise -> ${next.disguiseTab ? 'ON' : 'OFF'}`);
        return;
      }

      case 'vim': {
        const next = await setVimKeys(parsed.value);
        showMessage(`Vim keys -> ${next.vimKeys ? 'ON' : 'OFF'}`);
        return;
      }

      case 'refs': {
        const next = await setShowRefs(parsed.value);
        showMessage(`Link [n] refs -> ${next.showRefs ? 'ON' : 'OFF'}`);
        return;
      }

      case 'search': {
        const count = tuiOn ? searchTui(parsed.query) : searchDom(parsed.query);
        showMessage(
          count > 0 ? `/${parsed.query} — ${count} matches (n/N to jump, Esc to clear)` : `Pattern not found: ${parsed.query}`
        );
        return;
      }

      case 'help':
        showMessage(
          ':mode dom|tui | :theme stealth|crt|amber|solarized | :img tags|ascii|hide|show | :exclude [pat] | :refs | :<num> | :disguise | :off',
          6500
        );
        return;

      default:
        break;
    }
  }

  function handleJumpSearch(delta) {
    const resolved = getResolved();
    const tuiOn = resolved.mode === 'tui' && isTuiActive();
    const res = tuiOn ? jumpTuiSearch(delta) : jumpDomSearch(delta);
    if (res.total > 0) showMessage(`Match ${res.index}/${res.total}`);
    return res;
  }

  function handleEscape() {
    const resolved = getResolved();
    if (resolved.mode === 'tui') clearTuiSearch();
    else clearDomSearch();
  }

  async function applyResolvedState(resolved, _settings, reason) {
    if (superseded || !isExtensionContextValid()) {
      selfTeardown();
      return;
    }
    if (!resolved || !resolved.supported || resolved.excluded || !resolved.enabled) {
      teardownAll();
      return;
    }

    await waitForBody();
    if (superseded || !isExtensionContextValid()) {
      selfTeardown();
      return;
    }
    const latest = getResolved();
    if (!latest.enabled || latest.excluded) {
      teardownAll();
      return;
    }

    if (latest.mode === 'tui') {
      if (activeMode === 'dom') teardownDomMask();
      if (document.readyState === 'loading') {
        document.documentElement.setAttribute('data-terminal-mask', 'tui');
        document.documentElement.setAttribute('data-terminal-mask-theme', latest.theme || 'stealth');
        await waitForDomReady();
        const postLoad = getResolved();
        if (!postLoad.enabled || postLoad.excluded || postLoad.mode !== 'tui') return;
      }
      if (activeMode === 'tui') {
        updateTuiReader(latest);
      } else {
        activeMode = 'tui';
        mountTuiReader(latest, {
          onStatusChange: () => scheduleScrollUpdate(),
          onLinkHover: (text) => setHoveredLink(text)
        });
      }
    } else {
      if (activeMode === 'tui') teardownTuiReader();
      if (activeMode === 'dom') {
        updateDomMask(latest);
      } else {
        activeMode = 'dom';
        mountDomMask(latest);
        if (document.readyState === 'loading') {
          waitForDomReady().then(() => {
            const postLoad = getResolved();
            if (activeMode === 'dom' && postLoad.enabled && !postLoad.excluded) {
              updateDomMask(postLoad);
            }
          });
        }
      }
    }

    mountChrome(latest, {
      onCommand: executeCommand,
      getTuiScrollPercent
    });

    mountKeybindings({
      getResolved,
      isPromptOpen,
      openPrompt,
      onJumpSearch: handleJumpSearch,
      onEscape: handleEscape,
      scrollBy: (dy) => {
        if (getResolved().mode === 'tui' && isTuiActive()) scrollTuiBy(dy);
        else window.scrollBy({ top: dy, behavior: 'auto' });
      },
      scrollToTop: () => {
        if (getResolved().mode === 'tui' && isTuiActive()) scrollTuiToTop();
        else window.scrollTo({ top: 0, behavior: 'auto' });
      },
      scrollToBottom: () => {
        if (getResolved().mode === 'tui' && isTuiActive()) scrollTuiToBottom();
        else window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
      }
    });

    if (reason === 'url-change' && latest.mode === 'tui') {
      setTimeout(() => {
        if (isTuiActive()) refreshTuiReader();
      }, 350);
    } else if (reason === 'url-change') {
      updateStatusBar();
    }
  }

  subscribe(applyResolvedState);
  loadSettings();

  if (isExtensionContextValid() && chrome.runtime.onMessage) {
    runtimeMessageListener = (message, _sender, sendResponse) => {
      if (superseded || !isExtensionContextValid()) {
        selfTeardown();
        return false;
      }
      if (!message || typeof message !== 'object') return false;

      if (message.type === MSG.PING) {
        sendResponse({ ok: true, mode: activeMode });
        return false;
      }

      if (message.type === MSG.RELOAD_STATE) {
        loadSettings().then(() => sendResponse({ ok: true }));
        return true;
      }

      if (message.type === MSG.URL_CHANGED) {
        checkUrlChange();
        sendResponse({ ok: true });
        return false;
      }

      return false;
    };
    chrome.runtime.onMessage.addListener(runtimeMessageListener);
  }
}
