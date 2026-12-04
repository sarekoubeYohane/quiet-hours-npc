/* eslint-disable @typescript-eslint/no-require-imports */
// #438：場所的俯視圖像呈現（主幹）。配置由純投影決定，畫面只負責把格子畫出來。
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { writeFile } = require('node:fs/promises');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const build = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));

const person = (id, name, location, region) => ({ ...configuredWorld().characters[0], id, name, location, region });
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (cell, room) => cell.x >= room.x && cell.x < room.x + room.w && cell.y >= room.y && cell.y < room.y + room.h;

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
  assert.deepEqual(placeLayout(world, 'nowhere'), { cols: 0, rows: 0, rooms: [], characters: [] });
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

async function mount() {
  const { Window } = await import('happy-dom');
  const window = new Window({ url: 'https://test.invalid' });
  for (const name of [...Object.getOwnPropertyNames(window).filter(name => /^(HTML|SVG|Event|CustomEvent|ShadowRoot)/.test(name)), 'window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'DocumentFragment',
    'MutationObserver', 'ResizeObserver', 'getComputedStyle', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    Object.defineProperty(globalThis, name, { configurable: true, value: typeof window[name] === 'function' && ['getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'].includes(name)
      ? window[name].bind(window) : window[name] });
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
  const { outputFiles } = await esbuild.build({
    entryPoints: ['components/pixel-world.tsx'], bundle: true, write: false, platform: 'node', format: 'cjs',
    jsx: 'automatic', alias: { '@': process.cwd() }, external: ['react', 'react/*', 'react-dom', 'react-dom/*'],
  });
  const code = outputFiles[0].text.replace(/require\("(react(?:-dom)?(?:\/[^" ]+)?)"\)/g, (_, name) => 'require(' + JSON.stringify(require.resolve(name)) + ')');
  const output = path.join(process.env.QUIET_HOURS_TEST_BUILD, 'place-view-app.cjs');
  await writeFile(output, code);
  const PixelWorld = require(output).default;
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const selected = [];
  return {
    React, selected,
    render: world => React.act(async () => root.render(React.createElement(PixelWorld, {
      world, selected: selected.at(-1) || '', onSelect: id => selected.push(id), onPlayingChange() {},
    }))),
    close: async () => { await React.act(async () => root.unmount()); await window.happyDOM.close(); },
  };
}
const view = label => [...document.querySelectorAll('[aria-label="場所檢視方式"] button')].find(button => button.textContent === label);
const pixels = value => Number(String(value).replace('px', ''));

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
