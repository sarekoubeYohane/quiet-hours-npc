import '../../tooling/verification/no-network.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { confirmOpening, formCharacterCard } from '../../tooling/verification/opening-journey.mjs';
import { characterApiFixture } from './character-api-fixture.mjs';

const require = createRequire(import.meta.url), esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));

/** 取得正式程式的進入許可判斷（lib/city-access.ts 的 entryPermission），測試不自己重寫規則。 */
async function entryPermissionFromSource() {
 const built = await esbuild.build({ entryPoints: ['lib/city-access.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': process.cwd() }, external: ['cloudflare:workers'] });
 const compiled = { exports: {} };
 new Function('module', 'exports', 'require', built.outputFiles[0].text)(compiled, compiled.exports, require);
 return compiled.exports.entryPermission;
}

/**
 * 內建場景範本共用的測試輔助（#444 建立，#445–#448 沿用）：經真正的場景庫、開局草稿、
 * 存檔 route 與 SQLite 建立世界再讀回，只替換登入、模型傳輸與骰子。
 */
export async function builtInSceneFixture() {
 const f = await characterApiFixture(), entryPermission = await entryPermissionFromSource();
 const apiRequest = (path, payload) => {
  const route = path === '/api/saves' ? f.routes.saves : f.routes.openings;
  return payload === undefined ? f.read(route, path) : f.post(route, payload, path);
 };
 const library = async () => {
  const scenes = await f.read(f.routes.scenes, '/api/scene-templates'), cards = await f.read(f.routes.cards, '/api/character-cards');
  assert.equal(scenes.status, 200); assert.equal(cards.status, 200);
  return { scenes: scenes.body.templates, cards: cards.body.cards };
 };
 const builtIn = async name => {
  const scene = (await library()).scenes.find(item => item.shared && item.name === name);
  assert.ok(scene, '場景庫的內建範本應有「' + name + '」');
  return scene;
 };
 /** 範例人物卡不必擲骰，適合只需要「有一個人」的測試。 */
 const exampleCard = async name => (await library()).cards.find(card => card.shared && card.fields.name === name);
 /** 依名字各做一張自己的人物卡（模型回覆與骰子固定）。 */
 const formCards = async names => {
  const previous = globalThis.fetch;
  await f.request({ version: 0, mode: 'custom', models: { npc: { provider: 'openai', model: 'gpt-6-luna' }, adjudication: { provider: 'openai', model: 'gpt-6.1-sol' } } });
  await f.worldRequest({ operation: 'set-model-key', mode: 'openai', key: 'controlled-key' });
  globalThis.fetch = async () => Response.json({ usage: { prompt_tokens: 2, completion_tokens: 2 }, choices: [{ message: { content: '{"bonuses":[]}' } }] });
  const request = (path, payload) => {
   const route = { '/api/world': f.routes.world, '/api/character-drafts': f.routes.drafts, '/api/character-drafts/form': f.routes.form, '/api/character-cards': f.routes.cards }[path.split('?')[0]];
   return payload === undefined ? f.read(route, path) : f.post(route, payload, path);
  };
  try {
   const cards = [];
   for (const name of names) cards.push(await formCharacterCard(request, { name }));
   return cards;
  } finally { globalThis.fetch = previous; }
 };
 /** 完成開局並讀回世界。 */
 const open = async (city, name = '內建場景測試') => {
  const { saved } = await confirmOpening(apiRequest, { name, city });
  const read = await f.worldRequest(undefined, saved.save.id);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  return read.body.world;
 };
 /** 用一個內建範本開一局：一個場所，一位範例人物住在裡面。 */
 const openWith = async (sceneName, placeName = sceneName) => {
  const scene = await builtIn(sceneName), card = await exampleCard('Kris');
  const world = await open({
   places: [{ id: 'site', templateId: scene.id, version: scene.version, name: placeName }],
   characters: [{ templateId: card.id, version: card.version, placeId: 'site', roomId: scene.rooms[0].id, homeId: 'site' }],
  });
  return { world, scene, place: placeIn(world, placeName) };
 };
 /** 讀回的世界裡某個場所的房間、門與物件（不含人物隨身的東西）。 */
 function placeIn(world, placeName) {
  const matches = world.configuration.locations.filter(location => location.name === placeName);
  assert.equal(matches.length, 1, '世界裡應有一個叫「' + placeName + '」的場所');
  const location = matches[0], rooms = world.configuration.regions.filter(region => region.location === location.id);
  const inside = id => rooms.some(room => room.id === id);
  return {
   location, rooms,
   doors: world.configuration.doors.filter(door => door.regions.every(inside)).map(door => ({ ...door, state: world.scene.doors[door.id] })),
   objects: world.objects.filter(object => inside(object.region) && object.holder === null),
  };
 }
 const person = (world, name) => {
  const actor = world.characters.find(item => item.name === name);
  assert.ok(actor, '世界裡應有「' + name + '」');
  return actor;
 };
 /** 這個人有沒有進入整棟與每個房間的許可（正式程式的判斷）。 */
 const mayEnter = (world, name, place) => {
  const actor = person(world, name);
  return [place.location.id, ...place.rooms.map(room => room.id)].map(regionId => {
   const permission = entryPermission(world, actor.id, place.location.id, regionId);
   assert.ok(permission, '世界應記錄「' + place.location.name + '」的進入限制');
   return permission.allowed;
  });
 };
 return { ...f, apiRequest, library, builtIn, exampleCard, formCards, open, openWith, placeIn, mayEnter, close: () => f.db.close() };
}
