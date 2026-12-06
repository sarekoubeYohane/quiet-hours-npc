/* eslint-disable @typescript-eslint/no-require-imports */
// #438：場所的俯視圖像呈現（主幹）。配置由純投影決定，畫面只負責把格子畫出來。
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const build = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));

const person = (id, name, location, region) => ({ ...configuredWorld().characters[0], id, name, location, region });
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (cell, room) => cell.x >= room.x && cell.x < room.x + room.w && cell.y >= room.y && cell.y < room.y + room.h;

function connectedWorld(ids, pairs) {
  const world = structuredClone(configuredWorld());
  world.configuration.regions = [...ids.map(id => ({ id, name: id, location: 'studio' })), { id: 'outside', name: '別館', location: 'annex' }];
  world.configuration.doors = pairs.map(([a, b]) => ({ id: a + '-' + b, name: a + '到' + b, regions: [a, b] }));
  return world;
}

test('connected rooms are placed beside their neighbours even when stored apart', () => {
  const { placeLayout } = build('place-layout');
  const world = connectedWorld(['a', 'c', 'd', 'b'], [['a', 'b'], ['b', 'c'], ['c', 'd'], ['a', 'outside']]);
  const layout = placeLayout(world, 'studio');
  assert.deepEqual(layout.connections.map(link => [link.id, link.kind]), [['a-b', 'door'], ['b-c', 'door'], ['c-d', 'door']]);
  assert.deepEqual(placeLayout(structuredClone(world), 'studio'), layout);
  for (const [index, room] of layout.rooms.entries()) assert.ok(layout.rooms.slice(index + 1).every(other => !overlaps(room, other)));
});

test('a connected pair shares a wall, and its door follows the live state', () => {
  const { placeLayout } = build('place-layout');
  const world = structuredClone(configuredWorld());
  const read = () => placeLayout(world, 'studio');
  const [a, b] = read().rooms;
  const [door] = read().connections;
  assert.deepEqual([door.kind, door.name, door.state], ['door', '閣樓門', 'closed']);
  const onWall = (p, room) => (p.x === room.x || p.x === room.x + room.w) && p.y > room.y && p.y < room.y + room.h
    || (p.y === room.y || p.y === room.y + room.h) && p.x > room.x && p.x < room.x + room.w;
  assert.ok(onWall(door.at, a) && onWall(door.at, b));
  world.scene.doors['loft-door'] = 'open';
  assert.equal(read().connections[0].state, 'open');
  world.configuration.doors = [];
  assert.deepEqual(read().connections, [], 'adjacency alone never creates a door');
  world.configuration.blockedRoomConnections = [['loft', 'lobby']];
  assert.equal(read().connections[0].state, 'blocked', 'a blocked connection has no live door id');
});

test('a dense network shows distant connections as paths between room edges in every live state', () => {
  const { placeLayout } = build('place-layout');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const pairs = ids.flatMap((a, index) => ids.slice(index + 1).map(b => [a, b]));
  const world = connectedWorld(ids, pairs);
  const read = () => placeLayout(world, 'studio');
  const layout = read();
  assert.equal(layout.connections.length, pairs.length);
  const path = layout.connections.find(link => link.kind === 'path');
  assert.ok(path, 'six mutually connected rooms cannot all share walls');
  const onBoundary = (point, room) => point.x >= room.x && point.x <= room.x + room.w && point.y >= room.y && point.y <= room.y + room.h
    && (point.x === room.x || point.x === room.x + room.w || point.y === room.y || point.y === room.y + room.h);
  const [a, b] = path.regions.map(id => layout.rooms.find(room => room.id === id));
  assert.ok(onBoundary(path.points[0], a) && onBoundary(path.points.at(-1), b));
  assert.ok(path.points.length >= 2 && path.state === 'open');
  world.scene.doors[path.id] = 'closed';
  assert.equal(read().connections.find(link => link.id === path.id).state, 'closed');
  world.configuration.doors = world.configuration.doors.filter(door => door.id !== path.id);
  world.configuration.blockedRoomConnections = [path.regions];
  const blocked = read().connections.find(link => link.state === 'blocked');
  assert.equal(blocked.kind, 'path');
  assert.deepEqual(blocked.points, path.points);
});

test('every room of the place is laid out without overlap, from the world alone', () => {
  const { placeLayout } = build('place-layout');
  const world = configuredWorld();
  const before = JSON.stringify(world);
  const layout = placeLayout(world, 'studio');
  assert.equal(JSON.stringify(world), before, 'the projection only reads the world');
  assert.deepEqual(layout.rooms.map(room => [room.id, room.name]), [['lobby', '接待室'], ['loft', '閣樓']]);
  for (const room of layout.rooms) assert.ok(room.w > 0 && room.h > 0 && room.x >= 0 && room.y >= 0);
  assert.ok(!overlaps(layout.rooms[0], layout.rooms[1]), 'rooms never overlap');
  for (const room of layout.rooms) assert.ok(room.x + room.w <= layout.cols && room.y + room.h <= layout.rows, 'rooms fit the reported grid');
  assert.deepEqual(placeLayout(world, 'annex').rooms.map(room => room.id), ['vault']);
  assert.deepEqual(placeLayout(world, 'nowhere'), { cols: 0, rows: 0, rooms: [], characters: [], objects: [], connections: [] });
});

test('the same world state always gives the same layout', () => {
  const { placeLayout } = build('place-layout');
  const world = configuredWorld();
  world.characters.push(person('ash', '梣', 'studio', 'lobby'), person('birch', '樺', 'studio', 'lobby'));
  const first = placeLayout(world, 'studio');
  assert.deepEqual(placeLayout(JSON.parse(JSON.stringify(world)), 'studio'), first, 'a reloaded copy lays out identically');
  const shuffled = { ...world, characters: [...world.characters].reverse() };
  assert.deepEqual(placeLayout(shuffled, 'studio'), first, 'the order characters are stored in does not move anyone');
});

test('each character stands on a cell of the room they are in, one per cell', () => {
  const { placeLayout } = build('place-layout');
  const world = configuredWorld();
  world.characters.push(person('ash', '梣', 'studio', 'lobby'), person('birch', '樺', 'studio', 'lobby'), person('elm', '榆', 'annex', 'vault'));
  const layout = placeLayout(world, 'studio');
  const room = id => layout.rooms.find(item => item.id === id);
  assert.deepEqual(layout.characters.map(item => [item.id, item.roomId]).sort(),
    [['ash', 'lobby'], ['birch', 'lobby'], ['cedar', 'loft'], ['river', 'lobby']]);
  for (const cell of layout.characters) assert.ok(inside(cell, room(cell.roomId)), cell.id + ' stands inside ' + cell.roomId);
  assert.equal(new Set(layout.characters.map(cell => cell.x + ',' + cell.y)).size, layout.characters.length, 'nobody shares a cell');
});

test('standing positions leave back walls, room names and thresholds clear while interior floor cells are available', () => {
  const { placeLayout, standingCells } = build('place-layout');
  const world = configuredWorld();
  for (const id of ['a', 'b', 'c']) world.characters.push(person(id, id, 'studio', 'lobby'));
  const layout = placeLayout(world, 'studio');
  for (const cell of layout.characters) {
    const room = layout.rooms.find(entry => entry.id === cell.roomId);
    assert.ok(cell.y >= room.y + 2 && cell.y < room.y + room.h - 1, cell.id);
    assert.ok(cell.x > room.x && cell.x < room.x + room.w - 1, cell.id);
  }
  const tinyRoom = { x: 7, y: 3, w: 2, h: 2 };
  const tiny = standingCells(tinyRoom);
  assert.equal(tiny.length, 4);
  assert.ok(tiny.every(cell => inside(cell, tinyRoom)));
  assert.equal(tiny[0].y, tinyRoom.y + 1);
  const lawn = { x: 0, y: 0, w: 6, h: 5, outdoor: true };
  assert.deepEqual(standingCells(lawn)[0], { x: 1, y: 1 });
  const room = { ...lawn, id: 'room', outdoor: false };
  const fridge = { x: 1, y: 2, w: 1, h: 1, blocking: true, roomId: room.id };
  assert.deepEqual(standingCells(room)[0], { x: 1, y: 3 });
  const positions = standingCells(room, [fridge]);
  assert.deepEqual(positions[0], { x: 3, y: 3 }, 'leave the space in front of the fridge clear');
  assert.ok(positions.some(cell => cell.x === 1 && cell.y === 3), 'a crowd can still use this cell');
});

test('a crowded room grows instead of stacking or dropping people', () => {
  const { placeLayout } = build('place-layout');
  const world = configuredWorld();
  for (let index = 0; index < 60; index++) world.characters.push(person('extra-' + index, '客' + index, 'studio', 'loft'));
  const layout = placeLayout(world, 'studio');
  const loft = layout.rooms.find(room => room.id === 'loft');
  const crowd = layout.characters.filter(cell => cell.roomId === 'loft');
  assert.equal(crowd.length, 61);
  assert.equal(new Set(crowd.map(cell => cell.x + ',' + cell.y)).size, 61);
  for (const cell of crowd) assert.ok(inside(cell, loft));
  assert.ok(!overlaps(layout.rooms[0], layout.rooms[1]));
});

test('people on the road are not drawn in a room, and a missing room falls back to the entrance', () => {
  const { placeLayout } = build('place-layout');
  const world = configuredWorld();
  world.characters[1].plan = { journey: { location: 'annex', region: 'vault' } };
  world.characters.push(person('ash', '梣', 'studio', undefined), person('birch', '樺', 'studio', 'vault'));
  const layout = placeLayout(world, 'studio');
  assert.deepEqual(layout.characters.map(cell => [cell.id, cell.roomId]).sort(), [['ash', 'lobby'], ['birch', 'lobby'], ['river', 'lobby']]);
});

test('grid cells turn into screen boxes in one place', () => {
  const { cellBox, tileSize } = build('place-layout');
  assert.ok(Number.isInteger(tileSize) && tileSize > 0);
  assert.deepEqual(cellBox({ x: 2, y: 3, w: 4, h: 5 }), { left: 2 * tileSize, top: 3 * tileSize, width: 4 * tileSize, height: 5 * tileSize });
  assert.deepEqual(cellBox({ x: 1, y: 0 }), { left: tileSize, top: 0, width: tileSize, height: tileSize });
});

const { mount } = require('./fixtures/place-view-mount.cjs');
const view = label => [...document.querySelectorAll('[aria-label="場所檢視方式"] button')].find(button => button.textContent === label);
const pixels = value => Number(String(value).replace('px', ''));

test('shared walls have a one-tile doorway cut into each side, with continuous floor underneath', async () => {
  const ui = await mount();
  try {
    const world = connectedWorld(['a', 'b', 'c'], [['a', 'b'], ['a', 'c']]);
    await ui.render(world);
    const { placeLayout, tileSize } = build('place-layout');
    const layout = placeLayout(world, 'studio');
    assert.deepEqual(layout.connections.map(link => link.axis).sort(), ['horizontal', 'vertical']);
    for (const link of layout.connections) {
      for (const id of link.regions) {
        const room = layout.rooms.find(entry => entry.id === id);
        const roomNode = document.querySelector('[data-place-map] [data-room-id="' + id + '"]');
        const mask = roomNode.querySelector('.place-room-walls').style.mask;
        const x = (link.at.x - room.x) * tileSize, y = (link.at.y - room.y) * tileSize;
        const opening = link.axis === 'vertical' ? `${x - 12}px ${y - tileSize / 2}px / 24px ${tileSize}px`
          : `${x - tileSize / 2}px ${y - 8}px / ${tileSize}px ${tileSize}px`;
        assert.ok(mask.includes(opening), link.id + ' cut in ' + id);
        assert.equal(roomNode.style.mask, '', 'the floor fills the doorway');
      }
    }
  } finally { await ui.close(); }
});

test('a top-left doorway leaves room for the name and overlapping door apertures combine at the corner', async t => {
  const ui = await mount();
  try {
    const ids = ['center', 'north', 'west'].map(code => 'studio:room:' + code);
    const world = connectedWorld(ids, [[ids[0], ids[1]], [ids[0], ids[2]]]);
    world.configuration.regions[0].name = '客廳';
    world.configuration.sceneSources = { studio: { id: 'corner-doors', shared: false } };
    const template = { id: 'corner-doors', shared: false, objects: [], presentation: { rooms: {
      center: { origin: { x: 2, y: 2 }, size: { w: 3, h: 3 } },
      north: { origin: { x: 0, y: 0 }, size: { w: 3, h: 2 } },
      west: { origin: { x: 0, y: 2 }, size: { w: 2, h: 2 } },
    } } };
    t.mock.method(globalThis, 'fetch', async () => Response.json({ accountScope: 'account-operations:test', templates: [template] }));
    await ui.render(world, 'test');
    const center = document.querySelector('[data-room-id="' + ids[0] + '"]');
    const name = center.querySelector('.place-room-name');
    assert.ok(parseFloat(name.style.left) >= 48, 'the north door spans the first tile');
    assert.ok(parseFloat(name.style.left) + parseFloat(name.style.maxWidth) <= 144);
    const mask = center.querySelector('.place-room-walls').style.mask;
    assert.match(mask, /100% 100% no-repeat subtract/);
    assert.match(mask, /0px -8px \/ 48px 48px no-repeat add/);
    assert.match(mask, /-12px 24px \/ 24px 48px no-repeat add/);
  } finally { await ui.close(); }
});

test('the map names each door or path and changes its appearance with the world', async () => {
  const ui = await mount();
  try {
    const world = connectedWorld(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]);
    const read = label => document.querySelector('[data-place-map] [role="img"][aria-label="' + label + '"]');
    await ui.render(world);
    assert.ok(read('a到b · 門 · 開啟'));
    world.scene.doors['a-b'] = 'closed';
    await ui.render(world);
    assert.ok(read('a到b · 門 · 關閉'));
    assert.equal(read('a到b · 門 · 開啟'), null);
    const path = build('place-layout').placeLayout(world, 'studio').connections.find(link => link.kind === 'path');
    assert.ok(read(path.name + ' · 小路 · 開啟'));
    world.configuration.doors = world.configuration.doors.filter(door => door.id !== path.id);
    world.configuration.blockedRoomConnections = [path.regions];
    await ui.render(world);
    assert.ok(read(path.regions.join(' ↔ ') + ' · 小路 · 堵住'));
    await ui.React.act(async () => view('清單').click());
    assert.match(document.querySelector('[aria-label="目前觀看場所"]').textContent, /a到b：關閉/);
  } finally { await ui.close(); }
});

test('the observation page draws the place top-down, and can switch back to the list', async () => {
  const { placeLayout, cellBox } = build('place-layout');
  const ui = await mount();
  try {
    const world = configuredWorld();
    await ui.render(world);
    const scene = document.querySelector('[aria-label="目前觀看場所"]');
    const map = scene.querySelector('[data-place-map]');
    assert.ok(map, 'the place is drawn top-down by default');
    assert.equal(scene.querySelector('[aria-label="場所文字物件"]'), null);
    assert.equal(view('俯視圖').getAttribute('aria-pressed'), 'true');

    const layout = placeLayout(world, 'studio');
    assert.deepEqual([...map.querySelectorAll('[data-room-id]')].map(room => [room.getAttribute('data-room-id'), room.getAttribute('aria-label')]),
      [['lobby', '接待室'], ['loft', '閣樓']]);
    for (const room of layout.rooms) {
      const style = map.querySelector('[data-room-id="' + room.id + '"]').style, box = cellBox(room);
      assert.deepEqual([pixels(style.left), pixels(style.top), pixels(style.width), pixels(style.height)], [box.left, box.top, box.width, box.height]);
    }
    for (const cell of layout.characters) {
      const button = map.querySelector('[data-character-id="' + cell.id + '"]');
      assert.deepEqual([button.getAttribute('data-cell-x'), button.getAttribute('data-cell-y')], [String(cell.x), String(cell.y)]);
      assert.equal(pixels(button.style.left), cellBox(cell).left);
    }

    // No artwork exists for these two, so each is a figure in their own colour marked with the first character of the name.
    const river = map.querySelector('[data-character-id="river"]');
    assert.equal(river.querySelector('img'), null);
    assert.equal(river.querySelector('.pixel-sprite-fallback').textContent, '澄');
    assert.equal(river.style.getPropertyValue('--character-color'), '#abcdab');
    assert.match(river.textContent, /澄.*接待室/);

    await ui.React.act(async () => map.querySelector('[data-character-id="cedar"]').click());
    assert.deepEqual(ui.selected, ['cedar']);
    await ui.render(world);
    assert.equal(document.querySelector('[data-place-map] [data-character-id="cedar"]').getAttribute('aria-pressed'), 'true');

    await ui.React.act(async () => view('清單').click());
    const list = document.querySelector('[aria-label="目前觀看場所"] [aria-label="場所文字物件"]');
    assert.ok(list, 'the text list is still available');
    assert.equal(document.querySelector('[data-place-map]'), null);
    assert.deepEqual([...list.querySelectorAll('section')].map(room => room.getAttribute('aria-label')), ['接待室', '閣樓']);
    assert.match(list.textContent, /澄/);
    assert.match(document.querySelector('[aria-label="目前觀看場所"]').textContent, /閣樓門：關閉/);

    await ui.React.act(async () => view('俯視圖').click());
    assert.ok(document.querySelector('[data-place-map]'));
  } finally { await ui.close(); }
});

test('a character with artwork is drawn with it, and reloading keeps everyone in place', async () => {
  const ui = await mount();
  try {
    const world = configuredWorld();
    world.characters[0] = { ...world.characters[0], id: 'cass' };
    await ui.render(world);
    const places = () => [...document.querySelectorAll('[data-place-map] [data-character-id]')].map(button =>
      [button.getAttribute('data-character-id'), button.style.left, button.style.top]);
    const before = places();
    assert.match(document.querySelector('[data-place-map] [data-character-id="cass"] img').getAttribute('src'), /\/characters\/cass\//);
    await ui.render(JSON.parse(JSON.stringify(world)));
    assert.deepEqual(places(), before);
  } finally { await ui.close(); }
});

test('a legacy world without a city still shows the fixed base map', async () => {
  const ui = await mount();
  try {
    const world = configuredWorld();
    delete world.configuration;
    world.characters = [{ ...world.characters[0], id: 'kris', location: 'kris-home', region: 'kris-home-main' }];
    world.scene = { doors: { 'cafe-door': 'open' }, noise: {}, occluded: [] };
    await ui.render(world);
    assert.ok(document.querySelector('.pixel-scene img.pixel-map'));
    assert.equal(document.querySelector('[data-place-map]'), null);
    assert.equal(document.querySelector('[aria-label="場所檢視方式"]'), null);
  } finally { await ui.close(); }
});

test('overview centers and fits both wide and tall places, including on a narrow phone', () => {
  const { fitMap } = build('map-camera');
  for (const [width, height, viewportWidth, viewportHeight] of [[1200, 400, 220, 350], [300, 1400, 500, 250], [100, 80, 700, 400]]) {
    const camera = fitMap({ width, height }, { width: viewportWidth, height: viewportHeight });
    assert.ok(camera.scale > 0 && camera.scale <= 1);
    assert.ok(camera.x >= 0 && camera.y >= 0);
    assert.ok(camera.x + width * camera.scale <= viewportWidth + 0.01);
    assert.ok(camera.y + height * camera.scale <= viewportHeight + 0.01);
    assert.ok(Math.abs(2 * camera.x + width * camera.scale - viewportWidth) < 0.01);
    assert.ok(Math.abs(2 * camera.y + height * camera.scale - viewportHeight) < 0.01);
  }
});
