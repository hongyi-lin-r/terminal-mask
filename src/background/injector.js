/* global chrome */
import { resolveSiteState } from '../shared/exclusions.js';
import { MSG } from '../shared/messages.js';
import { CONTENT_CSS_FILES, CONTENT_JS_FILES } from './script-registry.js';

const inflightInjections = new Map();

export function isInjectableUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

export async function showExcludedToastLightweight(tabId, pattern) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      args: [pattern],
      func: (matchedPattern) => {
        const existing = document.getElementById('terminal-mask-toast-root');
        if (existing) existing.remove();
        const host = document.createElement('div');
        host.id = 'terminal-mask-toast-root';
        const sh = host.attachShadow({ mode: 'closed' });
        const box = document.createElement('div');
        box.style.cssText =
          'position:fixed;bottom:16px;right:16px;z-index:2147483647;' +
          'background:#0d1117;color:#c9d1d9;border:1px solid #d29922;' +
          'padding:10px 14px;font-family:ui-monospace,Consolas,Menlo,monospace;font-size:12px;' +
          'box-shadow:0 8px 24px rgba(0,0,0,0.5);';
        box.textContent = `terminal-mask: excluded by "${matchedPattern}" (unexclude in extension popup)`;
        sh.appendChild(box);
        (document.body || document.documentElement).appendChild(host);
        setTimeout(() => host.remove(), 3200);
      }
    });
  } catch (_) {
    // Restricted page
  }
}

async function ensureTabInjectedImpl(tabId, url, settings) {
  const resolved = resolveSiteState(url, settings);

  let alreadyLoaded = false;
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: MSG.PING });
    if (pong && pong.ok) alreadyLoaded = true;
  } catch (_) {
    alreadyLoaded = false;
  }

  if (!resolved.enabled || resolved.excluded) {
    if (alreadyLoaded) {
      chrome.tabs.sendMessage(tabId, { type: MSG.RELOAD_STATE }).catch(() => {});
    }
    return { ok: true, injected: false };
  }

  if (!alreadyLoaded) {
    try {
      await chrome.scripting.insertCSS({ target: { tabId }, files: CONTENT_CSS_FILES });
      await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_JS_FILES });
    } catch (err) {
      return { ok: false, injected: false, error: String(err && err.message ? err.message : err) };
    }
  }

  try {
    await chrome.tabs.sendMessage(tabId, { type: MSG.RELOAD_STATE });
  } catch (_) {
    // Newly injected script reads storage on init
  }

  return { ok: true, injected: !alreadyLoaded };
}

export function ensureTabInjected(tabId, url, settings) {
  if (typeof tabId !== 'number' || !isInjectableUrl(url)) {
    return Promise.resolve({ ok: false, injected: false });
  }
  const existing = inflightInjections.get(tabId);
  if (existing) return existing;

  const task = ensureTabInjectedImpl(tabId, url, settings).finally(() => {
    if (inflightInjections.get(tabId) === task) {
      inflightInjections.delete(tabId);
    }
  });
  inflightInjections.set(tabId, task);
  return task;
}
