/* global chrome */
import { STORAGE_KEY } from '../shared/constants.js';
import {
  dedupePatterns,
  mergeSettings,
  normalizeExclusionPattern,
  resolveSiteState
} from '../shared/exclusions.js';
import { MSG } from '../shared/messages.js';

const statusBadge = document.getElementById('status-badge');
const siteHostEl = document.getElementById('site-host');
const excludedBanner = document.getElementById('excluded-banner');
const excludedRuleEl = document.getElementById('excluded-rule');
const btnUnexcludeCurrent = document.getElementById('btn-unexclude-current');
const siteActions = document.getElementById('site-actions');
const btnToggleSite = document.getElementById('btn-toggle-site');
const btnExcludeCurrent = document.getElementById('btn-exclude-current');
const unsupportedNote = document.getElementById('unsupported-note');

const modeButtons = Array.from(document.querySelectorAll('#mode-group [data-mode]'));
const themeButtons = Array.from(document.querySelectorAll('#theme-group [data-theme]'));
const imageButtons = Array.from(document.querySelectorAll('#image-group [data-img]'));

const chkGlobal = document.getElementById('chk-global');
const chkDisguise = document.getElementById('chk-disguise');
const chkVim = document.getElementById('chk-vim');

const exclCount = document.getElementById('excl-count');
const exclForm = document.getElementById('excl-form');
const exclInput = document.getElementById('excl-input');
const exclList = document.getElementById('excl-list');

let activeTabId = null;
let activeTabUrl = '';
let currentSettings = mergeSettings(null);
let currentResolved = resolveSiteState('', currentSettings);

async function loadState() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab && typeof tab.id === 'number' ? tab.id : null;
  activeTabUrl = (tab && tab.url) || '';
  const data = await chrome.storage.local.get(STORAGE_KEY);
  currentSettings = mergeSettings(data[STORAGE_KEY]);
  render();
}

async function saveSettings(updater) {
  const fresh = await chrome.storage.local.get(STORAGE_KEY);
  const base = mergeSettings(fresh[STORAGE_KEY]);
  const next = mergeSettings(typeof updater === 'function' ? updater(base) : updater);
  currentSettings = next;
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  render();
  if (typeof activeTabId === 'number' && activeTabUrl) {
    try {
      await chrome.runtime.sendMessage({
        type: MSG.APPLY_TAB,
        tabId: activeTabId
      });
    } catch (_) {
      // Ignore on restricted pages
    }
  }
}

function render() {
  currentResolved = resolveSiteState(activeTabUrl, currentSettings);
  document.documentElement.setAttribute('data-theme', currentSettings.theme);

  statusBadge.className = 'badge';
  if (!currentResolved.supported) {
    statusBadge.classList.add('off');
    statusBadge.textContent = 'N/A';
  } else if (currentResolved.excluded) {
    statusBadge.classList.add('excl');
    statusBadge.textContent = 'EXCL';
  } else if (currentResolved.enabled) {
    statusBadge.classList.add(currentResolved.mode === 'tui' ? 'tui' : 'dom');
    statusBadge.textContent = currentResolved.mode.toUpperCase();
  } else {
    statusBadge.classList.add('off');
    statusBadge.textContent = 'OFF';
  }

  if (!currentResolved.supported) {
    siteHostEl.textContent = activeTabUrl ? activeTabUrl.split('/')[0] + '//...' : '(no active tab)';
    excludedBanner.classList.add('hidden');
    siteActions.classList.add('hidden');
    unsupportedNote.classList.remove('hidden');
  } else {
    siteHostEl.textContent = currentResolved.hostname;
    unsupportedNote.classList.add('hidden');
    if (currentResolved.excluded) {
      excludedBanner.classList.remove('hidden');
      siteActions.classList.add('hidden');
      excludedRuleEl.textContent = currentResolved.matchedExclusion;
    } else {
      excludedBanner.classList.add('hidden');
      siteActions.classList.remove('hidden');
      btnToggleSite.classList.toggle('active', currentResolved.enabled);
      btnToggleSite.textContent = currentResolved.enabled
        ? '[ Active — Click to Disable ]'
        : '[ Enable on This Site ]';
    }
  }

  const displayMode = currentResolved.supported ? currentResolved.mode : currentSettings.defaultMode;
  modeButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === displayMode));
  themeButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.theme === currentSettings.theme));
  imageButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.img === currentSettings.imageMode));

  chkGlobal.checked = Boolean(currentSettings.globalEnabled);
  chkDisguise.checked = Boolean(currentSettings.disguiseTab);
  chkVim.checked = Boolean(currentSettings.vimKeys);

  const list = currentSettings.excludedSites;
  exclCount.textContent = String(list.length);
  exclList.textContent = '';

  if (list.length === 0) {
    const li = document.createElement('li');
    li.className = 'excl-empty';
    li.textContent = '(none — excluded sites are never masked)';
    exclList.appendChild(li);
  } else {
    list.forEach((pattern) => {
      const li = document.createElement('li');
      li.className = 'excl-item' + (pattern === currentResolved.matchedExclusion ? ' matched' : '');

      const span = document.createElement('span');
      span.className = 'excl-pattern';
      span.textContent = pattern;
      span.title = pattern;

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'excl-remove';
      rm.textContent = '[x]';
      rm.title = `Remove ${pattern}`;
      rm.addEventListener('click', () => {
        saveSettings((s) => ({
          ...s,
          excludedSites: s.excludedSites.filter((p) => p !== pattern)
        }));
      });

      li.appendChild(span);
      li.appendChild(rm);
      exclList.appendChild(li);
    });
  }
}

btnToggleSite.addEventListener('click', () => {
  if (!currentResolved.supported || currentResolved.excluded) return;
  const host = currentResolved.hostname;
  saveSettings((s) => ({
    ...s,
    siteRules: {
      ...s.siteRules,
      [host]: { ...(s.siteRules[host] || {}), enabled: !currentResolved.enabled }
    }
  }));
});

btnExcludeCurrent.addEventListener('click', () => {
  if (!currentResolved.supported || !currentResolved.hostname) return;
  saveSettings((s) => ({
    ...s,
    excludedSites: dedupePatterns([...s.excludedSites, currentResolved.hostname])
  }));
});

btnUnexcludeCurrent.addEventListener('click', () => {
  if (!currentResolved.matchedExclusion) return;
  const rule = currentResolved.matchedExclusion;
  saveSettings((s) => ({
    ...s,
    excludedSites: s.excludedSites.filter((p) => p !== rule)
  }));
});

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    if (currentResolved.supported && !currentResolved.excluded && currentResolved.hostname) {
      const host = currentResolved.hostname;
      saveSettings((s) => ({
        ...s,
        defaultMode: mode,
        siteRules: {
          ...s.siteRules,
          [host]: { ...(s.siteRules[host] || {}), enabled: true, mode }
        }
      }));
    } else {
      saveSettings((s) => ({ ...s, defaultMode: mode }));
    }
  });
});

themeButtons.forEach((btn) => {
  btn.addEventListener('click', () => saveSettings((s) => ({ ...s, theme: btn.dataset.theme })));
});

imageButtons.forEach((btn) => {
  btn.addEventListener('click', () => saveSettings((s) => ({ ...s, imageMode: btn.dataset.img })));
});

chkGlobal.addEventListener('change', () => saveSettings((s) => ({ ...s, globalEnabled: chkGlobal.checked })));
chkDisguise.addEventListener('change', () => saveSettings((s) => ({ ...s, disguiseTab: chkDisguise.checked })));
chkVim.addEventListener('change', () => saveSettings((s) => ({ ...s, vimKeys: chkVim.checked })));

exclInput.addEventListener('input', () => exclInput.setCustomValidity(''));

exclForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const raw = exclInput.value.trim();
  if (!raw) return;
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  const valid = [];
  const invalid = [];
  for (const token of tokens) {
    const normalized = normalizeExclusionPattern(token);
    if (normalized) valid.push(normalized);
    else invalid.push(token);
  }
  if (invalid.length > 0) {
    exclInput.setCustomValidity(`Invalid pattern: ${invalid.join(', ')}`);
    exclInput.reportValidity();
    return;
  }
  if (valid.length === 0) return;
  exclInput.setCustomValidity('');
  exclInput.value = '';
  saveSettings((s) => ({
    ...s,
    excludedSites: dedupePatterns([...s.excludedSites, ...valid])
  }));
});

loadState();
