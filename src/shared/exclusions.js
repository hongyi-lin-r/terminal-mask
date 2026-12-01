import {
  DEFAULT_SETTINGS,
  VALID_IMAGE_MODES,
  VALID_MODES,
  VALID_THEMES
} from './constants.js';

const CHROME_MATCH_PATTERN_RE = /^(\*|https?):\/\/(\*|\*\.[^/*:?]+|[^/*:?]+)\/[^?]*$/;
const SAFE_HOST_CHARS_RE = /^[a-z0-9.*?-]+$/i;
const SAFE_CHROME_HOST_RE = /^[a-z0-9.-]+$/i;

function toPunycodeHost(host) {
  if (!host) return '';
  if (host.includes('*') || host.includes('?')) {
    // Preserve leading '*.' wildcard while punycode-encoding the domain suffix when possible
    if (host.startsWith('*.') && !host.slice(2).includes('*') && !host.slice(2).includes('?')) {
      const encodedSuffix = toPunycodeHost(host.slice(2));
      return encodedSuffix ? '*.' + encodedSuffix : '';
    }
    return host.toLowerCase();
  }
  if (/[^\x00-\x7f]/.test(host)) {
    try {
      return new URL('http://' + host).hostname.toLowerCase();
    } catch (_) {
      return '';
    }
  }
  return host.toLowerCase();
}

export function isValidExclusionPattern(raw) {
  return normalizeExclusionPattern(raw) !== '';
}

export function normalizeExclusionPattern(raw) {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  if (!value || /[\s\u0000-\u001f@#]/.test(value)) return '';
  value = value.replace(/^https?:\/\//i, '');
  if (!value) return '';
  if (value.endsWith('/') && value.indexOf('/') === value.length - 1) {
    value = value.slice(0, -1);
  }
  const slashIdx = value.indexOf('/');
  const rawHostPort = slashIdx === -1 ? value : value.slice(0, slashIdx);
  const pathPart = slashIdx === -1 ? '' : value.slice(slashIdx);
  if (!rawHostPort) return '';

  // Reject unbracketed multi-colon tokens or non-numeric ports
  const colonIdx = rawHostPort.lastIndexOf(':');
  let rawHost = rawHostPort;
  let portPart = '';
  if (colonIdx !== -1) {
    const maybePort = rawHostPort.slice(colonIdx + 1);
    if (maybePort === '*') {
      rawHost = rawHostPort.slice(0, colonIdx);
      portPart = ':*';
    } else if (/^\d{1,5}$/.test(maybePort) && Number(maybePort) >= 1 && Number(maybePort) <= 65535) {
      rawHost = rawHostPort.slice(0, colonIdx);
      portPart = ':' + maybePort;
    } else {
      return '';
    }
  }

  if (!rawHost || rawHost.includes(':') || rawHost.startsWith('.') || rawHost.endsWith('.') || rawHost.includes('..')) {
    return '';
  }

  const host = toPunycodeHost(rawHost);
  if (!host || !SAFE_HOST_CHARS_RE.test(host)) return '';

  return host + portPart + pathPart;
}

export function dedupePatterns(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const normalized = normalizeExclusionPattern(item);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

export function mergeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...src,
    globalEnabled: Boolean(src.globalEnabled),
    excludedSites: Array.isArray(src.excludedSites) ? dedupePatterns(src.excludedSites) : [],
    siteRules: src.siteRules && typeof src.siteRules === 'object' ? { ...src.siteRules } : {},
    defaultMode: VALID_MODES.includes(src.defaultMode) ? src.defaultMode : DEFAULT_SETTINGS.defaultMode,
    theme: VALID_THEMES.includes(src.theme) ? src.theme : DEFAULT_SETTINGS.theme,
    imageMode: VALID_IMAGE_MODES.includes(src.imageMode) ? src.imageMode : DEFAULT_SETTINGS.imageMode,
    disguiseTab: Boolean(src.disguiseTab),
    vimKeys: typeof src.vimKeys === 'boolean' ? src.vimKeys : DEFAULT_SETTINGS.vimKeys,
    showLineNumbers: typeof src.showLineNumbers === 'boolean' ? src.showLineNumbers : DEFAULT_SETTINGS.showLineNumbers,
    showRefs: typeof src.showRefs === 'boolean' ? src.showRefs : DEFAULT_SETTINGS.showRefs,
    crtScanlines: typeof src.crtScanlines === 'boolean' ? src.crtScanlines : DEFAULT_SETTINGS.crtScanlines
  };
}

function globToRegExp(glob, flags = '') {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regexStr = '^' + escaped.replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
  return new RegExp(regexStr, flags);
}

function parseUrlSafe(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr) return null;
  try {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch (_) {
    return null;
  }
}

export function isSafeNavigableUrl(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr) return false;
  try {
    const url = new URL(urlStr, typeof window !== 'undefined' && window.location ? window.location.href : undefined);
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'blob:';
  } catch (_) {
    return false;
  }
}

function splitHostAndPort(hostPort) {
  const idx = hostPort.lastIndexOf(':');
  if (idx === -1) return { host: hostPort, port: null };
  const maybePort = hostPort.slice(idx + 1);
  if (maybePort === '*' || /^\d+$/.test(maybePort)) {
    return { host: hostPort.slice(0, idx), port: maybePort };
  }
  return { host: hostPort, port: null };
}

function matchHostPattern(actualHost, hostPattern) {
  const host = actualHost.toLowerCase();
  const pattern = hostPattern.toLowerCase();
  if (!pattern) return false;
  if (pattern.includes('*') || pattern.includes('?')) {
    return globToRegExp(pattern, 'i').test(host);
  }
  return host === pattern || host.endsWith('.' + pattern);
}

function matchPortPattern(actualPort, portPattern) {
  if (portPattern === null || portPattern === '*') return true;
  return actualPort === portPattern;
}

function matchPathPattern(pathnameWithSearch, pathnameOnly, pathPattern) {
  if (!pathPattern) return true;
  if (pathPattern.includes('*') || pathPattern.includes('?')) {
    const re = globToRegExp(pathPattern);
    return re.test(pathnameWithSearch) || re.test(pathnameOnly);
  }
  const normalized = pathPattern.endsWith('/') && pathPattern.length > 1
    ? pathPattern.slice(0, -1)
    : pathPattern;
  return (
    pathnameOnly === normalized ||
    pathnameOnly.startsWith(normalized + '/') ||
    pathnameWithSearch === normalized
  );
}

export function matchExclusionRule(urlStr, rawPattern) {
  const url = parseUrlSafe(urlStr);
  if (!url) return false;
  const pattern = normalizeExclusionPattern(rawPattern);
  if (!pattern) return false;

  const slashIdx = pattern.indexOf('/');
  const hostPortPart = slashIdx === -1 ? pattern : pattern.slice(0, slashIdx);
  const pathPart = slashIdx === -1 ? '' : pattern.slice(slashIdx);

  const { host: hostPattern, port: portPattern } = splitHostAndPort(hostPortPart);
  if (!matchHostPattern(url.hostname, hostPattern)) return false;

  const effectivePort = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (portPattern !== null && portPattern !== '*') {
    if (url.port) {
      if (url.port !== portPattern) return false;
    } else if (effectivePort !== portPattern) {
      return false;
    }
  } else if (!matchPortPattern(url.port, portPattern)) {
    return false;
  }

  if (!pathPart) return true;
  return matchPathPattern(url.pathname + url.search, url.pathname, pathPart);
}

export function findMatchingExclusion(urlStr, excludedSites) {
  if (!Array.isArray(excludedSites) || excludedSites.length === 0) return null;
  for (const pattern of excludedSites) {
    if (matchExclusionRule(urlStr, pattern)) return pattern;
  }
  return null;
}

function isIpOrLocalhost(host) {
  return host === 'localhost' || /^\d+(?:\.\d+){3}$/.test(host);
}

function isValidChromeHost(host) {
  if (!host || host.includes(':') || host.includes('*') || host.includes('?')) return false;
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return false;
  return SAFE_CHROME_HOST_RE.test(host);
}

function toChromeMatchPatterns(rawPattern) {
  const pattern = normalizeExclusionPattern(rawPattern);
  if (!pattern) return [];

  const slashIdx = pattern.indexOf('/');
  const hostPortPart = slashIdx === -1 ? pattern : pattern.slice(0, slashIdx);
  const pathPart = slashIdx === -1 ? '' : pattern.slice(slashIdx);

  const { host, port } = splitHostAndPort(hostPortPart);
  // Chrome excludeMatches cannot express ports, '?' globs, or subdomain-only '*.host'
  // (Chrome's '*://*.host/*' also matches bare 'host', diverging from runtime '*.host' semantics).
  // Skipping non-exact patterns here lets runtime resolveSiteState remain authoritative.
  if (!host || port !== null || host.includes('?') || host.includes('*')) return [];
  if (!isValidChromeHost(host)) return [];
  if (pathPart && pathPart.includes('?')) return [];

  let paths;
  if (!pathPart) {
    paths = ['/*'];
  } else if (pathPart.includes('*')) {
    paths = [pathPart];
  } else {
    const cleanPath = pathPart.endsWith('/') && pathPart.length > 1 ? pathPart.slice(0, -1) : pathPart;
    paths = [cleanPath, cleanPath + '/*'];
  }

  const hosts = isIpOrLocalhost(host) ? [host] : [host, '*.' + host];

  const out = [];
  for (const h of hosts) {
    for (const p of paths) {
      const candidate = `*://${h}${p}`;
      if (CHROME_MATCH_PATTERN_RE.test(candidate)) {
        out.push(candidate);
      }
    }
  }
  return out;
}

/**
 * Generates Chrome scripting.registerContentScripts match/exclude arrays
 * so unmasked and excluded tabs incur zero JS/CSS injection overhead.
 */
export function buildDynamicScriptPatterns(rawSettings) {
  const settings = mergeSettings(rawSettings);
  const excludeSet = new Set();

  for (const pat of settings.excludedSites) {
    for (const mp of toChromeMatchPatterns(pat)) {
      excludeSet.add(mp);
    }
  }

  if (settings.globalEnabled) {
    for (const [rawHost, rule] of Object.entries(settings.siteRules)) {
      const host = toPunycodeHost(String(rawHost || '').trim());
      if (rule && rule.enabled === false && isValidChromeHost(host)) {
        const candidate = `*://${host}/*`;
        if (CHROME_MATCH_PATTERN_RE.test(candidate)) excludeSet.add(candidate);
      }
    }
    return {
      shouldRegister: true,
      matches: ['http://*/*', 'https://*/*'],
      excludeMatches: Array.from(excludeSet)
    };
  }

  const matchSet = new Set();
  for (const [rawHost, rule] of Object.entries(settings.siteRules)) {
    const host = toPunycodeHost(String(rawHost || '').trim());
    if (rule && rule.enabled === true && isValidChromeHost(host)) {
      const candidate = `*://${host}/*`;
      if (CHROME_MATCH_PATTERN_RE.test(candidate)) matchSet.add(candidate);
    }
  }

  const matches = Array.from(matchSet);
  return {
    shouldRegister: matches.length > 0,
    matches,
    excludeMatches: Array.from(excludeSet)
  };
}

export function resolveSiteState(urlStr, rawSettings) {
  const settings = mergeSettings(rawSettings);
  const url = parseUrlSafe(urlStr);
  const basePrefs = {
    theme: settings.theme,
    imageMode: settings.imageMode,
    disguiseTab: settings.disguiseTab,
    vimKeys: settings.vimKeys,
    showLineNumbers: settings.showLineNumbers,
    showRefs: settings.showRefs,
    crtScanlines: settings.crtScanlines
  };

  if (!url) {
    return {
      supported: false,
      hostname: '',
      enabled: false,
      excluded: false,
      matchedExclusion: null,
      mode: settings.defaultMode,
      ...basePrefs
    };
  }

  const hostname = url.hostname.toLowerCase();
  const matchedExclusion = findMatchingExclusion(url.href, settings.excludedSites);
  const siteRule = settings.siteRules[hostname] || null;
  const mode = siteRule && VALID_MODES.includes(siteRule.mode)
    ? siteRule.mode
    : settings.defaultMode;

  if (matchedExclusion) {
    return {
      supported: true,
      hostname,
      enabled: false,
      excluded: true,
      matchedExclusion,
      mode,
      ...basePrefs
    };
  }

  const enabled = siteRule && typeof siteRule.enabled === 'boolean'
    ? siteRule.enabled
    : settings.globalEnabled;

  return {
    supported: true,
    hostname,
    enabled,
    excluded: false,
    matchedExclusion: null,
    mode,
    ...basePrefs
  };
}
