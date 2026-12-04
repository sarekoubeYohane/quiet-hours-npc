/* eslint-disable @typescript-eslint/no-require-imports */
// #439：俯視圖上的物件。物件格子與「誰持有哪些物件」由場所配置的純投影決定，畫面只負責畫出來。
// 拿起、消耗、新產生在這裡以世界效果寫入世界後的狀態表示（holder、lifecycle、新增的物件），投影只讀世界狀態。
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const { mount } = require('./fixtures/place-view-mount.cjs');
const build = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));

const item = (id, label, region, extra = {}) => ({
  id, source: id, label, region, holder: null, owner: 'world', revision: 1, state: {}, lifecycle: 'active', kind: 'furnishing', knownTo: [], allowedTo: [], ...extra,
});
const person = (id, name, location, region) => ({ ...configuredWorld().characters[0], id, name, location, region });
const worldWithItems = () => ({
  ...configuredWorld(),
  objects: [
    item('studio:lamp', '檯燈', 'lobby', { state: { 電源: '關閉', 亮度: '低' } }),
    item('studio:sofa', '沙發', 'lobby'),
    item('studio:safe', '暗格', 'lobby', { hiddenAtOpening: true, state: { 鎖: '上鎖' } }),
    item('studio:desk', '書桌', 'loft'),
    item('annex:crate', '木箱', 'vault'),
  ],
});
const inside = (cell, room) => cell.x >= room.x && cell.x < room.x + room.w && cell.y >= room.y && cell.y < room.y + room.h;
const at = cell => cell.x + ',' + cell.y;
const ids = cells => cells.map(cell => cell.id).sort();
const unique = cells => new Set(cells.map(at)).size === cells.length;

test('every unheld, existing object sits on its own cell inside its room', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  const before = JSON.stringify(world);
  const layout = placeLayout(world, 'studio');
  assert.equal(JSON.stringify(world), before, 'the projection only reads the world');
  assert.deepEqual(layout.objects.map(cell => [cell.id, cell.roomId]).sort(),
    [['studio:desk', 'loft'], ['studio:lamp', 'lobby'], ['studio:safe', 'lobby'], ['studio:sofa', 'lobby']]);
  for (const cell of layout.objects) assert.ok(inside(cell, layout.rooms.find(room => room.id === cell.roomId)), cell.id + ' is inside ' + cell.roomId);
  assert.ok(unique([...layout.objects, ...layout.characters]), 'no object shares a cell with another object or with a person');
  assert.deepEqual(ids(placeLayout(world, 'annex').objects), ['annex:crate'], 'another place shows only its own objects');
  assert.deepEqual(layout.characters.map(cell => cell.holding), [[], []]);
});

test('a picked-up object leaves the floor and travels with its holder', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  assert.ok(ids(placeLayout(world, 'studio').objects).includes('studio:lamp'));
  Object.assign(world.objects[0], { holder: 'river', revision: 2 });
  const layout = placeLayout(world, 'studio');
  assert.deepEqual(ids(layout.objects), ['studio:desk', 'studio:safe', 'studio:sofa'], 'the held object no longer takes a cell');
  assert.deepEqual(layout.characters.find(cell => cell.id === 'river').holding, ['studio:lamp']);
  assert.deepEqual(layout.characters.find(cell => cell.id === 'cedar').holding, []);

  // 持有者走到另一個房間，物件跟著人，不留在原房間。
  world.characters[0].region = 'loft'; world.objects[0].region = 'loft';
  const moved = placeLayout(world, 'studio');
  assert.equal(moved.characters.find(cell => cell.id === 'river').roomId, 'loft');
  assert.deepEqual(moved.characters.find(cell => cell.id === 'river').holding, ['studio:lamp']);
  assert.ok(!ids(moved.objects).includes('studio:lamp'));

  // 放下後回到所在房間的地上。
  world.objects[0].holder = null;
  assert.equal(placeLayout(world, 'studio').objects.find(cell => cell.id === 'studio:lamp').roomId, 'loft');
});

test('consumed and destroyed objects are not laid out at all', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  world.objects.push(item('snack', '點心', 'lobby', { holder: 'river', kind: 'food' }));
  assert.deepEqual(placeLayout(world, 'studio').characters.find(cell => cell.id === 'river').holding, ['snack']);
  Object.assign(world.objects.find(object => object.id === 'snack'), { lifecycle: 'consumed', holder: null });
  Object.assign(world.objects.find(object => object.id === 'studio:sofa'), { lifecycle: 'destroyed', holder: null });
  const layout = placeLayout(world, 'studio');
  assert.deepEqual(ids(layout.objects), ['studio:desk', 'studio:lamp', 'studio:safe']);
  assert.deepEqual(layout.characters.map(cell => cell.holding), [[], []]);
});

test('an object made during play appears on a free cell of the room it is in', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  const before = placeLayout(world, 'studio');
  // 做出來的東西與分拆出來的部分：世界效果新增的物件，kind 不是 furnishing，id 也對不回範本。
  world.objects.push(item('made-1', '紙鶴', 'loft', { source: 'made', kind: 'craft', owner: 'cedar' }),
    item('part-1', '半塊蛋糕', 'lobby', { source: 'cake', kind: 'food', owner: 'river', quantity: { amount: 0.5, unit: 'item' } }));
  const layout = placeLayout(world, 'studio');
  const crane = layout.objects.find(cell => cell.id === 'made-1'), half = layout.objects.find(cell => cell.id === 'part-1');
  assert.equal(crane.roomId, 'loft'); assert.equal(half.roomId, 'lobby');
  for (const cell of [crane, half]) {
    assert.ok(inside(cell, layout.rooms.find(room => room.id === cell.roomId)));
    assert.ok(![...before.objects, ...before.characters].some(other => at(other) === at(cell)), cell.id + ' took a cell that was free');
  }
  for (const cell of before.objects) assert.equal(at(layout.objects.find(other => other.id === cell.id)), at(cell), cell.id + ' stayed where it was');
  assert.ok(unique([...layout.objects, ...layout.characters]));
});

test('hidden objects are laid out like any other: the same objects the list view shows', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  const layout = placeLayout(world, 'studio');
  for (const room of layout.rooms) {
    const listed = world.objects.filter(object => object.region === room.id && object.lifecycle === 'active' && object.holder === null).map(object => object.id).sort();
    assert.deepEqual(ids(layout.objects.filter(cell => cell.roomId === room.id)), listed, room.id);
  }
  assert.ok(ids(layout.objects).includes('studio:safe'), 'hiding is about what NPCs know, not what the observer sees');
});

test('object cells are fixed for a world state', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  world.objects[1].holder = 'cedar'; world.objects.push(item('pen', '筆', 'loft', { holder: 'cedar' }));
  const first = placeLayout(world, 'studio');
  assert.deepEqual(placeLayout(JSON.parse(JSON.stringify(world)), 'studio'), first, 'a reloaded copy lays out identically');
  assert.deepEqual(placeLayout({ ...world, characters: [...world.characters].reverse() }, 'studio'), first, 'the order characters are stored in moves nothing');
  assert.deepEqual(first.characters.find(cell => cell.id === 'cedar').holding, ['pen', 'studio:sofa']);
});

test('a few objects do not push people off the cells they stood on', () => {
  const { placeLayout } = build('place-layout');
  const bare = configuredWorld();
  const people = layout => layout.characters.map(({ id, x, y }) => [id, x, y]);
  assert.deepEqual(people(placeLayout(worldWithItems(), 'studio')), people(placeLayout(bare, 'studio')));
});

test('a room with more objects and people than cells grows; nothing overlaps or disappears', () => {
  const { placeLayout } = build('place-layout');
  const world = worldWithItems();
  for (let index = 0; index < 70; index++) world.objects.push(item('box-' + index, '箱子' + index, 'loft'));
  for (let index = 0; index < 20; index++) world.characters.push(person('guest-' + index, '客' + index, 'studio', 'loft'));
  const layout = placeLayout(world, 'studio');
  const loft = layout.rooms.find(room => room.id === 'loft'), lobby = layout.rooms.find(room => room.id === 'lobby');
  const things = layout.objects.filter(cell => cell.roomId === 'loft'), crowd = layout.characters.filter(cell => cell.roomId === 'loft');
  assert.equal(things.length, 71); assert.equal(crowd.length, 21);
  for (const cell of [...things, ...crowd]) assert.ok(inside(cell, loft));
  assert.ok(unique([...layout.objects, ...layout.characters]));
  assert.ok(loft.w * loft.h >= 92);
  assert.ok(!(lobby.x < loft.x + loft.w && loft.x < lobby.x + lobby.w && lobby.y < loft.y + loft.h && loft.y < lobby.y + lobby.h), 'the grown room still does not overlap its neighbour');
  assert.ok(loft.y + loft.h <= layout.rows && loft.x + loft.w <= layout.cols);
});

const view = label => [...document.querySelectorAll('[aria-label="場所檢視方式"] button')].find(button => button.textContent === label);
const pixels = value => Number(String(value).replace('px', ''));
const drawn = () => [...document.querySelectorAll('[data-place-map] [data-object-id]')];
const drawnItem = id => drawn().find(node => node.getAttribute('data-object-id') === id);

test('the top-down view draws floor objects as placeholders on their cells, with name and state', async () => {
  const { placeLayout, cellBox } = build('place-layout');
  const ui = await mount();
  try {
    const world = worldWithItems();
    await ui.render(world);
    const layout = placeLayout(world, 'studio');
    assert.deepEqual(drawn().map(node => node.getAttribute('data-object-id')).sort(), ids(layout.objects));
    for (const cell of layout.objects) {
      const node = drawnItem(cell.id), box = cellBox(cell);
      assert.deepEqual([node.getAttribute('data-cell-x'), node.getAttribute('data-cell-y')], [String(cell.x), String(cell.y)]);
      assert.deepEqual([pixels(node.style.left), pixels(node.style.top), pixels(node.style.width), pixels(node.style.height)], [box.left, box.top, box.width, box.height]);
      assert.equal(node.querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');
      assert.equal(node.querySelector('img'), null, 'no pre-made artwork is used');
      assert.equal(node.getAttribute('data-held-by'), null);
    }
    // 物件狀態在圖上讀得到，點一下可以固定顯示說明框。
    const lamp = drawnItem('studio:lamp');
    assert.match(lamp.textContent, /檯燈/); assert.match(lamp.textContent, /電源：關閉/); assert.match(lamp.textContent, /亮度：低/);
    assert.equal(lamp.getAttribute('aria-expanded'), 'false');
    await ui.React.act(async () => lamp.click());
    assert.equal(drawnItem('studio:lamp').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(ui.selected, [], 'opening an object does not select a character');
  } finally { await ui.close(); }
});

test('both views show the same objects and states, hidden ones included', async () => {
  const ui = await mount();
  try {
    await ui.render(worldWithItems());
    // 每個物件一列：名稱加上「 · 狀態：值」，兩種檢視用同一種寫法。
    const onMap = Object.fromEntries([...document.querySelectorAll('[data-place-map] [data-room-id]')].map(room => [room.getAttribute('aria-label'), []]));
    const roomName = { lobby: '接待室', loft: '閣樓' };
    const layout = build('place-layout').placeLayout(worldWithItems(), 'studio');
    for (const cell of layout.objects) onMap[roomName[cell.roomId]].push(drawnItem(cell.id).querySelector('.place-item-tip').textContent);
    await ui.React.act(async () => view('清單').click());
    const onList = Object.fromEntries([...document.querySelectorAll('[aria-label="場所文字物件"] section')].map(room =>
      [room.getAttribute('aria-label'), [...room.querySelectorAll('li')].map(row => row.textContent)]));
    for (const room of Object.keys(onList)) assert.deepEqual([...onMap[room]].sort(), [...onList[room]].sort(), room);
    assert.ok(onList['接待室'].includes('暗格 · 鎖：上鎖'), 'the hidden object is listed');
    assert.ok(onList['接待室'].includes('檯燈 · 電源：關閉 · 亮度：低'));
  } finally { await ui.close(); }
});

test('picked up, consumed and newly made objects follow the world state on the map', async () => {
  const { placeLayout } = build('place-layout');
  const ui = await mount();
  try {
    const world = worldWithItems();
    await ui.render(world);
    const river = placeLayout(world, 'studio').characters.find(cell => cell.id === 'river');

    Object.assign(world.objects[0], { holder: 'river', revision: 2 });
    await ui.render(world);
    const held = drawnItem('studio:lamp');
    assert.equal(held.getAttribute('data-held-by'), 'river');
    assert.equal(held.getAttribute('data-cell-x'), null, 'a held object has no cell of its own');
    const carrier = held.closest('[data-held-items]');
    assert.equal(carrier.getAttribute('data-held-items'), 'river');
    assert.deepEqual([pixels(carrier.style.left), pixels(carrier.style.top)], [pixels(document.querySelector('[data-place-map] [data-character-id="river"]').style.left),
      pixels(document.querySelector('[data-place-map] [data-character-id="river"]').style.top)], 'it is drawn on the holder');
    assert.equal(river.x * build('place-layout').tileSize, pixels(carrier.style.left));
    assert.match(held.textContent, /檯燈 · 電源：關閉 · 亮度：低 · 由澄持有/);
    assert.equal(held.querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');

    Object.assign(world.objects[0], { lifecycle: 'consumed', holder: null });
    await ui.render(world);
    assert.equal(drawnItem('studio:lamp'), undefined, 'a consumed object is gone from the map');
    assert.equal(document.querySelector('[data-held-items]'), null);

    world.objects.push(item('made-1', '紙鶴', 'loft', { source: 'made', kind: 'craft', owner: 'cedar', state: { 狀態: '剛摺好' } }));
    await ui.render(world);
    const crane = drawnItem('made-1'), cell = placeLayout(world, 'studio').objects.find(entry => entry.id === 'made-1');
    assert.equal(cell.roomId, 'loft');
    assert.deepEqual([crane.getAttribute('data-cell-x'), crane.getAttribute('data-cell-y')], [String(cell.x), String(cell.y)]);
    assert.equal(crane.querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');
    assert.match(crane.textContent, /紙鶴 · 狀態：剛摺好/);
  } finally { await ui.close(); }
});

test('reloading the observation page keeps every object where it was', async () => {
  const ui = await mount();
  try {
    const world = worldWithItems();
    world.objects[1].holder = 'cedar';
    await ui.render(world);
    const places = () => drawn().map(node => [node.getAttribute('data-object-id'), node.style.left, node.style.top, node.getAttribute('data-held-by')]);
    const before = places();
    assert.equal(before.length, 4);
    await ui.render(JSON.parse(JSON.stringify(world)));
    assert.deepEqual(places(), before);
  } finally { await ui.close(); }
});
