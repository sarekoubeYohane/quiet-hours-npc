import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import fixture from '../../tests/fixtures/world-configuration.cjs';
import { launchBrowser } from './browser-runtime.mjs';

const require = createRequire(import.meta.url);
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
const { outputFiles } = await esbuild.build({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import { createRoot } from 'react-dom/client';
    import PixelWorld from './components/pixel-world';
    import manifest from './public/scene-assets/manifest.json';
    manifest.byKind['fixture-kind'] = 'desk';
    window.show = world => createRoot(document.querySelector('main')).render(
      <PixelWorld world={world} selected="" onSelect={()=>{}} onPlayingChange={()=>{}} />);
  ` },
  jsx: 'automatic', bundle: true, write: false, alias: { '@': resolve('.') },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const desk = await readFile('public/scene-assets/batch-1/desk.png');
  await page.route('http://fixture.invalid/**', route => {
    const isDesk = new URL(route.request().url()).pathname === '/scene-assets/batch-1/desk.png';
    return route.fulfill(isDesk ? { contentType: 'image/png', body: desk } : { contentType: 'text/html', body: '<main></main>' });
  });
  await page.goto('http://fixture.invalid/');
  await page.addStyleTag({ content: await readFile('app/place-view.css', 'utf8') });
  await page.addScriptTag({ content: outputFiles[0].text });
  const world = fixture.configuredWorld();
  const made = { id: 'made', label: '測試陳設', region: 'lobby', lifecycle: 'active', holder: null, state: {},
    kind: 'fixture-kind', source: 'supply', formation: { operation: 'materialize', at: 0, inputs: ['supply'] } };
  world.objects = [made, { ...made, id: 'child', source: made.id, formation: { operation: 'separate', at: 0, inputs: [made.id] } },
    { ...made, id: 'tea', label: '一份茶', kind: 'food' }];
  await page.evaluate(world => window.show(world), world);
  for (const id of ['made', 'child']) {
    const image = page.locator('[data-object-id="' + id + '"] img[data-item-art="desk"]');
    await image.waitFor();
    assert.ok(await image.evaluate(async node => { await node.decode(); return node.naturalWidth > 0; }));
  }
  assert.equal(await page.locator('[data-object-id="tea"] [data-item-art="placeholder"]').textContent(), '一');
  console.log('Edge decoded the registered PNG on the formed object and its portion; tea used the generic fallback.');
} finally {
  await browser.close();
}

