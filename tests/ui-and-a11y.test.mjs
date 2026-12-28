// tests/ui-and-a11y.test.mjs
// Verifies Obsidian Aurora design tokens (Dark/Light/System), offline assets, icon sizes,
// 5-item consumer dashboard navigation, Simple/Advanced mode, onboarding page, and a11y.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

function pngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('Obsidian Aurora design tokens, Light/System themes, reduced-motion, and [hidden] override are present', () => {
  const css = fs.readFileSync(path.join(DIST, 'styles', 'obsidian-aurora.css'), 'utf8').toLowerCase();
  for (const hex of ['#080d18', '#111a2b', '#172238', '#42e8d0', '#8b7cff', '#f5f8ff', '#9aa9c2', '#3de0a7', '#ffcc66', '#ff6b7a']) {
    assert.ok(css.includes(hex), `Missing Obsidian Aurora token ${hex}`);
  }
  assert.ok(css.includes('data-theme="light"'), 'Missing light theme tokens');
  assert.ok(css.includes('data-theme="system"'), 'Missing system theme tokens');
  assert.ok(css.includes('prefers-reduced-motion'), 'Missing prefers-reduced-motion support');
  assert.match(css, /\[hidden\]\s*\{[^}]*display:\s*none\s*!important/, 'Missing [hidden] display override');
});

test('original UDAAN Shield icons exist at exact required sizes and SVG logo is bundled', () => {
  for (const sz of [16, 32, 48, 128]) {
    const dim = pngDimensions(path.join(DIST, 'icons', `icon${sz}.png`));
    assert.deepEqual(dim, { width: sz, height: sz });
  }
  const svg = fs.readFileSync(path.join(DIST, 'assets', 'udaan-logo.svg'), 'utf8');
  assert.ok(svg.includes('<svg') && svg.includes('#42E8D0') && svg.includes('#8B7CFF'));
});

test('UI HTML/CSS load zero external fonts, CDNs, images, or inline scripts', () => {
  const uiFiles = [
    'popup/popup.html', 'popup/popup.css',
    'options/options.html', 'options/options.css',
    'pages/warning.html', 'pages/warning.css',
    'pages/onboarding.html', 'pages/onboarding.css',
    'pages/link-check.html', 'pages/link-check.css',
    'styles/obsidian-aurora.css',
  ];
  for (const rel of uiFiles) {
    const content = fs.readFileSync(path.join(DIST, rel), 'utf8');
    // Forbid external resource loads (fonts/scripts/CSS/images), while allowing explicit outbound <a href> links to official UDAAN pages
    assert.equal(/(?:src\s*=|@import|url\s*\(|<link[^>]+href\s*=)[^>]*https?:\/\//i.test(content), false, `External resource load found in ${rel}`);
    if (rel.endsWith('.html')) {
      assert.equal(/<script[^>]*>[^<]+<\/script>/i.test(content), false, `Inline script found in ${rel}`);
      const links = [...content.matchAll(/<a[^>]+href="(https?:\/\/[^"]+)"/gi)].map((m) => m[1]);
      for (const href of links) {
        assert.ok(
          href === 'https://udaan.live' || href === 'https://www.instagram.com/anand.qk/',
          `Unexpected external anchor link in ${rel}: ${href}`
        );
      }
    }
  }
});

test('v1.3 dashboard uses simplified 5-item sidebar, defaults to Simple Mode, and has searchable settings', () => {
  const html = fs.readFileSync(path.join(DIST, 'options', 'options.html'), 'utf8');
  assert.ok(html.includes('data-ui-mode="simple"'), 'Dashboard must default to Simple Mode');
  for (const label of ['Home', 'Protection', 'YouTube Studio', 'Privacy &amp; Safety', 'Settings']) {
    assert.ok(html.includes(`<span>${label}</span>`), `Missing sidebar nav item: ${label}`);
  }
  const navMatches = html.match(/class="nav-item\b/g) || [];
  assert.equal(navMatches.length, 5, 'Sidebar must have exactly 5 primary navigation items');
  assert.ok(html.includes('id="settings-search"'), 'Missing searchable settings input');
  assert.ok(html.includes('id="opt-theme"'), 'Missing theme selector');
});

test('popup stays in 320–350px compact target width and exposes accessible consumer controls', () => {
  const css = fs.readFileSync(path.join(DIST, 'popup', 'popup.css'), 'utf8');
  const m = css.match(/width:\s*(\d+)px/);
  assert.ok(m, 'Popup width not found');
  const w = Number(m[1]);
  assert.ok(w >= 320 && w <= 350, `Popup width ${w}px outside 320–350px target range`);

  const html = fs.readFileSync(path.join(DIST, 'popup', 'popup.html'), 'utf8');
  assert.ok(html.includes('aria-label="Toggle global protection"'));
  assert.ok(html.includes('aria-label="Protect current website"'));
  assert.ok(html.includes('aria-label="Block cookie banners"'));
  assert.ok(html.includes('aria-label="Toggle Adaptive Shield"'));
  assert.ok(html.includes('aria-label="Toggle Undetectable Mode"'));
  assert.ok(html.includes('Undetectable Mode'));
  assert.ok(html.includes('Reduces ad-block detection'));
  const adaptiveIdx = html.indexOf('input-adaptive-toggle');
  const umIdx = html.indexOf('input-undetectable-toggle');
  assert.ok(adaptiveIdx > 0 && umIdx > adaptiveIdx, 'Undetectable Mode toggle must appear immediately below Adaptive Shield');
  assert.ok(html.includes('id="btn-pick-element"'), 'Missing Block Element button');
  assert.ok(html.includes('id="btn-restore-elements"'), 'Missing Restore Elements button');
  assert.ok(html.includes('aria-label="Open Settings"'));
});
