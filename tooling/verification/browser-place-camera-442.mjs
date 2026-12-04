import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import fixture from '../../tests/fixtures/world-configuration.cjs';

const require = createRequire(import.meta.url);
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
const { outputFiles } = await esbuild.build({
  stdin: {
    contents: `import React, {useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import PixelWorld from './components/pixel-world';
      function Fixture(){ const [id, select] = useState(''); return <PixelWorld world={window.fixture}
        selected={id} onSelect={select} onPlayingChange={()=>{}}/>; }
      createRoot(document.querySelector('main')).render(<Fixture/>);`,
    loader: 'tsx', resolveDir: process.cwd(),
  },
  alias: { '@': resolve('.') }, bundle: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
});
const css = (await Promise.all(['app/city-map.css', 'app/place-view.css'].map(path => readFile(path, 'utf8')))).join('\n');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => route.abort());
  await page.setContent('<meta name="viewport" content="width=device-width"><main></main>');
  await page.addStyleTag({ content: css });
  await page.evaluate(world => { window.fixture = world; }, fixture.configuredWorld());
  await page.addScriptTag({ content: outputFiles[0].text });
  const viewport = page.locator('.place-map-viewport');
  const map = page.locator('[data-place-map]');
  const fit = async () => {
    const outer = await viewport.boundingBox();
    for (const room of await page.locator('[data-room-id]').all()) {
      const r = await room.boundingBox();
      assert.ok(r.x >= outer.x && r.y >= outer.y && r.x + r.width <= outer.x + outer.width + 1 && r.y + r.height <= outer.y + outer.height + 1);
    }
    return map.boundingBox();
  };
  await map.waitFor();
  const initial = await fit();
  const plus = page.getByRole('button', { name: '放大', exact: true });
  await plus.focus();
  await page.keyboard.press('Enter');
  const enlarged = await map.boundingBox();
  assert.ok(enlarged.width > initial.width);
  const box = await viewport.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 2, { steps: 4 });
  await page.mouse.up();
  assert.ok((await map.boundingBox()).x > enlarged.x + 10);

  const actor = page.locator('[data-character-id="river"]');
  await actor.click();
  assert.equal(await actor.getAttribute('aria-pressed'), 'true');

  const reset = page.getByRole('button', { name: '回到全景' });
  await reset.click();
  assert.deepEqual(await fit(), initial);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, offsets) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: offsets.map((dx, index) => ({ x: x + dx, y, id: index + 1 })),
  });
  await touch('touchStart', [-20, 20]);
  await touch('touchMove', [-40, 40]);
  await touch('touchEnd', []);
  const pinched = await map.boundingBox();
  assert.ok(pinched.width > initial.width * 1.5);
  await touch('touchStart', [0]);
  await touch('touchMove', [-30]);
  await touch('touchEnd', []);
  assert.ok((await map.boundingBox()).x < pinched.x - 10);
  await page.getByRole('button', { name: '觀看保密別館' }).click();
  await fit();
  assert.equal(await page.getByRole('button', { name: '縮小' }).isDisabled(), true);
  // 從分析頁等隱藏的面板直接進場時，舊瀏覽器第一次量不到尺寸。切到觀察頁不會觸發 window.resize。
  await page.setContent('<meta name="viewport" content="width=device-width"><section hidden><main></main></section>');
  await page.addStyleTag({ content: css });
  await page.evaluate(world => {
    window.fixture = world;
    Object.defineProperty(window, 'ResizeObserver', { configurable: true, value: undefined });
  }, fixture.configuredWorld());
  await page.addScriptTag({ content: outputFiles[0].text });
  await map.waitFor({ state: 'attached' });
  await page.evaluate(() => { document.querySelector('section[hidden]').hidden = false; });
  await page.waitForFunction(() => document.querySelector('[data-place-map]').getBoundingClientRect().width > 100,
    undefined, { timeout: 4000 });
  assert.deepEqual(await fit(), initial, 'showing a previously hidden panel fits the map without a resize event');
  console.log(JSON.stringify({ viewport: box.width, initialWidth: initial.width, zoomedWidth: enlarged.width, pinchWidth: pinched.width, switchedTo: 'annex' }));
} finally { await browser.close(); }

