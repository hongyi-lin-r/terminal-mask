/* global chrome */
import {
  SESSION_CACHE_KEY,
  STORAGE_KEY,
  VALID_IMAGE_MODES,
  VALID_MODES,
  VALID_THEMES
} from '../shared/constants.js';
import {
  dedupePatterns,
  mergeSettings,
  normalizeExclusionPattern,
  resolveSiteState
} from '../shared/exclusions.js';
import { MSG } from '../shared/messages.js';

let currentSettings = mergeSettings(null);
let currentResolved = resolveSiteState(window.location.href, currentSettings);
let lastUrl = window.location.href;
const listeners = new Set();
let storageChangeListener = null;
let navSuccessListener = null;
let invalidatedCallback = null;
let isStateInitialized = false;

export function isExtensionContextValid() {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  } catch (_) {
    return false;
  }
}

function handleContextInvalidated() {
  if (typeof invalidatedCallback === 'function') {
    const cb = invalidatedCallback;
    invalidatedCallback = null;
    try {
      cb();
    } catch (_) {
      // Ignore teardown errors
    }
  }
}

function readSessionCache() {
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeSessionCache(resolved) {
  try {
    if (resolved && resolved.enabled && !resolved.excluded) {
      window.sessionStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({
          enabled: true,
          theme: resolved.theme
        })
      );
    } else {
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
    }
  } catch (_) {
    // Sandboxed frames may block sessionStorage
  }
}

export function clearSessionCache() {
  try {
    window.sessionStorage.removeItem(SESSION_CACHE_KEY);
  } catch (_) {
    // Ignore
  }
}

export function applyEarlyFoucGuard() {
  const cached = readSessionCache();
  if (!cached || !cached.enabled) return false;
  const html = document.documentElement;
  if (!html) return false;
  html.setAttribute('data-terminal-mask-guard', '1');
  html.setAttribute('data-terminal-mask-theme', cached.theme || 'stealth');
  return true;
}

export function clearFoucGuard() {
  const html = document.documentElement;
  if (html) html.removeAttribute('data-terminal-mask-guard');
}

function notifyListeners(reason) {
  for (const fn of listeners) {
    try {
      fn(currentResolved, currentSettings, reason);
    } catch (_) {
      // Keep listeners isolated
    }
  }
}

function recompute(reason) {
  if (!isExtensionContextValid()) {
    handleContextInvalidated();
    return;
  }
  currentResolved = resolveSiteState(window.location.href, currentSettings);
  writeSessionCache(currentResolved);
  clearFoucGuard();
  notifyListeners(reason);
  if (reason === 'url-change') {
    try {
      chrome.runtime.sendMessage({ type: MSG.SYNC_BADGE, url: window.location.href }).catch(() => {});
    } catch (_) {
      handleContextInvalidated();
    }
  }
}

export async function loadSettings() {
  if (!isExtensionContextValid()) {
    handleContextInvalidated();
    return currentResolved;
  }
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    currentSettings = mergeSettings(data[STORAGE_KEY]);
  } catch (_) {
    if (!isExtensionContextValid()) {
      handleContextInvalidated();
      return currentResolved;
    }
    currentSettings = mergeSettings(null);
  }
  recompute('init');
  return currentResolved;
}

export async function updateSettings(updater) {
  if (!isExtensionContextValid()) {
    handleContextInvalidated();
    return currentResolved;
  }
  let base = mergeSettings(currentSettings);
  try {
    const fresh = await chrome.storage.local.get(STORAGE_KEY);
    base = mergeSettings(fresh[STORAGE_KEY]);
  } catch (_) {
    if (!isExtensionContextValid()) {
      handleContextInvalidated();
      return currentResolved;
    }
  }
  const next = mergeSettings(typeof updater === 'function' ? updater(base) : updater);
  currentSettings = next;
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
  } catch (_) {
    if (!isExtensionContextValid()) {
      handleContextInvalidated();
      return currentResolved;
    }
  }
  recompute('local-update');
  return currentResolved;
}

export async function setSiteEnabled(enabled) {
  const hostname = currentResolved.hostname;
  if (!hostname) return currentResolved;
  return updateSettings((s) => ({
    ...s,
    siteRules: {
      ...s.siteRules,
      [hostname]: { ...(s.siteRules[hostname] || {}), enabled: Boolean(enabled) }
    }
  }));
}

export async function setSiteMode(mode) {
  const hostname = currentResolved.hostname;
  if (!hostname || !VALID_MODES.includes(mode)) return currentResolved;
  return updateSettings((s) => ({
    ...s,
    siteRules: {
      ...s.siteRules,
      [hostname]: { ...(s.siteRules[hostname] || {}), enabled: true, mode }
    }
  }));
}

export async function setTheme(theme) {
  if (!VALID_THEMES.includes(theme)) return currentResolved;
  return updateSettings((s) => ({ ...s, theme }));
}

export async function setImageMode(imageMode) {
  if (!VALID_IMAGE_MODES.includes(imageMode)) return currentResolved;
  return updateSettings((s) => ({ ...s, imageMode }));
}

export async function setDisguiseTab(value) {
  return updateSettings((s) => ({
    ...s,
    disguiseTab: value === 'toggle' ? !s.disguiseTab : Boolean(value)
  }));
}

export async function setVimKeys(value) {
  return updateSettings((s) => ({
    ...s,
    vimKeys: value === 'toggle' ? !s.vimKeys : Boolean(value)
  }));
}

export async function setShowRefs(value) {
  return updateSettings((s) => ({
    ...s,
    showRefs: value === 'toggle' ? !s.showRefs : Boolean(value)
  }));
}

export async function addExclusion(rawPattern) {
  const target = normalizeExclusionPattern(rawPattern || currentResolved.hostname);
  if (!target) return { ok: false, pattern: '' };
  clearSessionCache();
  await updateSettings((s) => ({
    ...s,
    excludedSites: dedupePatterns([...s.excludedSites, target])
  }));
  return { ok: true, pattern: target };
}

export async function removeExclusion(rawPattern) {
  const target = normalizeExclusionPattern(rawPattern);
  if (!target) return { ok: false, pattern: '' };
  const existed = currentSettings.excludedSites.includes(target);
  await updateSettings((s) => ({
    ...s,
    excludedSites: s.excludedSites.filter((p) => p !== target)
  }));
  return { ok: existed, pattern: target };
}

export function checkUrlChange() {
  if (window.location.href !== lastUrl) {
    lastUrl = window.location.href;
    recompute('url-change');
  }
}

export function initState(onInvalidated) {
  if (isStateInitialized) return;
  isStateInitialized = true;
  invalidatedCallback = typeof onInvalidated === 'function' ? onInvalidated : null;

  window.addEventListener('popstate', checkUrlChange);
  window.addEventListener('hashchange', checkUrlChange);
  if (typeof window.navigation === 'object' && window.navigation && typeof window.navigation.addEventListener === 'function') {
    navSuccessListener = () => setTimeout(checkUrlChange, 0);
    window.navigation.addEventListener('navigatesuccess', navSuccessListener);
  }

  if (isExtensionContextValid() && chrome.storage && chrome.storage.onChanged) {
    storageChangeListener = (changes, areaName) => {
      if (!isExtensionContextValid()) {
        handleContextInvalidated();
        return;
      }
      if (areaName === 'local' && changes[STORAGE_KEY]) {
        currentSettings = mergeSettings(changes[STORAGE_KEY].newValue);
        recompute('storage-sync');
      }
    };
    chrome.storage.onChanged.addListener(storageChangeListener);
  }
}

export function teardownState() {
  if (!isStateInitialized) return;
  isStateInitialized = false;
  invalidatedCallback = null;
  listeners.clear();
  window.removeEventListener('popstate', checkUrlChange);
  window.removeEventListener('hashchange', checkUrlChange);
  if (navSuccessListener && typeof window.navigation === 'object' && window.navigation && typeof window.navigation.removeEventListener === 'function') {
    window.navigation.removeEventListener('navigatesuccess', navSuccessListener);
  }
  navSuccessListener = null;
  if (storageChangeListener) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.removeListener(storageChangeListener);
      }
    } catch (_) {
      // Context already invalidated
    }
    storageChangeListener = null;
  }
}

export const getResolved = () => currentResolved;
export const getSettings = () => currentSettings;
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
