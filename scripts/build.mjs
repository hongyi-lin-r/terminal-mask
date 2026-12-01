import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distDir = path.join(rootDir, 'dist');
const isWatch = process.argv.includes('--watch');
const isE2e = process.argv.includes('--e2e');

function copyStaticAssets() {
  fs.mkdirSync(distDir, { recursive: true });
  fs.copyFileSync(path.join(srcDir, 'manifest.json'), path.join(distDir, 'manifest.json'));
  fs.cpSync(path.join(srcDir, 'icons'), path.join(distDir, 'icons'), { recursive: true });
  fs.cpSync(path.join(srcDir, 'styles'), path.join(distDir, 'styles'), { recursive: true });

  const distPopup = path.join(distDir, 'popup');
  fs.mkdirSync(distPopup, { recursive: true });
  fs.copyFileSync(path.join(srcDir, 'popup', 'popup.html'), path.join(distPopup, 'popup.html'));
  fs.copyFileSync(path.join(srcDir, 'popup', 'popup.css'), path.join(distPopup, 'popup.css'));
}

const buildOptions = {
  entryPoints: [
    { in: path.join(srcDir, 'background', 'index.js'), out: 'background' },
    { in: path.join(srcDir, 'content', 'index.js'), out: 'content' },
    { in: path.join(srcDir, 'popup', 'popup.js'), out: path.join('popup', 'popup') }
  ],
  outdir: distDir,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome114'],
  loader: { '.css': 'text' },
  define: {
    __TM_E2E__: isE2e ? 'true' : 'false'
  },
  minifySyntax: true,
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'info'
};

if (!isWatch) {
  fs.rmSync(distDir, { recursive: true, force: true });
  copyStaticAssets();
  await esbuild.build(buildOptions);
  console.log('Built terminal-mask into', distDir);
} else {
  fs.rmSync(distDir, { recursive: true, force: true });
  copyStaticAssets();
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();

  // Cross-OS static asset watcher (watch directories so atomic editor saves don't break watches)
  const watchTargets = [
    { dir: srcDir, label: 'src/manifest.json', filter: (f) => f === 'manifest.json' },
    { dir: path.join(srcDir, 'styles'), label: 'src/styles' },
    { dir: path.join(srcDir, 'popup'), label: 'src/popup' },
    { dir: path.join(srcDir, 'icons'), label: 'src/icons' }
  ];
  for (const { dir, label, filter } of watchTargets) {
    fs.watch(dir, (_eventType, filename) => {
      if (filter && filename && !filter(filename)) return;
      try {
        copyStaticAssets();
        console.log(`[watch] synced static assets (${label})`);
      } catch (err) {
        console.error('[watch] static copy error:', err.message);
      }
    });
  }
  console.log('Watching src/ -> dist/ (press Ctrl+C to stop)');
}
