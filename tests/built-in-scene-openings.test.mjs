import assert from 'node:assert/strict';
import { test } from 'node:test';
import { builtInSceneFixture } from './support/built-in-scene-fixture.mjs';

// 用內建範本開局再讀回的對照表（#443）。每張內建場景的票各自加列。
const expected = [
 { 範本: '公寓套房', 房間數: 2, 件數: 9 },
 { 範本: '住宅', 房間數: 2, 件數: 8 },
 { 範本: '家庭住宅', 房間數: 5, 件數: 18 },
 { 範本: '便利商店', 房間數: 2, 件數: 10 },
 { 範本: '餐館', 房間數: 2, 件數: 9 },
 { 範本: '辦公室', 房間數: 3, 件數: 13 },
 { 範本: '公園', 房間數: 2, 件數: 8 },
 { 範本: 'Kris 的住處', 房間數: 1, 件數: 5 },
 { 範本: 'Vera 的房間', 房間數: 1, 件數: 6 },
 { 範本: '街角咖啡館', 房間數: 2, 件數: 9 },
];

for (const row of expected) test(`用「${row.範本}」開局，讀回 ${row.房間數} 個房間與 ${row.件數} 件陳設`, async () => {
 const f = await builtInSceneFixture();
 try {
  const { place, scene } = await f.openWith(row.範本);
  assert.equal(place.rooms.length, row.房間數);
  assert.equal(place.objects.length, row.件數);
  assert.deepEqual(place.objects.map(object => object.label).sort(), scene.objects.map(object => object.name).sort());
  for (const object of place.objects) assert.equal(object.kind, 'furnishing', object.label + ' 應是陳設');
 } finally { f.close(); }
});

test('公寓套房：房間與浴室的陳設、浴室門開著、檯燈電源關閉，其餘物件沒有狀態', async () => {
 const f = await builtInSceneFixture();
 try {
  const { place } = await f.openWith('公寓套房', '河岸套房');
  const labelsIn = roomName => { const room = place.rooms.find(item => item.name === roomName); assert.ok(room, roomName); return place.objects.filter(object => object.region === room.id).map(object => object.label).sort(); };
  assert.deepEqual(labelsIn('房間'), ['單人床', '書桌', '椅子', '衣櫃', '小冰箱', '檯燈'].sort());
  assert.deepEqual(labelsIn('浴室'), ['馬桶', '洗手台', '淋浴間'].sort());
  assert.deepEqual(place.doors.map(door => [door.name, door.state]), [['浴室門', 'open']]);
  for (const object of place.objects) assert.deepEqual(object.state, object.label === '檯燈' ? { 電源: '關閉' } : {}, object.label);
 } finally { f.close(); }
});

test('場景庫與開局都選得到公寓套房', async () => {
 const f = await builtInSceneFixture();
 try {
  const scene = await f.builtIn('公寓套房');
  assert.equal(scene.shared, true);
  // 開局草稿接受這個內建範本作為場所來源，預覽沒有待處理事項。
  const card = await f.exampleCard('Cass');
  const { operationScope } = (await f.apiRequest('/api/opening-drafts')).body;
  const saved = await f.apiRequest('/api/opening-drafts', { id: crypto.randomUUID(), version: 0, operationScope, body: { name: '套房', step: 4, description: '', city: {
   places: [{ id: 'site', templateId: scene.id, version: scene.version, name: '套房' }],
   characters: [{ templateId: card.id, version: card.version, placeId: 'site', roomId: scene.rooms[0].id }],
  } } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.preview.issues, []);
  assert.equal(saved.body.preview.places[0].templateName, '公寓套房');
 } finally { f.close(); }
});

test('同一個內建範本可以在一座城市用多次，每次是獨立的場所', async () => {
 const f = await builtInSceneFixture();
 try {
  const scene = await f.builtIn('公寓套房'), card = await f.exampleCard('Kris');
  const world = await f.open({
   places: ['東棟套房', '西棟套房'].map((name, index) => ({ id: 'flat-' + index, templateId: scene.id, version: scene.version, name })),
   characters: [{ templateId: card.id, version: card.version, placeId: 'flat-0', roomId: scene.rooms[0].id, homeId: 'flat-0' }],
  });
  const east = f.placeIn(world, '東棟套房'), west = f.placeIn(world, '西棟套房');
  for (const place of [east, west]) {
   assert.equal(place.rooms.length, 2); assert.equal(place.objects.length, 9); assert.equal(place.doors.length, 1);
  }
  const ids = place => [...place.rooms, ...place.objects, ...place.doors].map(item => item.id);
  assert.equal(new Set([...ids(east), ...ids(west)]).size, ids(east).length + ids(west).length, '兩個場所的房間、物件與門互不相同');
  assert.notEqual(east.location.id, west.location.id);
 } finally { f.close(); }
});

async function apartmentCity(f, place = {}, sceneName = '公寓套房') {
 const scene = await f.builtIn(sceneName), cafe = await f.builtIn('街角咖啡館');
 const [lin, mei] = await f.formCards(['小林', '阿美']);
 return {
  places: [{ id: 'flat', templateId: scene.id, version: scene.version, name: '小林的套房', ...place }, { id: 'cafe', templateId: cafe.id, version: cafe.version, name: '巷口咖啡館' }],
  characters: [
   { templateId: lin.id, version: lin.version, placeId: 'flat', roomId: scene.rooms[0].id, homeId: 'flat' },
   { templateId: mei.id, version: mei.version, placeId: 'cafe', roomId: cafe.rooms[0].id },
  ],
 };
}

test('公寓套房預設只有住戶進得去：住戶可以進入，非住戶沒有進入許可', async () => {
 const f = await builtInSceneFixture();
 try {
  const world = await f.open(await apartmentCity(f));
  const flat = f.placeIn(world, '小林的套房');
  assert.deepEqual(f.mayEnter(world, '小林', flat), [true, true, true], '住戶可以進入整棟、房間與浴室');
  assert.deepEqual(f.mayEnter(world, '阿美', flat), [false, false, false], '非住戶沒有進入許可');
 } finally { f.close(); }
});

for (const sceneName of ['家庭住宅', '住宅']) test(sceneName + '的開關、房門與住戶許可', async () => {
 const f = await builtInSceneFixture();
 try {
  const world = await f.open(await apartmentCity(f, {}, sceneName));
  const place = f.placeIn(world, '小林的套房');
  assert.ok(f.mayEnter(world, '小林', place).every(Boolean));
  assert.ok(f.mayEnter(world, '阿美', place).every(allowed => !allowed));
  const expectedStates = sceneName === '家庭住宅' ? { 電視: { 電源: '關閉' }, 瓦斯爐: { 爐火: '關閉' } } : { 電視: { 電源: '關閉' }, 台燈: { 電源: '關閉' } };
  assert.deepEqual(Object.fromEntries(place.objects.filter(object => Object.keys(object.state).length).map(object => [object.label, object.state])), expectedStates);
  const living = place.rooms.find(room => room.name === '客廳');
  assert.ok(living);
  assert.deepEqual(place.doors.flatMap(door => {
   assert.equal(door.state, 'open');
   assert.ok(door.regions.includes(living.id));
   return door.regions.filter(id => id !== living.id);
  }).sort(), place.rooms.filter(room => room !== living).map(room => room.id).sort());
  assert.equal(new Set(place.objects.map(object => object.label)).size, place.objects.length);
 } finally { f.close(); }
});

test('改版前草稿保留住宅第一版的三件陳設；確認與讀回存檔仍是原內容', async () => {
 const f = await builtInSceneFixture();
 try {
  const card = await f.exampleCard('Kris');
  const original = { id: 'default-residence', version: 1, shared: true, name: '住宅', note: '',
   rooms: [{ id: 'living-room', name: '客廳' }, { id: 'bedroom', name: '臥室' }],
   connections: [{ id: 'bedroom-door', name: '臥室門', rooms: ['living-room', 'bedroom'] }],
   objects: [{ id: 'bed', name: '床', roomId: 'bedroom', state: {} }, { id: 'table', name: '小桌', roomId: 'living-room', state: {} }, { id: 'lamp', name: '台燈', roomId: 'living-room', state: { 電源: '關閉' } }] };
  const id = crypto.randomUUID(), body = { name: '第一版開局', description: '', step: 3, city: {
   places: [{ id: 'home', name: '舊宅', templateId: original.id, version: 1 }],
   characters: [{ templateId: card.id, version: card.version, placeId: 'home', roomId: 'living-room' }],
  } };
  // v1 的保存格式；後續從草稿 API 續作，重新預覽並以存檔 API 確認。
  f.db.prepare('INSERT INTO opening_drafts (owner,id,version,body,sources,candidate,last_request) VALUES (?,?,?,?,?,?,?)')
   .run(f.context.owner, id, 1, JSON.stringify(body), JSON.stringify({ cards: [card], scenes: [original] }), '{"preview":{"issues":[]}}', '{}');
  const loaded = await f.apiRequest('/api/opening-drafts?id=' + id);
  assert.equal(loaded.status, 200);
  const revised = loaded.body.draft.body;
  revised.city.places[0].name = '原來的住處';
  revised.step = 4;
  const ready = await f.apiRequest('/api/opening-drafts', { id, version: 1, body: revised });
  assert.equal(ready.status, 200, JSON.stringify(ready.body));
  assert.deepEqual(ready.body.preview.issues, []);
  const saved = await f.apiRequest('/api/saves', { id: crypto.randomUUID(), draftId: id, draftVersion: ready.body.draft.version });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const read = await f.worldRequest(undefined, saved.body.save.id);
  assert.deepEqual(f.placeIn(read.body.world, '原來的住處').objects.map(object => object.label).sort(), ['床', '小桌', '台燈'].sort());
 } finally { f.close(); }
});

async function visitWorkplace(f, sceneName) {
 const scene = await f.builtIn(sceneName);
 const [employee, visitor] = await Promise.all([f.exampleCard('Kris'), f.exampleCard('Cass')]);
 const world = await f.open({
  places: [{ id: 'site', templateId: scene.id, version: scene.version, name: sceneName }],
  characters: [employee, visitor].map(card => ({ templateId: card.id, version: card.version, placeId: 'site', roomId: scene.rooms[0].id, workplaceIds: card.id === employee.id ? ['site'] : [] })),
 });
 return { world, place: f.placeIn(world, sceneName) };
}

for (const [name, front, back, door] of [['便利商店', '賣場', '倉庫', '倉庫門'], ['餐館', '用餐區', '廚房', '廚房門']]) test(name + '的前場公開、後場限員工', async () => {
 const f = await builtInSceneFixture();
 try {
  const { world, place } = await visitWorkplace(f, name);
  assert.deepEqual(place.rooms.map(room => room.name), [front, back]);
  assert.deepEqual(f.mayEnter(world, 'Cass', place), [true, true, false]);
  assert.deepEqual(f.mayEnter(world, 'Kris', place), [true, true, true]);
  assert.deepEqual(place.doors.map(item => [item.name, item.state]), [[door, 'open']]);
  if (name === '餐館') assert.deepEqual(place.objects.find(object => object.label === '爐台')?.state, { 爐火: '關閉' });
 } finally { f.close(); }
});

for (const name of ['辦公室', '公園']) test(name + '的建築許可、分區、開關和連接', async () => {
 const f = await builtInSceneFixture();
 try {
  const { world, place } = await visitWorkplace(f, name);
  assert.ok(f.mayEnter(world, 'Kris', place).every(Boolean));
  assert.ok(f.mayEnter(world, 'Cass', place).every(allowed => allowed === (name === '公園')));
  assert.equal(new Set(place.objects.map(object => object.label)).size, place.objects.length);
  const rooms = Object.fromEntries(place.rooms.map(room => [room.id, room.name]));
  const links = place.doors.map(door => [door.name, door.state, ...door.regions.map(id => rooms[id]).sort()]);
  const expected = name === '公園' ? [['步道', '草地', '長椅區']] : [['會議室門', '辦公區', '會議室'], ['茶水間門', '辦公區', '茶水間']];
  assert.deepEqual(links.sort(), expected.map(([door, ...names]) => [door, 'open', ...names.sort()]).sort());
  const switched = place.objects.filter(object => Object.keys(object.state).length);
  assert.deepEqual(switched.map(object => [object.label, object.state]), [[name === '公園' ? '路燈' : '投影機', { 電源: '關閉' }]]);
 } finally { f.close(); }
});

test('用範例開始後各人可進入其住處與起點，咖啡館前台公開、儲藏室限員工', async () => {
 const f = await builtInSceneFixture();
 try {
  const start = await f.apiRequest('/api/opening-drafts', { id: crypto.randomUUID(), version: 0, example: 'corner-cafe' });
  assert.equal(start.status, 200);
  const draft = start.body.draft;
  const saved = await f.apiRequest('/api/saves', { id: crypto.randomUUID(), draftId: draft.id, draftVersion: draft.version });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const world = (await f.worldRequest(undefined, saved.body.save.id)).body.world;
  const kris = f.placeIn(world, 'Kris 的住處'), vera = f.placeIn(world, 'Vera 的房間'), cafe = f.placeIn(world, '街角咖啡館');
  assert.deepEqual(kris.objects.map(o => o.label).sort(), ['床', '矮桌', '立燈', '書架', '衣櫃'].sort());
  assert.deepEqual(vera.objects.map(o => o.label).sort(), ['床', '工作桌', '布料架', '梳妝鏡', '衣櫃', '檯燈'].sort());
  const inRoom = name => cafe.objects.filter(o => o.region === cafe.rooms.find(room => room.name === name).id).map(o => o.label).sort();
  assert.deepEqual(inRoom('前台'), ['吧台', '咖啡機', '收銀機', '靠窗雙人桌', '角落雙人桌', '展示櫃'].sort());
  assert.deepEqual(inRoom('儲藏室'), ['層架', '備品箱', '清潔用具櫃'].sort());
  assert.deepEqual(cafe.doors.map(o => [o.name, o.state]), [['儲藏室門', 'open']]);
  const switches = [...kris.objects, ...vera.objects, ...cafe.objects].filter(o => Object.keys(o.state).length);
  assert.deepEqual(Object.fromEntries(switches.map(o => [o.label, o.state])), { 立燈: { 電源: '開啟' }, 檯燈: { 電源: '關閉' } });
  for (const actor of world.characters) {
   const livesWithKris = ['Cass','Kris'].includes(actor.name);
   assert.deepEqual(f.mayEnter(world, actor.name, kris), [livesWithKris, livesWithKris]);
   assert.deepEqual(f.mayEnter(world, actor.name, vera), [actor.name === 'Vera', actor.name === 'Vera']);
   assert.deepEqual(f.mayEnter(world, actor.name, cafe), [true, true, actor.name === '店主']);
  }
 } finally { f.close(); }
});

test('從保存的第一版範例讀回世界，更新的內建陳設不會補進原存檔', async () => {
 const f = await builtInSceneFixture();
 try {
  const start = await f.apiRequest('/api/opening-drafts', { id: crypto.randomUUID(), version: 0, example: 'corner-cafe' });
  const { body, sources } = start.body.draft;
  const oldId = crypto.randomUUID();
  const oldScenes = sources.scenes.map(scene => ({ ...scene, version: 1, objects: [], access: undefined }));
  body.city.places = body.city.places.map(place => ({ ...place, version: 1 }));
  f.db.prepare('INSERT INTO opening_drafts (owner,id,version,body,sources,candidate,last_request) VALUES (?,?,?,?,?,?,?)')
   .run(f.context.owner, oldId, 1, JSON.stringify(body), JSON.stringify({ ...sources, scenes: oldScenes }), '{"preview":{"issues":[]}}', '{}');
  body.city.places[0].name = '原本的家';
  const ready = await f.apiRequest('/api/opening-drafts', { id: oldId, version: 1, body });
  assert.equal(ready.status, 200, JSON.stringify(ready.body));
  const saved = await f.apiRequest('/api/saves', { id: crypto.randomUUID(), draftId: oldId, draftVersion: ready.body.draft.version });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  await f.openWith('街角咖啡館', '新開的店');
  const world = (await f.worldRequest(undefined, saved.body.save.id)).body.world;
  for (const place of body.city.places) assert.deepEqual(f.placeIn(world, place.name).objects, []);
 } finally { f.close(); }
});

test('開局時把場所的進入限制改為公開，城市裡每位人物都可以進入', async () => {
 const f = await builtInSceneFixture();
 try {
  const world = await f.open(await apartmentCity(f, { entryRule: 'public' }));
  const flat = f.placeIn(world, '小林的套房');
  for (const name of ['小林', '阿美']) assert.deepEqual(f.mayEnter(world, name, flat), [true, true, true], name);
 } finally { f.close(); }
});

test('開局時填了不存在的進入限制會被拒絕並說明原因', async () => {
 const f = await builtInSceneFixture();
 try {
  const city = await apartmentCity(f, { entryRule: 'everyone' });
  const { operationScope } = (await f.apiRequest('/api/opening-drafts')).body;
  const saved = await f.apiRequest('/api/opening-drafts', { id: crypto.randomUUID(), version: 0, operationScope, body: { name: '套房', step: 4, description: '', city } });
  assert.equal(saved.status, 400, JSON.stringify(saved.body));
  assert.match(saved.body.error, /進入限制/);
 } finally { f.close(); }
});

test('使用者自建的場景範本不受影響：內容與版本和之前相同', async () => {
 const f = await builtInSceneFixture();
 try {
  // 之前就存在資料庫裡的自建範本（沒有進入限制欄位的舊內容）。
  const old = { name: '我的工作室', note: '靠窗', rooms: [{ id: 'desk', name: '工作桌' }], connections: [], objects: [{ id: 'stool', name: '高腳椅', roomId: 'desk', state: {} }] };
  const oldId = crypto.randomUUID();
  f.db.prepare('INSERT INTO scene_templates (owner, id, version, body) VALUES (?, ?, ?, ?)').run(f.context.owner, oldId, 3, JSON.stringify(old));
  // 現在新存的自建範本，名稱與內建範本相同也不會被混淆。
  const mine = { name: '公寓套房', note: '', rooms: [{ id: 'only', name: '客房' }], connections: [], objects: [] };
  const created = await f.post(f.routes.scenes, { id: crypto.randomUUID(), version: 0, ...mine }, '/api/scene-templates');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const own = (await f.library()).scenes.filter(scene => !scene.shared);
  assert.deepEqual(own.find(scene => scene.id === oldId), { ...old, id: oldId, version: 3, shared: false });
  assert.deepEqual(own.find(scene => scene.id === created.body.template.id), { ...mine, id: created.body.template.id, version: 1, shared: false });
  assert.equal(own.length, 2);
  assert.equal(f.db.prepare('SELECT body FROM scene_templates WHERE id = ?').get(oldId).body, JSON.stringify(old));
 } finally { f.close(); }
});
