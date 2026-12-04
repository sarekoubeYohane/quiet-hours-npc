import '../tooling/verification/no-network.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { characterApiFixture } from './support/character-api-fixture.mjs';

// 場景庫與開局精靈的畫面（#443）：內建範本列得出來、開局選得到。
const require = createRequire(import.meta.url);
const window = new Window({ url: 'https://test.invalid/new' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Element', 'Node', 'Event', 'MouseEvent', 'DocumentFragment', 'MutationObserver', 'history', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame'])
 Object.defineProperty(globalThis, name, { configurable: true, value: ['requestAnimationFrame', 'cancelAnimationFrame'].includes(name) ? window[name].bind(window) : window[name] });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react'); const { createRoot } = await import('react-dom/client');
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
const navigation = { name: 'navigation-boundary', setup(build) {
 build.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path, namespace: 'navigation-boundary' }));
 build.onLoad({ filter: /.*/, namespace: 'navigation-boundary' }, args => ({ loader: 'js', contents: args.path.endsWith('link')
  ? "import React from 'react';export default function Link(p){return React.createElement('a',p)}"
  : "export function useRouter(){return {push(){}}} export function usePathname(){return '/new'} export function useSearchParams(){return new URLSearchParams()}" }));
} };
async function component(path, exportName = 'default') {
 const directory = await mkdtemp(join(tmpdir(), 'built-in-scenes-ui-'));
 const result = await esbuild.build({ entryPoints: [path], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', alias: { '@': process.cwd() }, external: ['react', 'react/*', 'react-dom', 'react-dom/*'], plugins: [navigation] });
 const code = result.outputFiles[0].text.replace(/require\("(react(?:-dom)?(?:\/[^" ]+)?)"\)/g, (_, name) => `require(${JSON.stringify(require.resolve(name))})`);
 const output = join(directory, 'ui.cjs'); await writeFile(output, code);
 return { Component: require(output)[exportName], close: () => rm(directory, { recursive: true, force: true }) };
}
const settle = async check => { for (let i = 0; i < 150; i++) { await React.act(async () => { await new Promise(r => setTimeout(r, 5)); }); if (check()) return; } assert.fail(document.body.textContent); };
const mount = () => createRoot(document.body.appendChild(document.createElement('div')));
const buttons = () => [...document.querySelectorAll('button')];

const builtInNames = ['住宅', '公寓套房', '家庭住宅', '便利商店', '餐館', '辦公室', '公園', 'Kris 的住處', 'Vera 的房間', '街角咖啡館'];

test('場景庫列出十個內建範本', async () => {
 const f = await characterApiFixture(), library = await component('components/scene-template-editor.tsx');
 const originalFetch = globalThis.fetch;
 globalThis.fetch = async url => f.routes.scenes.GET(new Request(new URL(String(url), 'https://test.invalid')));
 const root = mount();
 try {
  await React.act(async () => root.render(React.createElement(library.Component, { originalAccountScope: 'account-operations:' + f.context.owner })));
  await settle(() => buttons().some(button => button.textContent.includes('公寓套房')));
  const entries = buttons().filter(button => button.getAttribute('data-note')?.includes('內建範本'));
  assert.deepEqual(entries.map(button => button.textContent).sort(), builtInNames.map(name => name + '（複製共用範本）').sort());
 } finally { await React.act(async () => root.unmount()); globalThis.fetch = originalFetch; await library.close(); f.db.close(); }
});

test('開局時選得到十個內建範本', async () => {
 const f = await characterApiFixture(), wizard = await component('components/opening-wizard.tsx');
 const id = '65c3cbe5-e8ed-4d49-924b-d0c1f4c70c53', card = (await f.read(f.routes.cards, '/api/character-cards')).body.cards.find(item => item.shared);
 const draft = { id, version: 1, body: { name: '測試世界', description: '', step: 3, city: { characters: [{ templateId: card.id, version: card.version, placeId: '', roomId: '' }], places: [] } }, sources: { cards: [card], scenes: [] } };
 const originalFetch = globalThis.fetch;
 // 人物卡與場景庫讀真正的 route；草稿用固定內容，停在安排場所那一步。
 globalThis.fetch = async url => {
  const address = new URL(String(url), 'https://test.invalid');
  if (address.pathname === '/api/character-cards') return f.routes.cards.GET(new Request(address));
  if (address.pathname === '/api/scene-templates') return f.routes.scenes.GET(new Request(address));
  return Response.json(address.searchParams.has('id') ? { operationScope: f.context.owner, draft, preview: { issues: [] } } : { operationScope: f.context.owner, drafts: [] });
 };
 const root = mount();
 try {
  await React.act(async () => root.render(React.createElement(wizard.Component, { owner: f.context.owner, draftId: id })));
  await settle(() => buttons().some(button => button.textContent === '加入 公寓套房'));
  for (const name of builtInNames) assert.ok(buttons().some(button => button.textContent === '加入 ' + name), name);
  const option = buttons().find(button => button.textContent === '加入 公寓套房').closest('article');
  assert.match(option.textContent, /房間、浴室/);
 } finally { await React.act(async () => root.unmount()); globalThis.fetch = originalFetch; await wizard.close(); f.db.close(); }
});

test('開局時可以把場所的進入限制從範本預設改成公開，也能改回沿用範本', async () => {
 const f = await characterApiFixture(), editor = await component('components/opening-room-editor.tsx', 'OpeningRoomEditor');
 const scenes = (await f.read(f.routes.scenes, '/api/scene-templates')).body.templates, scene = scenes.find(item => item.shared && item.name === '公寓套房');
 let city = { places: [{ id: 'flat', templateId: scene.id, version: scene.version, name: '河岸套房' }], characters: [] };
 const root = mount();
 const render = () => React.act(async () => root.render(React.createElement(editor.Component, { city, cards: [], scenes, update: next => { city = next; } })));
 const choose = async value => {
  const select = document.querySelector('select[aria-label="河岸套房的進入限制"]');
  await React.act(async () => {
   Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, value);
   select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await render();
 };
 try {
  await render();
  const select = document.querySelector('select[aria-label="河岸套房的進入限制"]');
  assert.ok(select, '場所應有進入限制的選單');
  assert.equal(select.value, '');
  assert.deepEqual([...select.querySelectorAll('option')].map(option => option.textContent), ['沿用範本（本場所住戶）', '公開', '本場所住戶', '本場所員工', '僅個別授權']);
  await choose('public');
  assert.deepEqual(city.places, [{ id: 'flat', templateId: scene.id, version: scene.version, name: '河岸套房', entryRule: 'public' }]);
  assert.equal(document.querySelector('select[aria-label="河岸套房的進入限制"]').value, 'public');
  await choose('');
  assert.deepEqual(city.places, [{ id: 'flat', templateId: scene.id, version: scene.version, name: '河岸套房' }]);
 } finally { await React.act(async () => root.unmount()); await editor.close(); f.db.close(); await window.happyDOM.abort(); }
});
