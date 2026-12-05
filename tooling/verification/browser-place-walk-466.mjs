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

  for (const mode of ['open', 'path', 'long', 'closed', 'reduce', 'switch', 'hide']) {
    const before = structuredClone(fixtures.configuredWorld()), world = structuredClone(before);
    before.contextId = world.contextId = mode;
    before.objects = [{ id: 'note', label: '信紙', lifecycle: 'active', holder: 'river', region: 'lobby', state: {} }];
    world.objects = [{ ...before.objects[0], region: 'loft' }];
    if (mode === 'long') {
      // 兩間房都因世界中的物件而加高；人物須先走到共用牆中央的門，再走回另一房的站位。
      for (const region of ['lobby', 'loft']) for (let i = 0; i < 126; i++) {
        const object = { id: region + '-book-' + i, label: '書', lifecycle: 'active', region, holder: null, state: {} };
        before.objects.push(object);
        world.objects.push(object);
      }
    }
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
          const door = document.querySelector('.place-door').getBoundingClientRect();
          const atDoor = Math.hypot(door.x + door.width / 2 - px, door.y + door.height / 2 - py) < 24;
          const duration = Math.max(0, ...actor.getAnimations().map(a => Number(a.effect.getTiming().duration)));
          samples.push({ x, opacity: Number(actual.opacity), aligned: Math.abs(x - parseFloat(holding.left)) < 2, outdoors, atDoor, duration });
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
    if (mode === 'long') {
      assert.equal(Math.max(...result.samples.map(s => s.duration)), 2000);
      assert.ok(result.samples.some(s => s.atDoor), '長路線加速仍經過實際門口');
    }
    if (mode === 'closed') assert.ok(result.samples.some(s => s.opacity < .5), '無路時淡出淡入');
    if (mode === 'reduce') assert.equal(result.samples.at(-1).x, result.end);
    console.log(mode, result.ms ?? 'switched', 'ms,', result.samples.length, 'frames');
  }
  await page.evaluate(() => { document.querySelector('#fixture').hidden = false; });
  const before = structuredClone(fixtures.configuredWorld()), after = structuredClone(before);
  before.contextId = after.contextId = 'sequence';
  after.turn++;
  after.scene.doors['loft-door'] = 'open';
  after.characters[1].region = 'lobby';
  const move = (id, actor, fromRegion, toRegion) => ({ id, actor, kind: 'move', scene: { from: 'studio', to: 'studio', fromRegion, toRegion } });
  after.events.push(move('first', 'river', 'lobby', 'loft'), move('second', 'cedar', 'loft', 'lobby'), move('third', 'river', 'loft', 'lobby'));
  await page.evaluate(before => window.show(before), before);
  await page.waitForFunction(() => parseFloat(document.querySelector('[data-character-id="cedar"]').style.left) >= 288);
  const order = await page.evaluate(after => new Promise((done, reject) => {
    const positions = () => Object.fromEntries([...document.querySelectorAll('.place-character')].map(el => {
      const s = getComputedStyle(el); return [el.dataset.characterId, [parseFloat(s.left), parseFloat(s.top)]];
    }));
    let last = positions();
    const moving = [], started = performance.now();
    window.playing.length = 0;
    window.show(after);
    function sample() {
      const points = positions();
      for (const [id, [x, y]] of Object.entries(points)) {
        if (Math.hypot(x - last[id][0], y - last[id][1]) > .2 && moving.at(-1) !== id) moving.push(id);
      }
      last = points;
      if (window.playing.at(-1) === false) done({ moving, playing: [...window.playing], ms: Math.round(performance.now() - started) });
      else if (performance.now() - started > 15000) reject(Error('多人移動未結束'));
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }), after);
  assert.deepEqual(order.moving, ['river', 'cedar', 'river']);
  assert.deepEqual(order.playing, [true, false]);
  console.log('sequence', JSON.stringify(order));
  assert.deepEqual(errors, []);
  console.log('Chromium ' + browser.version());
} finally {
  await browser.close();
}
