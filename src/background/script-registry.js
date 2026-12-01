/* global chrome */
import { DYNAMIC_SCRIPT_ID } from '../shared/constants.js';
import { buildDynamicScriptPatterns } from '../shared/exclusions.js';

export const CONTENT_CSS_FILES = ['styles/themes.css', 'styles/dom-mask.css'];
export const CONTENT_JS_FILES = ['content.js'];

let syncChain = Promise.resolve();

/**
 * Registers content scripts ONLY for enabled hostnames (or <all_urls> minus exclusions
 * when globalEnabled is true), so unmasked tabs incur 0ms startup latency and 0MB RAM.
 */
export function syncDynamicContentScripts(settings) {
  syncChain = syncChain
    .then(async () => {
      const plan = buildDynamicScriptPatterns(settings);
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [DYNAMIC_SCRIPT_ID] });
      const isRegistered = existing.length > 0;

      if (!plan.shouldRegister) {
        if (isRegistered) {
          await chrome.scripting.unregisterContentScripts({ ids: [DYNAMIC_SCRIPT_ID] });
        }
        return;
      }

      const scriptDef = {
        id: DYNAMIC_SCRIPT_ID,
        matches: plan.matches,
        excludeMatches: plan.excludeMatches,
        css: CONTENT_CSS_FILES,
        js: CONTENT_JS_FILES,
        runAt: 'document_start',
        persistAcrossSessions: true
      };

      const applyScript = async (def) => {
        if (isRegistered) {
          await chrome.scripting.updateContentScripts([def]);
        } else {
          await chrome.scripting.registerContentScripts([def]);
        }
      };

      try {
        await applyScript(scriptDef);
      } catch (err) {
        console.warn('[terminal-mask] dynamic script registration error:', err);
        if (scriptDef.excludeMatches.length > 0) {
          // Runtime resolveSiteState is authoritative; retry without excludeMatches so masking never breaks
          await applyScript({ ...scriptDef, excludeMatches: [] });
        } else {
          throw err;
        }
      }
    })
    .catch((err) => {
      console.warn('[terminal-mask] syncDynamicContentScripts failed:', err);
    });
  return syncChain;
}
