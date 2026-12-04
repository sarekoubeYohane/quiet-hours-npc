import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import fixtures from '../../tests/fixtures/world-configuration.cjs';
import { launchBrowser } from './browser-runtime.mjs';

// 本機 Chromium，真實 PixelWorld 與 CSS。輸入已提交的前後快照，不需要存檔、API 或模型。
const require = createRequire(import.meta.url);
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
const { outputFiles } = await esbuild.build({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import PixelWorld from './components/pixel-world';
    const root = createRoot(document.getElementById('fixture'));
    window.playing = [];
    window.show = world => root.render(<PixelWorld world={world} selected="" onSelect={()=>{}}
      onPlayingChange={playing => window.playing.push(playing)} />);
  ` },
  jsx: 'automatic', bundle: true, write: false, alias: { '@': resolve('.') },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const css = await readFile('app/place-view.css', 'utf8');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.setContent('<html lang="zh-Hant"><meta charset="utf-8"><div id="fixture"></div></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: outputFiles[0].text });

  for (const mode of ['open', 'path', 'closed', 'reduce', 'switch', 'hide']) {
    const before = structuredClone(fixtures.configuredWorld()), world = structuredClone(before);
    before.contextId = world.contextId = mode;
    before.objects = [{ id: 'note', label: '信紙', lifecycle: 'active', holder: 'river', region: 'lobby', state: {} }];
    world.objects = [{ ...before.objects[0], region: 'loft' }];
    world.scene.doors['loft-door'] = mode === 'closed' ? 'closed' : 'open';
    world.turn++;
    world.characters[0].region = 'loft';
    world.events.push({ id: 'walk', kind: 'move', actor: 'river', scene: { from: 'studio', to: 'studio', fromRegion: 'lobby', toRegion: 'loft' } });
    if (mode === 'path') {
      world.configuration.regions.push({ id: 'third', location: 'studio', name: '工作區' });
      world.configuration.doors.push({ id: 'passage', name: '戶外小路', regions: ['loft', 'third'] }, { id: 'work-door', name: '工作區門', regions: ['lobby', 'third'] });
      before.configuration = structuredClone(world.configuration);
      world.scene.doors['work-door'] = 'closed';
      before.characters[0].region = before.objects[0].region = world.events[0].scene.fromRegion = 'third';
    }
    await page.emulateMedia({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
    await page.evaluate(before => window.show(before), before);
    const actor = page.locator('.place-character[data-character-id="river"]');
    await actor.waitFor();
    await page.waitForFunction(() => parseFloat(document.querySelector('[data-character-id="river"]').style.left) < 288);
    const result = await page.evaluate(({ world, mode }) => new Promise((done, reject) => {
      const who = () => document.querySelector('.place-character[data-character-id="river"]');
      const start = parseFloat(who().style.left), samples = [], started = performance.now();
      window.playing.length = 0;
      window.show(world);
      function sample() {
        const actor = who();
        if (actor) {
          const actual = getComputedStyle(actor), holding = getComputedStyle(document.querySelector('[data-held-items="river"]'));
          const x = parseFloat(actual.left), end = parseFloat(actor.style.left);
          const rect = actor.getBoundingClientRect(), px = rect.x + rect.width / 2, py = rect.y + rect.height / 2;
          const outdoors = [...document.querySelectorAll('.place-room')].every(el => {
            const room = el.getBoundingClientRect();
            return px < room.left || px > room.right || py < room.top || py > room.bottom;
          });
          samples.push({ x, opacity: Number(actual.opacity), aligned: Math.abs(x - parseFloat(holding.left)) < 2, outdoors });
          if (mode === 'switch' && window.playing.includes(true)) {
            [...document.querySelectorAll('button')].find(button => button.textContent === '清單').click();
          }
          if (mode === 'hide' && window.playing.at(-1) === true) {
            document.querySelector('#fixture').hidden = true;
            window.show(world);
          }
          if (end !== start && Math.abs(x - end) < .1 && (mode === 'reduce' || window.playing.at(-1) === false)) {
            done({ start, end, samples, playing: [...window.playing], ms: Math.round(performance.now() - started) });
            return;
          }
        } else if (mode === 'switch' && window.playing.at(-1) === false) {
          done({ samples, playing: [...window.playing] });
          return;
        }
        if (performance.now() - started > 10000) reject(Error('移動播放未結束'));
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }), { world, mode });
    assert.ok(result.samples.every(s => s.aligned), mode + ': 持有物跟隨人物');
    assert.deepEqual(result.playing, mode === 'reduce' ? [] : [true, false]);
    if (mode === 'open') assert.ok(result.samples.some(s => s.x > result.start + 3 && s.x < result.end - 3), '人物實際經過中間格子');
    if (mode === 'path') assert.ok(result.samples.some(s => s.outdoors), '人物經過房間外的小路');
    if (mode === 'closed') assert.ok(result.samples.some(s => s.opacity < .5), '無路時淡出淡入');
    if (mode === 'reduce') assert.equal(result.samples.at(-1).x, result.end);
    console.log(mode, result.ms ?? 'switched', 'ms,', result.samples.length, 'frames');
  }
  assert.deepEqual(errors, []);
  console.log('Chromium ' + browser.version());
} finally {
  await browser.close();
}
