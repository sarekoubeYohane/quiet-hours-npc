import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import fixtures from '../../tests/fixtures/world-configuration.cjs';
import { launchBrowser } from './browser-runtime.mjs';

const require = createRequire(import.meta.url);
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
const bundle = await esbuild.build({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import PixelWorld from './components/pixel-world';
    const root = createRoot(document.getElementById('fixture'));
    window.show = world => root.render(<PixelWorld world={world} selected="" onSelect={()=>{}} onPlayingChange={v=>window.playing=v} />);
  ` },
  jsx: 'automatic', bundle: true, write: false, alias: { '@': resolve('.') },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'synthetic-character-art', setup(build) {
    build.onLoad({ filter: /characters[/\\]manifest\.json$/ }, async ({ path }) => {
      const data = JSON.parse(await readFile(path, 'utf8')), sample = data.characters.cass;
      const pixel = { ...sample.pixel, src: '/fixture-idle.svg' };
      const walk = { ...pixel, src: '/fixture-walk.svg', width: 96, height: 192, frames: 3, columns: 2, rows: 2 };
      data.characters.registered = { ...sample, pixel, walk };
      data.characters.missing = { ...sample, pixel, walk: { ...walk, src: '/missing.svg' } };
      data.characters.mismatch = { ...sample, pixel, walk: { ...walk, src: '/fixture-idle.svg' } };
      data.characters.invalid = { ...sample, pixel, walk: { ...walk, frames: 5 } };
      data.characters.legacy = { ...sample, pixel };
      return { contents: JSON.stringify(data), loader: 'json' };
    });
  } }],
});
const css = await Promise.all(['app/globals.css', 'app/place-view.css'].map(f => readFile(f, 'utf8')));
const picture = (w, h, colors) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${colors.map((color,i) =>
  `<rect x="${i % 2 * 48}" y="${Math.floor(i / 2) * 96}" width="48" height="96" fill="${color}"/>`).join('')}</svg>`;
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<meta charset="utf-8"><div id="fixture"></div>' });
    if (path === '/fixture-idle.svg') return route.fulfill({ contentType: 'image/svg+xml', body: picture(48,96,['gray']) });
    if (path === '/fixture-walk.svg') return route.fulfill({ contentType: 'image/svg+xml', body: picture(96,192,['red','green','blue','black']) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://walk-fixture.test/');
  await page.addStyleTag({ content: css.join('\n').replace(/^@import [^;]+;/gm, '') });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const mode of ['registered','missing','mismatch','invalid','legacy','closed','reduced','interrupted']) {
    const before = structuredClone(fixtures.configuredWorld());
    before.contextId = mode;
    before.characters[0].profileSource = { id: ['closed','reduced','interrupted'].includes(mode) ? 'registered' : mode };
    const after = structuredClone(before);
    after.turn++;
    after.characters[0].region = 'loft';
    after.scene.doors['loft-door'] = mode === 'closed' ? 'closed' : 'open';
    after.events.push({ id: 'walk', kind: 'move', actor: 'river', scene: { from: 'studio', to: 'studio', fromRegion: 'lobby', toRegion: 'loft' } });
    await page.emulateMedia({ reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference' });
    await page.evaluate(before => { window.playing = false; document.getElementById('fixture').hidden = false; window.show(before); }, before);
    const actor = page.locator('[data-character-id="river"]');
    await actor.waitFor();
    await page.waitForFunction(() => {
      const actor = document.querySelector('[data-character-id="river"]');
      return parseFloat(actor.style.left) < 288 && [...actor.querySelectorAll('img')].every(img => img.complete);
    });
    const result = await page.evaluate(({ after, mode }) => new Promise((resolve, reject) => {
      const actor = document.querySelector('[data-character-id="river"]'), sprite = actor.querySelector('.pixel-sprite');
      const idle = sprite.firstElementChild, clip = sprite.querySelector('.place-walk-frames'), sheet = clip?.firstElementChild;
      const cells = [], started = performance.now();
      let stepped = false;
      window.show(after);
      function sample() {
        if (window.playing) {
          if (sprite.getAnimations().length) stepped = true;
          if (clip && getComputedStyle(clip).opacity === '1' && getComputedStyle(idle).opacity === '0') {
            const matrix = new DOMMatrix(getComputedStyle(sheet).transform);
            const cell = [Math.round(-matrix.m41 / clip.clientWidth), Math.round(-matrix.m42 / clip.clientHeight)].join(',');
            if (cells.at(-1) !== cell) cells.push(cell);
            if (mode === 'interrupted') {
              document.getElementById('fixture').hidden = true;
              window.show(after);
            }
          }
        } else if (parseFloat(actor.style.left) >= 288) {
          resolve({ cells, stepped, idle: getComputedStyle(idle).opacity, sheet: clip ? getComputedStyle(clip).opacity : '0' });
          return;
        }
        if (performance.now() - started > 6000) reject(Error('步行未收束'));
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }), { after, mode });
    if (mode === 'registered') {
      assert.deepEqual(result.cells.slice(0,4), ['0,0','1,0','0,1','0,0']);
      assert.ok(!result.cells.includes('1,1'), '排除未登記的第四格');
    } else if (mode === 'interrupted') assert.ok(result.cells.length > 0);
    else assert.deepEqual(result.cells, []);
    assert.equal(result.stepped, ['missing','mismatch','invalid','legacy'].includes(mode));
    assert.equal(result.idle, '1'); assert.equal(result.sheet, '0');
    console.log(mode, result.cells.slice(0,4), result.stepped ? '站姿踏步' : '', '抵達／中止後顯示站姿');
  }
  console.log('Chromium ' + browser.version());
} finally { await browser.close(); }
