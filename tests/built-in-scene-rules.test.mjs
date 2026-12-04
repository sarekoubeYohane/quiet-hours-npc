import assert from 'node:assert/strict';
import { test } from 'node:test';
import { builtInSceneFixture } from './support/built-in-scene-fixture.mjs';
import { objectRuleViolations } from './support/scene-object-rules.mjs';

// 尚未補齊陳設的既有內建範本（#443）。各自的票完成時從這裡移除；
// 清單裡的範本一旦符合原則，下面的測試會失敗，提醒把它移出清單。
const pendingObjectRules = {
 'default-residence': '住宅：#445 補陳設',
 'example-kris-home': 'Kris 的住處：#448 補陳設',
 'example-vera-home': 'Vera 的房間：#448 補陳設',
 'example-cafe': '街角咖啡館：#448 補陳設',
};

const builtIns = async f => (await f.library()).scenes.filter(scene => scene.shared);

test('每個內建範本都通過與自建範本相同的保存驗證', async () => {
 const f = await builtInSceneFixture();
 try {
  const scenes = await builtIns(f);
  assert.ok(scenes.length);
  for (const { id, version, shared, ...content } of scenes) {
   void id; void version; void shared;
   // 把內建範本的內容原樣另存成自己的範本：走的就是自建範本的保存驗證。
   const saved = await f.post(f.routes.scenes, { id: crypto.randomUUID(), version: 0, ...content }, '/api/scene-templates');
   assert.equal(saved.status, 201, content.name + '：' + JSON.stringify(saved.body));
   const { id: copyId, version: copyVersion, shared: copyShared, ...copy } = saved.body.template;
   void copyId; void copyVersion; void copyShared;
   assert.deepEqual(copy, content, content.name + ' 另存後內容應完全相同');
  }
 } finally { f.close(); }
});

test('內建範本的代號不重複', async () => {
 const f = await builtInSceneFixture();
 try {
  const ids = (await builtIns(f)).map(scene => scene.id);
  assert.equal(new Set(ids).size, ids.length, ids.join('、'));
 } finally { f.close(); }
});

test('內建範本符合物件原則：每間房 3 到 6 件、總數不超過 20 件，住處有床、廚房有爐與水槽、浴室有馬桶與洗手台', async () => {
 const f = await builtInSceneFixture();
 try {
  const scenes = await builtIns(f);
  for (const scene of scenes) {
   const violations = objectRuleViolations(scene);
   if (Object.hasOwn(pendingObjectRules, scene.id)) assert.notDeepEqual(violations, [], scene.name + ' 已符合物件原則，請把它從 pendingObjectRules 移除');
   else assert.deepEqual(violations, [], scene.name);
  }
  for (const id of Object.keys(pendingObjectRules)) assert.ok(scenes.some(scene => scene.id === id), '例外清單裡的 ' + id + ' 已不是內建範本，請移除');
 } finally { f.close(); }
});

test('公寓套房符合物件原則：每間房 3 到 6 件，單間住處有床，浴室有馬桶與洗手台', async () => {
 const f = await builtInSceneFixture();
 try {
  const apartment = await f.builtIn('公寓套房');
  assert.deepEqual(objectRuleViolations(apartment), []);
  // 檢查不是空過：拿掉床、馬桶或洗手台，或讓房間太空，都要被指出來。
  const without = name => ({ ...apartment, objects: apartment.objects.filter(object => object.name !== name) });
  assert.deepEqual(objectRuleViolations(without('單人床')), ['單間住處沒有床']);
  assert.deepEqual(objectRuleViolations(without('馬桶')), ['「浴室」有 2 件物件，應為 3 到 6 件', '「浴室」沒有馬桶']);
  assert.deepEqual(objectRuleViolations(without('洗手台')), ['「浴室」有 2 件物件，應為 3 到 6 件', '「浴室」沒有洗手台']);
  const crowded = { ...apartment, objects: [...apartment.objects, { id: 'stool', name: '凳子', roomId: 'studio', state: {} }] };
  assert.deepEqual(objectRuleViolations(crowded), ['「房間」有 7 件物件，應為 3 到 6 件']);
 } finally { f.close(); }
});

test('物件原則的檢查認得臥室、廚房與件數上限', () => {
 const room = (id, name, objects) => ({ rooms: [{ id, name }], objects: objects.map((label, index) => ({ id: id + index, name: label, roomId: id, state: {} })) });
 const scene = (...parts) => ({ rooms: parts.flatMap(part => part.rooms), objects: parts.flatMap(part => part.objects), connections: [] });
 assert.deepEqual(objectRuleViolations(scene(room('b', '主臥室', ['衣櫃', '床頭櫃', '梳妝台']))), ['「主臥室」沒有床']);
 assert.deepEqual(objectRuleViolations(scene(room('b', '次臥室', ['單人床', '書桌', '衣櫃']))), []);
 assert.deepEqual(objectRuleViolations(scene(room('k', '廚房', ['微波爐', '冰箱', '流理台']))), ['「廚房」沒有爐', '「廚房」沒有水槽']);
 assert.deepEqual(objectRuleViolations(scene(room('k', '廚房', ['瓦斯爐', '水槽', '冰箱']))), []);
 const full = ['a', 'b', 'c', 'd'].map(id => room(id, '展示區' + id, ['櫃一', '櫃二', '櫃三', '櫃四', '櫃五', '櫃六']));
 assert.deepEqual(objectRuleViolations(scene(...full)), ['整個場景有 24 件物件，上限 20 件']);
});
