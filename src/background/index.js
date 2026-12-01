/* global chrome */
import { DEFAULT_SETTINGS, STORAGE_KEY } from '../shared/constants.js';
import { mergeSettings, resolveSiteState } from '../shared/exclusions.js';
import { MSG } from '../shared/messages.js';
import { updateBadgeForTab } from './badge.js';
import { ensureTabInjected, isInjectableUrl, showExcludedToastLightweight } from './injector.js';
import { syncDynamicContentScripts } from './script-registry.js';

let cachedSettings = null;

async function getSettings() {
  if (cachedSettings) return cachedSettings;
  const data = await chrome.storage.local.get(STORAGE_KEY);
  cachedSettings = mergeSettings(data[STORAGE_KEY]);
  return cachedSettings;
}

async function saveSettings(next) {
  const merged = mergeSettings(next);
  cachedSettings = merged;
  await chrome.storage.local.set({ [STORAGE_KEY]: merged });
  return merged;
}

async function refreshAllTabs(injectEnabled, settingsInput) {
  try {
    const settings = settingsInput || (await getSettings());
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id) continue;
      updateBadgeForTab(tab.id, tab.url, settings);
      if (injectEnabled && isInjectableUrl(tab.url)) {
        const resolved = resolveSiteState(tab.url, settings);
        if (resolved.enabled && !resolved.excluded) {
          ensureTabInjected(tab.id, tab.url, settings);
        }
      }
    }
  } catch (_) {
    // Ignore
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const settings = data[STORAGE_KEY]
    ? mergeSettings(data[STORAGE_KEY])
    : { ...DEFAULT_SETTINGS };
  cachedSettings = settings;
  if (!data[STORAGE_KEY]) {
    await chrome.storage.local.set({ [STORAGE_KEY]: settings });
  }
  await syncDynamicContentScripts(settings);
  await refreshAllTabs(true, settings);
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  await syncDynamicContentScripts(settings);
  await refreshAllTabs(false, settings);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const [tab, settings] = await Promise.all([chrome.tabs.get(tabId), getSettings()]);
    updateBadgeForTab(tabId, tab.url, settings);
    const resolved = resolveSiteState(tab.url || '', settings);
    if (resolved.enabled && !resolved.excluded) {
      ensureTabInjected(tabId, tab.url, settings);
    }
  } catch (_) {
    // Ignore
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const url = changeInfo.url || (tab && tab.url);
  if (changeInfo.url || changeInfo.status === 'loading' || changeInfo.status === 'complete') {
    const settings = await getSettings();
    updateBadgeForTab(tabId, url, settings);
  }
  if (changeInfo.url && isInjectableUrl(changeInfo.url)) {
    chrome.tabs.sendMessage(tabId, {
      type: MSG.URL_CHANGED,
      url: changeInfo.url
    }).catch(() => {});
  }
});

function didInjectionRulesChange(prev, next) {
  if (!prev) return true;
  if (prev.globalEnabled !== next.globalEnabled) return true;
  if (prev.excludedSites.length !== next.excludedSites.length) return true;
  for (let i = 0; i < prev.excludedSites.length; i += 1) {
    if (prev.excludedSites[i] !== next.excludedSites[i]) return true;
  }
  const prevKeys = Object.keys(prev.siteRules);
  const nextKeys = Object.keys(next.siteRules);
  if (prevKeys.length !== nextKeys.length) return true;
  for (let i = 0; i < nextKeys.length; i += 1) {
    const k = nextKeys[i];
    const a = prev.siteRules[k];
    const b = next.siteRules[k];
    if (!a || !b || a.enabled !== b.enabled) return true;
  }
  return false;
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[STORAGE_KEY]) {
    const prev = changes[STORAGE_KEY].oldValue ? mergeSettings(changes[STORAGE_KEY].oldValue) : cachedSettings;
    const next = mergeSettings(changes[STORAGE_KEY].newValue);
    cachedSettings = next;
    const rulesChanged = didInjectionRulesChange(prev, next);
    if (rulesChanged) {
      syncDynamicContentScripts(next);
    }
    refreshAllTabs(rulesChanged, next);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url) return;

    const settings = await getSettings();
    const resolved = resolveSiteState(tab.url, settings);
    if (!resolved.supported) return;

    if (command === 'toggle-mask') {
      if (resolved.excluded) {
        await showExcludedToastLightweight(tab.id, resolved.matchedExclusion);
        return;
      }

      const nextRules = {
        ...settings.siteRules,
        [resolved.hostname]: {
          ...(settings.siteRules[resolved.hostname] || {}),
          enabled: !resolved.enabled
        }
      };
      const updated = await saveSettings({ ...settings, siteRules: nextRules });
      await syncDynamicContentScripts(updated);
      await ensureTabInjected(tab.id, tab.url, updated);
      await updateBadgeForTab(tab.id, tab.url, updated);
    } else if (command === 'switch-mode') {
      if (resolved.excluded) return;
      const nextMode = resolved.mode === 'tui' ? 'dom' : 'tui';
      const nextRules = {
        ...settings.siteRules,
        [resolved.hostname]: {
          ...(settings.siteRules[resolved.hostname] || {}),
          enabled: true,
          mode: nextMode
        }
      };
      const updated = await saveSettings({ ...settings, siteRules: nextRules });
      await syncDynamicContentScripts(updated);
      await ensureTabInjected(tab.id, tab.url, updated);
      await updateBadgeForTab(tab.id, tab.url, updated);
    }
  } catch (_) {
    // Ignore errors on restricted pages
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === MSG.SYNC_BADGE && sender.tab && sender.tab.id) {
    getSettings().then((settings) => updateBadgeForTab(sender.tab.id, message.url || sender.tab.url, settings));
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === MSG.APPLY_TAB && !sender.tab && typeof message.tabId === 'number') {
    (async () => {
      let res = { ok: false, injected: false };
      try {
        const [tab, settings] = await Promise.all([chrome.tabs.get(message.tabId), getSettings()]);
        const tabUrl = (tab && tab.url) || '';
        await syncDynamicContentScripts(settings);
        res = await ensureTabInjected(message.tabId, tabUrl, settings);
        await updateBadgeForTab(message.tabId, tabUrl, settings);
      } catch (err) {
        res = { ok: false, injected: false, error: String(err && err.message ? err.message : err) };
      } finally {
        sendResponse(res);
      }
    })();
    return true;
  }

  return false;
});

/* global __TM_E2E__ */
if (__TM_E2E__) {
  // Expose helpers on globalThis ONLY in explicit --e2e builds
  globalThis.__tmBg = { getSettings, saveSettings, syncDynamicContentScripts, ensureTabInjected, updateBadgeForTab };
}
