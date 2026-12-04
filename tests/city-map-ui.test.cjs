/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const build = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));

function travelingWorld() {
  const world = structuredClone(configuredWorld());
  world.configuration.locations.push({ id: 'garden', name: '小花園' });
  world.configuration.walks = [
    { locations: ['annex', 'studio'], minutes: 12 },
    { locations: ['annex', 'garden'], minutes: null },
  ];
  world.characters[1].plan = { journey: { location: 'annex', region: 'vault' } };
  return world;
}

test('城市簡圖只連接可步行的場所，途中人物在正確道路，在場人物留在節點', () => {
  const world = travelingWorld();
  const before = structuredClone(world);
  const { cityMapLayout } = build('city-map-layout');
  const map = cityMapLayout(world);
  assert.deepEqual(map.nodes.map(node => [node.name, node.people.map(person => person.name)]), [
    ['河畔工作室', ['澄']], ['保密別館', []], ['小花園', []],
  ]);
  assert.deepEqual(map.roads.map(road => [road.from.id, road.to.id, road.minutes, road.travelers.map(person => person.name)]),
    [['annex', 'studio', 12, ['杉']]]);
  assert.deepEqual(world, before);
  assert.deepEqual(cityMapLayout(JSON.parse(JSON.stringify(world))), map);
  for (const [i, a] of map.nodes.entries()) for (const b of map.nodes.slice(i + 1)) {
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  }
});

test('單一場所與缺少出發地的舊旅程仍有穩定、可辨識的位置', () => {
  const { cityMapLayout } = build('city-map-layout');
  const world = travelingWorld();
  world.configuration.locations = world.configuration.locations.filter(node => node.id === 'annex');
  delete world.configuration.walks;
  const map = cityMapLayout(world);
  assert.equal(map.nodes.length, 1);
  assert.equal(map.roads.length, 0);
  assert.deepEqual(map.unlocated, [{ id: 'cedar', name: '杉', destination: '保密別館' }]);
});

test('有指定格子的場所依其方位排列，未拖過的場所自動避開，道路仍保留原分鐘與旅客', () => {
  const { cityMapLayout } = build('city-map-layout');
  const world = travelingWorld();
  const map = cityMapLayout(world, [{ placeId: 'studio', x: 1, y: 1 }, { placeId: 'annex', x: 0, y: 1 }]);
  const [studio, annex, garden] = map.nodes;
  assert.ok(annex.x + annex.width <= studio.x);
  assert.equal(studio.y, annex.y);
  assert.ok(garden.y >= studio.y + studio.height);
  assert.equal(map.roads[0].minutes, 12);
  assert.equal(map.roads[0].travelers[0].id, 'cedar');
});

test('點城市節點切換俯視圖，旅客可選取，切成文字檢視後仍能選場所和讀到途中人物', async () => {
  const ui = await require('./fixtures/place-view-mount.cjs').mount();
  const label = name => document.querySelector('[aria-label="' + name + '"]');
  try {
    await ui.render(travelingWorld());
    const city = label('城市簡圖');
    assert.ok(city);
    const destination = label('觀看保密別館');
    await ui.React.act(async () => destination.click());
    assert.equal(destination.getAttribute('aria-current'), 'location');
    assert.equal(label('目前觀看場所').querySelector('h2').textContent, '保密別館');
    assert.ok(label('目前觀看場所').querySelector('[data-place-map]'));
    assert.equal(label('移動途中'), null);
    const road = label('保密別館 ↔ 河畔工作室');
    assert.match(road.textContent, /12 分鐘/);
    await ui.React.act(async () => road.querySelector('button').click());
    assert.deepEqual(ui.selected, ['cedar']);
    await ui.React.act(async () => [...label('場所檢視方式').querySelectorAll('button')].find(btn => btn.textContent === '清單').click());
    assert.match(label('移動途中').textContent, /杉.*前往保密別館/);
    await ui.React.act(async () => label('觀看河畔工作室').click());
    assert.equal(label('目前觀看場所').querySelector('h2').textContent, '河畔工作室');
  } finally { await ui.close(); }
});
