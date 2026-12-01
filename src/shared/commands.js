import { VALID_IMAGE_MODES, VALID_MODES, VALID_THEMES } from './constants.js';
import { normalizeExclusionPattern } from './exclusions.js';

export function normalizeNavUrl(input) {
  const trimmed = String(input || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[:/].*)?$/i.test(trimmed) || /^localhost(?::\d+)?(?:\/.*)?$/i.test(trimmed)) {
    return 'https://' + trimmed;
  }
  return 'https://www.google.com/search?q=' + encodeURIComponent(trimmed);
}

export function parseCommand(rawInput) {
  if (typeof rawInput !== 'string') return { type: 'noop' };
  const trimmed = rawInput.trim();
  if (!trimmed) return { type: 'noop' };

  if (trimmed.startsWith('/')) {
    return { type: 'search', query: trimmed.slice(1) };
  }

  const body = trimmed.startsWith(':') ? trimmed.slice(1).trim() : trimmed;
  if (!body) return { type: 'noop' };

  if (/^\d+$/.test(body)) {
    return { type: 'open-ref', ref: Number(body) };
  }

  const parts = body.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const arg = parts.slice(1).join(' ').trim();
  const argLower = arg.toLowerCase();

  switch (cmd) {
    case 'mode':
    case 'm':
      return VALID_MODES.includes(argLower)
        ? { type: 'mode', value: argLower }
        : { type: 'error', message: 'Usage: :mode dom|tui' };

    case 'dom':
      return { type: 'mode', value: 'dom' };

    case 'tui':
      return { type: 'mode', value: 'tui' };

    case 'off':
    case 'q':
    case 'quit':
    case 'disable':
      return { type: 'off' };

    case 'theme':
    case 't':
      return VALID_THEMES.includes(argLower)
        ? { type: 'theme', value: argLower }
        : { type: 'error', message: 'Themes: stealth | crt | amber | solarized' };

    case 'img':
    case 'image':
    case 'images':
    case 'media':
      return VALID_IMAGE_MODES.includes(argLower)
        ? { type: 'imageMode', value: argLower }
        : { type: 'error', message: 'Usage: :img tags|ascii|hide|show' };

    case 'exclude':
    case 'excl':
      return { type: 'exclude', pattern: arg ? normalizeExclusionPattern(arg) : '' };

    case 'unexclude':
    case 'allow':
      return arg
        ? { type: 'unexclude', pattern: normalizeExclusionPattern(arg) }
        : { type: 'error', message: 'Usage: :unexclude <pattern>' };

    case 'exclusions':
    case 'excluded':
      return { type: 'exclusions' };

    case 'open':
    case 'o':
    case 'go':
    case 'goto':
      if (!arg) return { type: 'error', message: 'Usage: :open <link#|url>' };
      if (/^\d+$/.test(arg)) return { type: 'open-ref', ref: Number(arg) };
      return { type: 'navigate', url: normalizeNavUrl(arg) };

    case 'back':
    case 'b':
      return { type: 'history', direction: 'back' };

    case 'forward':
    case 'fwd':
    case 'f':
      return { type: 'history', direction: 'forward' };

    case 'top':
    case 'gg':
      return { type: 'scroll', target: 'top' };

    case 'bottom':
    case 'bot':
    case 'end':
      return { type: 'scroll', target: 'bottom' };

    case 'reload':
    case 'refresh':
    case 'r':
      return { type: 'reload' };

    case 'disguise':
    case 'stealth-tab':
    case 'tab':
      if (!argLower) return { type: 'disguise', value: 'toggle' };
      if (argLower === 'on' || argLower === 'true') return { type: 'disguise', value: true };
      if (argLower === 'off' || argLower === 'false') return { type: 'disguise', value: false };
      return { type: 'error', message: 'Usage: :disguise [on|off]' };

    case 'vim':
      if (!argLower) return { type: 'vim', value: 'toggle' };
      if (argLower === 'on' || argLower === 'true') return { type: 'vim', value: true };
      if (argLower === 'off' || argLower === 'false') return { type: 'vim', value: false };
      return { type: 'error', message: 'Usage: :vim [on|off]' };

    case 'refs':
    case 'links':
      if (!argLower) return { type: 'refs', value: 'toggle' };
      if (argLower === 'on' || argLower === 'true') return { type: 'refs', value: true };
      if (argLower === 'off' || argLower === 'false') return { type: 'refs', value: false };
      return { type: 'error', message: 'Usage: :refs [on|off]' };

    case 'help':
    case 'h':
    case '?':
      return { type: 'help' };

    default:
      return { type: 'error', message: `Unknown command ':${cmd}'. Try :help` };
  }
}
