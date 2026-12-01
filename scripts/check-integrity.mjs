import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distDir = path.join(rootDir, 'dist');

function walkFiles(dir, extFilter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, extFilter));
    else if (!extFilter || full.endsWith(extFilter)) out.push(full);
  }
  return out;
}

// 1. Enforce Trusted Types / safe DOM sinks across all src/ JS files
const FORBIDDEN_SINKS = [
  { name: '.innerHTML', re: /\.innerHTML\b/ },
  { name: '.outerHTML', re: /\.outerHTML\b/ },
  { name: 'insertAdjacentHTML', re: /\binsertAdjacentHTML\s*\(/ },
  { name: 'document.write', re: /\bdocument\.write(?:ln)?\s*\(/ },
  { name: 'srcdoc', re: /\bsrcdoc\b/ },
  { name: 'DOMParser', re: /\bDOMParser\b/ }
];

const srcJs = walkFiles(srcDir, '.js');
for (const file of srcJs) {
  const text = fs.readFileSync(file, 'utf8');
  for (const sink of FORBIDDEN_SINKS) {
    if (sink.re.test(text)) {
      throw new Error(`Trusted Types violation: ${sink.name} found in ${path.relative(rootDir, file)}`);
    }
  }
}

// 2. Verify dist/ manifest & version sync with package.json
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const manifestPath = path.join(distDir, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  throw new Error('dist/manifest.json missing — run "npm run build" first.');
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.version !== pkg.version) {
  throw new Error(`Version mismatch: package.json (${pkg.version}) != manifest.json (${manifest.version})`);
}

// 3. Verify all built assets exist, JS parses cleanly, and PNGs have valid headers
const expectedAssets = new Set([
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  'content.js',
  'styles/themes.css',
  'styles/dom-mask.css',
  'popup/popup.css',
  'popup/popup.js'
]);

const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

for (const rel of expectedAssets) {
  const full = path.join(distDir, ...rel.split('/'));
  if (!fs.existsSync(full)) {
    throw new Error(`Missing built asset in dist/: ${rel}`);
  }
  if (rel.endsWith('.js')) {
    execFileSync(process.execPath, ['--check', full]);
  }
  if (rel.endsWith('.png')) {
    const hdr = fs.readFileSync(full).subarray(0, 8);
    if (!hdr.equals(pngSig)) {
      throw new Error(`Invalid PNG header: ${rel}`);
    }
  }
}

// 4. Verify production background bundle does not leak E2E test hook
const allowE2e = process.argv.includes('--allow-e2e');
if (!allowE2e) {
  const bgDist = fs.readFileSync(path.join(distDir, manifest.background.service_worker), 'utf8');
  if (bgDist.includes('__tmBg')) {
    throw new Error('Production dist/background.js contains __tmBg E2E hook (run "npm run build" without --e2e).');
  }
}

console.log(`Integrity OK: ${srcJs.length} src JS files (0 unsafe HTML sinks), ${expectedAssets.size} dist assets verified.`);
