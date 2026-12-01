/* global chrome */
import { resolveSiteState } from '../shared/exclusions.js';

export async function updateBadgeForTab(tabId, url, settings) {
  if (typeof tabId !== 'number') return;
  try {
    const resolved = resolveSiteState(url || '', settings);

    if (!resolved.supported) {
      await chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }

    if (resolved.excluded) {
      await chrome.action.setBadgeText({ tabId, text: 'EXCL' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6e7681' });
      return;
    }

    if (resolved.enabled) {
      const label = resolved.mode === 'tui' ? 'TUI' : 'DOM';
      const color = resolved.mode === 'tui' ? '#2aa198' : '#238636';
      await chrome.action.setBadgeText({ tabId, text: label });
      await chrome.action.setBadgeBackgroundColor({ tabId, color });
    } else {
      await chrome.action.setBadgeText({ tabId, text: '' });
    }
  } catch (_) {
    // Tab may have closed
  }
}
