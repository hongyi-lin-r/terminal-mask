import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDynamicScriptPatterns,
  isSafeNavigableUrl,
  isValidExclusionPattern,
  matchExclusionRule,
  mergeSettings,
  normalizeExclusionPattern,
  resolveSiteState
} from '../../src/shared/exclusions.js';

const CHROME_MATCH_PATTERN_RE = /^(\*|https?):\/\/(\*|\*\.[^/*:?]+|[^/*:?]+)\/[^?]*$/;

test('default settings start off by default with clean defaults', () => {
  const settings = mergeSettings(null);
  assert.equal(settings.globalEnabled, false);
  assert.deepEqual(settings.excludedSites, []);
  assert.deepEqual(settings.siteRules, {});
  assert.equal(settings.defaultMode, 'dom');
  assert.equal(settings.theme, 'stealth');
  assert.equal(settings.imageMode, 'tags');
  assert.equal(settings.disguiseTab, false);
  assert.equal(settings.vimKeys, true);
  assert.equal(settings.showRefs, false);
});

test('exclusion pattern matching: domains, subdomains, wildcards, ports, and path globs', () => {
  assert.equal(matchExclusionRule('https://figma.com/files', 'figma.com'), true);
  assert.equal(matchExclusionRule('https://app.figma.com/design/1', 'figma.com'), true);
  assert.equal(matchExclusionRule('https://notfigma.com/', 'figma.com'), false);
  assert.equal(matchExclusionRule('https://figma.com.evil.test/', 'figma.com'), false);

  assert.equal(matchExclusionRule('https://docs.google.com/document/d/1', '*.google.com'), true);
  assert.equal(matchExclusionRule('https://a.b.google.com/', '*.google.com'), true);
  assert.equal(matchExclusionRule('https://google.com/', '*.google.com'), false);

  assert.equal(matchExclusionRule('http://localhost:3000/app', 'localhost'), true);
  assert.equal(matchExclusionRule('http://localhost:3000/app', 'localhost:3000'), true);
  assert.equal(matchExclusionRule('http://localhost:8080/app', 'localhost:3000'), false);
  assert.equal(matchExclusionRule('http://127.0.0.1:5173/', '127.0.0.1:*'), true);

  assert.equal(matchExclusionRule('https://www.youtube.com/watch?v=abc123', 'youtube.com/watch*'), true);
  assert.equal(matchExclusionRule('https://www.youtube.com/results?search_query=vim', 'youtube.com/watch*'), false);
  assert.equal(matchExclusionRule('https://github.com/org/repo/pulls', 'github.com/org/repo'), true);
  assert.equal(matchExclusionRule('https://github.com/org/other', 'github.com/org/repo'), false);

  assert.equal(normalizeExclusionPattern('https://Docs.Google.com/'), 'docs.google.com');
});

test('state resolution precedence: excludedSites > siteRules > globalEnabled', () => {
  const offState = resolveSiteState('https://news.ycombinator.com/', {});
  assert.equal(offState.supported, true);
  assert.equal(offState.enabled, false);
  assert.equal(offState.excluded, false);

  const perSiteOn = resolveSiteState('https://news.ycombinator.com/', {
    globalEnabled: false,
    siteRules: { 'news.ycombinator.com': { enabled: true, mode: 'tui' } }
  });
  assert.equal(perSiteOn.enabled, true);
  assert.equal(perSiteOn.mode, 'tui');

  const excludedState = resolveSiteState('https://docs.google.com/document/d/1', {
    globalEnabled: true,
    excludedSites: ['*.google.com'],
    siteRules: { 'docs.google.com': { enabled: true, mode: 'dom' } }
  });
  assert.equal(excludedState.excluded, true);
  assert.equal(excludedState.enabled, false);
  assert.equal(excludedState.matchedExclusion, '*.google.com');

  const internalState = resolveSiteState('chrome://extensions/', { globalEnabled: true });
  assert.equal(internalState.supported, false);
  assert.equal(internalState.enabled, false);
});

test('buildDynamicScriptPatterns generates zero scripts when idle and safe Chrome match/exclude patterns', () => {
  const idle = buildDynamicScriptPatterns({});
  assert.equal(idle.shouldRegister, false);
  assert.deepEqual(idle.matches, []);

  const perSite = buildDynamicScriptPatterns({
    globalEnabled: false,
    siteRules: { 'news.ycombinator.com': { enabled: true }, 'example.com': { enabled: false } },
    excludedSites: ['figma.com']
  });
  assert.equal(perSite.shouldRegister, true);
  assert.deepEqual(perSite.matches, ['*://news.ycombinator.com/*']);
  assert.deepEqual(perSite.excludeMatches, ['*://figma.com/*', '*://*.figma.com/*']);

  const globalOn = buildDynamicScriptPatterns({
    globalEnabled: true,
    siteRules: { 'example.org': { enabled: false } },
    excludedSites: ['figma.com', '*.google.com', 'youtube.com/watch*', 'localhost:3000', '127.0.0.1']
  });
  assert.equal(globalOn.shouldRegister, true);
  assert.deepEqual(globalOn.matches, ['http://*/*', 'https://*/*']);
  assert.ok(globalOn.excludeMatches.includes('*://figma.com/*'));
  assert.ok(globalOn.excludeMatches.includes('*://*.figma.com/*'));
  // M1: '*.google.com' is subdomains-only at runtime; do NOT emit '*://*.google.com/*' which would also exclude bare google.com
  assert.ok(!globalOn.excludeMatches.includes('*://*.google.com/*'));
  assert.ok(globalOn.excludeMatches.includes('*://youtube.com/watch*'));
  assert.ok(globalOn.excludeMatches.includes('*://127.0.0.1/*'));
  assert.ok(!globalOn.excludeMatches.includes('*://*.127.0.0.1/*'));
  assert.ok(!globalOn.excludeMatches.some((p) => p.includes(':3000')));
  assert.ok(globalOn.excludeMatches.includes('*://example.org/*'));

  for (const pat of [...globalOn.matches, ...globalOn.excludeMatches]) {
    assert.match(pat, CHROME_MATCH_PATTERN_RE);
  }
});

test('malformed exclusion patterns are rejected and never emit invalid Chrome match patterns (H2)', () => {
  const bad = ['example.com:abc', 'example.com:99999', 'foo bar.com', 'http://', ':3000', 'a..b.com', 'user@example.com', ''];
  for (const b of bad) {
    assert.equal(isValidExclusionPattern(b), false, `expected invalid: ${b}`);
    assert.equal(normalizeExclusionPattern(b), '', `expected empty normalize: ${b}`);
  }

  const plan = buildDynamicScriptPatterns({
    globalEnabled: true,
    excludedSites: [...bad, 'figma.com', 'example.com:8080'],
    siteRules: { 'bad:host': { enabled: false }, 'good.example': { enabled: false } }
  });
  for (const pat of [...plan.matches, ...plan.excludeMatches]) {
    assert.match(pat, CHROME_MATCH_PATTERN_RE);
  }
  assert.ok(plan.excludeMatches.includes('*://figma.com/*'));
  assert.ok(plan.excludeMatches.includes('*://good.example/*'));
  assert.ok(!plan.excludeMatches.some((p) => p.includes(':abc') || p.includes('bad:host')));
});

test('IDN exclusion patterns normalize to punycode and match browser URLs (M2)', () => {
  assert.equal(normalizeExclusionPattern('例子.com'), 'xn--fsqu00a.com');
  assert.equal(normalizeExclusionPattern('*.例子.com'), '*.xn--fsqu00a.com');
  assert.equal(matchExclusionRule('https://例子.com/page', '例子.com'), true);
  assert.equal(matchExclusionRule('https://sub.例子.com/page', '*.例子.com'), true);
  assert.equal(matchExclusionRule('https://例子.com/page', '*.例子.com'), false);
  assert.equal(matchExclusionRule('https://münchen.de/news', 'münchen.de'), true);

  const plan = buildDynamicScriptPatterns({ globalEnabled: true, excludedSites: ['例子.com'] });
  assert.ok(plan.excludeMatches.includes('*://xn--fsqu00a.com/*'));
  for (const pat of [...plan.matches, ...plan.excludeMatches]) {
    assert.match(pat, CHROME_MATCH_PATTERN_RE);
  }
});

test('isSafeNavigableUrl blocks javascript: and data: while allowing http(s): and blob:', () => {
  assert.equal(isSafeNavigableUrl('https://example.com/a'), true);
  assert.equal(isSafeNavigableUrl('http://localhost:3000/test'), true);
  assert.equal(isSafeNavigableUrl('blob:https://example.com/123'), true);
  assert.equal(isSafeNavigableUrl('javascript:alert(1)'), false);
  assert.equal(isSafeNavigableUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeNavigableUrl('file:///etc/passwd'), false);
});
