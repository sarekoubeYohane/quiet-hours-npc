/* eslint-disable @typescript-eslint/no-require-imports */
// 從內建範本建立世界，驗證俯視圖的地板、牆、家具、狀態切換與佔格。
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { readFileSync, readdirSync } = require('node:fs');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const { mount } = require('./fixtures/place-view-mount.cjs');
const load = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));
const manifest = require('../public/scene-assets/manifest.json');

const batch = '/scene-assets/batch-1/';
const homeBatch = '/scene-assets/batch-2/';
const sofaBack = '/scene-assets/variants/sofa_back.png';
// 套房使用第一批地板、牆和家具，以及第二批的四張縮小重製家具。
const furniture = {
  'single-bed': { src: batch + 'bed_single.png', w: 1, h: 2, blocking: true },
  desk: { src: batch + 'desk.png', w: 2, h: 1, blocking: true },
  chair: { src: homeBatch + 'chair.png', w: 1, h: 1, blocking: false },
  wardrobe: { src: batch + 'wardrobe.png', w: 1, h: 1, blocking: true },
  'mini-fridge': { src: homeBatch + 'fridge_small.png', w: 1, h: 1, blocking: true },
  'desk-lamp': { src: batch + 'lamp_off.png', w: 1, h: 1, blocking: true },
  toilet: { src: homeBatch + 'toilet.png', w: 1, h: 1, blocking: true },
  washbasin: { src: homeBatch + 'sink.png', w: 1, h: 1, blocking: true },
  shower: { src: batch + 'shower.png', w: 1, h: 1, blocking: true },
};

let opened;
// 經場景庫的內建範本、開局草稿與存檔 route 建立世界再讀回，物件與房間的代號都是正式流程產生的。
async function apartmentWorld() {
  if (!opened) {
    load('store').install(load('world').seedWorld());
    const scene = load('built-in-scenes').builtInSceneTemplates.find(template => template.name === '公寓套房');
    const result = await require('./create-world-via-opening.cjs')({ load, name: '套房試拼', scene, roomId: 'studio' });
    const response = await load('route').GET(new Request('https://test.invalid/api/world?save=' + result.input.id + '&owner=test-owner'));
    opened = JSON.stringify((await response.json()).world);
  }
  const world = JSON.parse(opened), place = world.configuration.locations[0].id;
  const objectId = code => place + ':object:' + code, roomId = code => place + ':room:' + code;
  return { world, place, objectId, roomId, lamp: world.objects.find(object => object.id === objectId('desk-lamp')) };
}
const item = (id, label, region, extra = {}) => ({
  id, source: id, label, region, holder: null, owner: 'world', revision: 1, state: {}, lifecycle: 'active', kind: 'furnishing', knownTo: [], allowedTo: [], ...extra,
});
const at = cell => cell.x + ',' + cell.y;
const footprint = cell => Array.from({ length: cell.w * cell.h }, (_, index) => ({ x: cell.x + (index % cell.w), y: cell.y + Math.floor(index / cell.w) }));
const occupied = cells => cells.flatMap(footprint).map(at);
const noOverlap = layout => {
  const cells = [...occupied(layout.objects), ...layout.characters.map(at)];
  assert.equal(new Set(cells).size, cells.length, 'no object footprint overlaps another object or a person');
  for (const cell of layout.objects) {
    const room = layout.rooms.find(entry => entry.id === cell.roomId);
    assert.ok(cell.x >= room.x && cell.y >= room.y && cell.x + cell.w <= room.x + room.w && cell.y + cell.h <= room.y + room.h, cell.id + ' lies inside ' + cell.roomId);
  }
};
const pixels = value => Number(String(value).replace('px', ''));
const drawnItem = id => [...document.querySelectorAll('[data-place-map] [data-object-id]')].find(node => node.getAttribute('data-object-id') === id);
const drawnRoom = id => [...document.querySelectorAll('[data-place-map] [data-room-id]')].find(node => node.getAttribute('data-room-id') === id);

test('the catalogue registers both furniture batches with real PNG dimensions, footprints and blocking flags', () => {
  const images = [...Object.values(manifest.objects), ...Object.values(manifest.floors), ...Object.values(manifest.walls)];
  const files = new Set();
  for (const image of images) {
    for (const { src } of [image, ...(image.states ?? [])]) {
      files.add(src);
      const header = readFileSync(path.join(__dirname, '..', 'public', src));
      assert.deepEqual([header.readUInt32BE(16), header.readUInt32BE(20)], [image.width, image.height], src);
    }
  }
  const replaced = new Set(['chair.png', 'fridge_small.png', 'sink.png', 'toilet.png']);
  for (const dir of [batch, homeBatch]) {
    const expected = readdirSync(path.join(__dirname, '..', 'public', dir)).filter(file => file.endsWith('.png') && (dir !== batch || !replaced.has(file)));
    assert.deepEqual([...files].filter(src => src.startsWith(dir)).sort(), expected.map(file => dir + file).sort());
  }
  for (const [code, entry] of Object.entries(manifest.objects)) {
    assert.ok(Number.isInteger(entry.footprint.w) && Number.isInteger(entry.footprint.d) && entry.footprint.w > 0 && entry.footprint.d > 0, code);
    assert.equal(typeof entry.blocking, 'boolean', code);
    assert.ok(entry.baselineY > 0 && entry.baselineY <= entry.height / entry.scale, code);
  }
  // 一個遊戲像素等於一個 CSS 像素：1024 的檔案是放大 8 倍，畫面上是 128。
  const { objectArt, floorArt, wallArt } = load('scene-assets');
  assert.deepEqual([objectArt('bed-single').width, objectArt('bed-single').height], [128, 128]);
  assert.deepEqual([floorArt('floor-wood').width, floorArt('floor-wood').height], [128, 128]);
  assert.deepEqual([wallArt('wall-plaster').width, wallArt('wall-plaster').height], [128, 128]);
  assert.equal(objectArt('no-such-art'), undefined);
  assert.equal(objectArt('constructor'), undefined);
});

test('presentation data stays out of the world rules: only the place projection reads the asset list', () => {
  // 呈現資料不進世界狀態、不經世界效果、不進 NPC 輸入：lib/ 裡只有場所配置的投影引用素材模組，投影本身只被畫面元件引用。
  const lib = path.join(__dirname, '..', 'lib');
  const importers = name => readdirSync(lib).filter(file => file.endsWith('.ts') && file !== name + '.ts'
    && new RegExp("from '(?:\\./|@/lib/)" + name + "'").test(readFileSync(path.join(lib, file), 'utf8')));
  assert.deepEqual(importers('scene-assets'), ['place-layout.ts']);
  assert.deepEqual(importers('place-layout'), ['place-walk.ts']);
  assert.deepEqual(importers('place-walk'), []);
});

test('the projection gives an apartment its floors, wall and nine pieces of furniture with their footprints', async () => {
  const { placeLayout } = load('place-layout');
  const { world, place, objectId, roomId } = await apartmentWorld();
  const before = JSON.stringify(world);
  const layout = placeLayout(world, place);
  assert.equal(JSON.stringify(world), before, 'the projection only reads the world');
  assert.ok(!before.includes('scene-assets') && !before.includes('floor-wood'), 'no presentation data is stored in the world');

  assert.deepEqual(layout.rooms.map(room => [room.id, room.floor, room.wall]),
    [[roomId('studio'), 'floor-wood', 'wall-plaster'], [roomId('bathroom'), 'floor-tile', 'wall-plaster']]);
  assert.equal(layout.objects.length, 9);
  for (const [code, expected] of Object.entries(furniture)) {
    const cell = layout.objects.find(entry => entry.id === objectId(code));
    assert.ok(cell, code + ' is on the map');
    assert.ok(cell.art && Object.hasOwn(manifest.objects, cell.art), code + ' has registered artwork');
    assert.equal(manifest.objects[cell.art].src, expected.src, code);
    assert.deepEqual([cell.w, cell.h, cell.blocking], [expected.w, expected.h, expected.blocking], code);
    assert.equal(cell.roomId, world.objects.find(object => object.id === cell.id).region);
  }
  noOverlap(layout);
  // 同一個世界狀態位置固定，人物的保存順序不影響。
  assert.deepEqual(placeLayout(JSON.parse(before), place), layout);
});

test('an apartment is drawn with wood, tile, plaster, and the current artwork for its nine pieces of furniture', async () => {
  const { placeLayout, cellBox, tileSize } = load('place-layout');
  const ui = await mount();
  try {
    const { world, place, objectId, roomId } = await apartmentWorld();
    await ui.render(world);
    const layout = placeLayout(world, place);

    for (const [room, floorFile] of [['studio', 'floor_wood.png'], ['bathroom', 'floor_tile.png']]) {
      const node = drawnRoom(roomId(room)), cell = layout.rooms.find(entry => entry.id === roomId(room)), box = cellBox(cell);
      assert.equal(node.getAttribute('data-floor-art'), room === 'studio' ? 'floor-wood' : 'floor-tile');
      assert.equal(node.getAttribute('data-wall-art'), 'wall-plaster');
      assert.equal(node.style.getPropertyValue('--floor-image'), 'url(' + batch + floorFile + ')');
      assert.equal(node.style.getPropertyValue('--wall-image'), 'url(' + batch + 'wall_plaster.png)');
      // 地板以 128 個遊戲像素為一個循環鋪，不縮成一格一張；圖樣起點對在整張圖的原點，相鄰房間接得起來。
      assert.equal(node.style.getPropertyValue('--floor-size'), '128px 128px');
      assert.equal(node.style.getPropertyValue('--wall-size'), '128px 128px');
      assert.deepEqual([pixels(node.style.getPropertyValue('--art-x')), pixels(node.style.getPropertyValue('--art-y'))], [-box.left || 0, -box.top || 0]);
      assert.ok(pixels(node.style.getPropertyValue('--wall-height')) > 0 && pixels(node.style.getPropertyValue('--wall-height')) <= tileSize);
      assert.deepEqual([pixels(node.style.left), pixels(node.style.top), pixels(node.style.width), pixels(node.style.height)], [box.left, box.top, box.width, box.height]);
    }

    for (const [code, expected] of Object.entries(furniture)) {
      const node = drawnItem(objectId(code)), cell = layout.objects.find(entry => entry.id === objectId(code)), box = cellBox(cell);
      const image = node.querySelector('img');
      assert.ok(image, code + ' is drawn with artwork');
      assert.equal(image.getAttribute('src'), expected.src, code);
      assert.equal(node.querySelector('[data-item-art="placeholder"]'), null, code);
      // 照原尺寸畫（不用程式縮小）；按鈕的範圍是佔格，圖水平置中、圖中物件的底邊對到佔格的底邊。
      assert.deepEqual([image.getAttribute('width'), image.getAttribute('height')], ['128', '128'], code);
      assert.deepEqual([pixels(node.style.left), pixels(node.style.top), pixels(node.style.width), pixels(node.style.height)], [box.left, box.top, box.width, box.height], code);
      assert.deepEqual([box.width, box.height], [expected.w * tileSize, expected.h * tileSize], code);
      assert.equal(pixels(image.style.marginLeft), -64, code);
      assert.equal(pixels(image.style.bottom), manifest.objects[cell.art].baselineY - 128, code);
      assert.match(node.textContent, new RegExp(world.objects.find(object => object.id === cell.id).label), 'the name is still readable on the map');
    }
    // 靠前（列數大）的蓋住靠後的；多格的家具以最靠前的一列為準。
    const bed = layout.objects.find(entry => entry.id === objectId('single-bed'));
    assert.equal(Number(drawnItem(bed.id).style.zIndex), bed.y + 2);
  } finally { await ui.close(); }
});

test('the lamp is drawn switched off or on according to its power state', async () => {
  const { objectArt } = load('scene-assets');
  const ui = await mount();
  try {
    const { world, objectId, lamp } = await apartmentWorld();
    const shown = () => drawnItem(objectId('desk-lamp')).querySelector('img').getAttribute('src');
    assert.deepEqual(lamp.state, { 電源: '關閉' });
    await ui.render(world);
    assert.equal(shown(), batch + 'lamp_off.png');
    assert.match(drawnItem(lamp.id).textContent, /檯燈 · 電源：關閉/);

    Object.assign(lamp, { state: { 電源: '開啟' }, revision: 2 });
    await ui.render(world);
    assert.equal(shown(), batch + 'lamp_on.png');
    assert.match(drawnItem(lamp.id).textContent, /檯燈 · 電源：開啟/);

    Object.assign(lamp, { state: { 電源: '關閉' }, revision: 3 });
    await ui.render(world);
    assert.equal(shown(), batch + 'lamp_off.png');
  } finally { await ui.close(); }
  // 狀態值是世界裡的自由文字：只有範本寫的「關閉」是關著的圖，其他值都算開著；沒有電源狀態時用清單的預設圖。
  assert.equal(objectArt('lamp').src({ 電源: '開著' }), batch + 'lamp_on.png');
  assert.equal(objectArt('lamp').src({}), batch + 'lamp_off.png');
});

async function familyHomeWorld() {
  load('store').install(load('world').seedWorld());
  const scene = load('scene-templates').sharedSceneTemplates.find(template => template.id === 'family-home');
  const start = await require('./create-world-via-opening.cjs')({ load, name: '家庭住宅家具', scene, roomId: 'living-room' });
  const response = await load('route').GET(new Request('https://test.invalid/api/world?save=' + start.input.id));
  return (await response.json()).world;
}

test('a saved family home draws its furniture in all five rooms and updates the television and stove from world state', async () => {
  const world = await familyHomeWorld();
  const place = world.configuration.locations[0].id;
  const layout = load('place-layout').placeLayout(world, place);
  noOverlap(layout);
  const ui = await mount();
  const objectId = code => place + ':object:' + code;
  const image = code => drawnItem(objectId(code)).querySelector('img')?.getAttribute('src');
  try {
    await ui.render(world);
    const rooms = {
      'living-room': { 'coffee-table': 'coffee_table', tv: 'tv_off', 'dining-table': 'dining_table', bookcase: 'bookshelf' },
      kitchen: { 'gas-stove': 'stove_off', sink: 'kitchen_sink', fridge: 'fridge_tall', 'kitchen-counter': 'kitchen_counter' },
      'main-bedroom': { 'double-bed': 'bed_double', 'main-wardrobe': 'wardrobe', 'dressing-table': 'dressing_table' },
      'second-bedroom': { 'single-bed': 'bed_single', desk: 'desk', 'second-wardrobe': 'wardrobe' },
      bathroom: { toilet: 'toilet', washbasin: 'sink', bathtub: 'bathtub' },
    };
    const originalArt = new Set(['wardrobe', 'desk', 'bed_single']);
    assert.equal(image('sofa'), sofaBack);
    for (const [room, furnishings] of Object.entries(rooms)) {
      const roomNode = drawnRoom(place + ':room:' + room);
      assert.equal(roomNode.getAttribute('data-floor-art'), ['kitchen', 'bathroom'].includes(room) ? 'floor-tile' : 'floor-wood');
      assert.equal(roomNode.getAttribute('data-wall-art'), 'wall-plaster');
      for (const [code, file] of Object.entries(furnishings)) {
        assert.equal(layout.objects.find(entry => entry.id === objectId(code))?.roomId, place + ':room:' + room, code);
        assert.equal(image(code), (originalArt.has(file) ? batch : homeBatch) + file + '.png', code);
      }
    }
    const livingRoom = layout.rooms.find(room => room.id === place + ':room:living-room');
    const rug = drawnRoom(livingRoom.id).querySelector('.place-room-rug[aria-hidden="true"]');
    assert.ok(rug, 'the seating rug renders beneath the living room furniture');
    assert.equal(document.querySelectorAll('[data-place-map] .place-room-rug').length, 1);
    for (const [property, value] of Object.entries(load('place-layout').cellBox(livingRoom.rug))) {
      assert.equal(pixels(rug.style[property]), value, 'rug ' + property);
    }
    const centerX = code => {
      const { left, width } = drawnItem(objectId(code)).style;
      return pixels(left) + pixels(width) / 2;
    };
    assert.equal(centerX('coffee-table'), centerX('sofa'), 'the coffee table is centered on both sofa seats');
    assert.equal(centerX('coffee-table'), centerX('tv'), 'the coffee table is centered on the television');
    const shelf = drawnItem(objectId('bookcase'));
    const shelfImage = shelf.querySelector('img');
    // 原圖在 128px 遊戲尺寸的不透明範圍是 [40, 88)。
    const artworkLeft = centerX('bookcase') + pixels(shelfImage.style.marginLeft) + 40 * shelfImage.width / 128;
    const westWall = pixels(drawnRoom(livingRoom.id).style.left);
    const innerEdge = westWall + 5 + 2; // 西牆本身 5px，其內側另有 2px 收邊。
    assert.equal(pixels(shelf.style.left), westWall, 'the bookcase footprint starts against the west wall');
    assert.ok(artworkLeft >= innerEdge && artworkLeft <= innerEdge + 4, 'the bookcase stays within four pixels of the inner wall trim');
    for (const [code, state, file] of [['tv', '電源', 'tv'], ['gas-stove', '爐火', 'stove']]) {
      const object = world.objects.find(entry => entry.id === objectId(code));
      for (const [value, variant] of [['開啟', 'on'], ['關閉', 'off']]) {
        object.state[state] = value;
        object.revision++;
        await ui.render(world);
        assert.equal(image(code), homeBatch + file + '_' + variant + '.png', code + ' ' + value);
      }
    }
  } finally { await ui.close(); }
});

test('the saved home has a continuous kitchen worktop, dining near the kitchen and beds along the back walls', async () => {
  const world = await familyHomeWorld();
  const place = world.configuration.locations[0].id;
  const layout = load('place-layout').placeLayout(world, place);
  const room = code => layout.rooms.find(entry => entry.id === place + ':room:' + code);
  const item = code => layout.objects.find(entry => entry.id === place + ':object:' + code);

  const kitchen = room('kitchen');
  const units = ['sink', 'kitchen-counter', 'gas-stove'].map(item).sort((a, b) => a.x - b.x);
  for (const unit of units) {
    assert.equal(unit.y, units[0].y, unit.id + ' lines up with the worktop');
    assert.ok(unit.y <= kitchen.y + 1, unit.id + ' is along the back wall');
  }
  for (let i = 1; i < units.length; i++) {
    assert.equal(units[i - 1].x + units[i - 1].w, units[i].x, 'adjacent units meet without a gap');
  }

  const door = layout.connections.find(connection => connection.regions.includes(kitchen.id));
  const distanceToKitchen = furniture => Math.abs(furniture.x + furniture.w / 2 - door.at.x)
    + Math.abs(furniture.y + furniture.h / 2 - door.at.y);
  const diningDistance = distanceToKitchen(item('dining-table'));
  for (const code of ['tv', 'coffee-table', 'sofa']) {
    assert.ok(diningDistance < distanceToKitchen(item(code)), 'dining is closer to the kitchen door than ' + code);
  }
  const living = room('living-room');
  const rugCells = new Set(occupied([{ ...living.rug, x: living.x + living.rug.x, y: living.y + living.rug.y }]));
  for (const code of ['coffee-table', 'sofa']) {
    assert.ok(occupied([item(code)]).every(cell => rugCells.has(cell)), code + ' is on the seating rug');
  }
  assert.ok(occupied([item('dining-table')]).every(cell => !rugCells.has(cell)), 'dining stays outside the seating group');
  const shelf = item('bookcase'), tv = item('tv');
  assert.ok(shelf.x + shelf.w < tv.x || tv.x + tv.w < shelf.x || shelf.y + shelf.h < tv.y || tv.y + tv.h < shelf.y,
    'a full cell separates the bookcase and television cabinet');
  for (const door of layout.connections.filter(connection => connection.regions.includes(living.id))) {
    assert.ok(footprint(shelf).every(cell => {
      const dx = Math.abs(cell.x + 0.5 - door.at.x), dy = Math.abs(cell.y + 0.5 - door.at.y);
      return door.axis === 'vertical' ? dx >= 2 || dy >= 1 : dy >= 2 || dx >= 1;
    }), 'the bookcase leaves two cells of approach at ' + door.name);
  }
  for (const [bed, bedroom] of [['double-bed', 'main-bedroom'], ['single-bed', 'second-bedroom']]) {
    assert.ok(item(bed).y <= room(bedroom).y + 1, bed + ' headboard is at the back of the room');
  }
});

test('all four doors in a furnished family home allow the character to walk there and back', async () => {
  const original = await familyHomeWorld();
  const place = original.configuration.locations[0].id;
  const layout = world => load('place-layout').placeLayout(world, place);
  const { placeWalks } = load('place-walk');
  const doors = layout(original).connections;
  assert.equal(doors.length, 4);
  for (const door of doors) {
    assert.equal(door.kind, 'door');
    for (const [fromRegion, toRegion] of [door.regions, [...door.regions].reverse()]) {
      const before = structuredClone(original);
      before.characters[0].region = fromRegion;
      const after = structuredClone(before);
      after.turn++;
      after.characters[0].region = toRegion;
      after.events.push({ id: 'test-crossing', kind: 'move', actor: before.characters[0].id,
        scene: { from: place, to: place, fromRegion, toRegion } });
      const [walk] = placeWalks(before, after, layout(before), layout(after), place);
      assert.equal(walk?.kind, 'walk', fromRegion + ' → ' + toRegion);
      assert.ok(walk.points.some(point => point.x + 0.5 === door.at.x && point.y + 0.5 === door.at.y), door.name);
    }
  }
});

test('the living room sofas face the television across the coffee table', () => {
  const { sharedSceneTemplates } = load('scene-templates');
  const { objectArt } = load('scene-assets');
  for (const [sceneId, tableId] of [['family-home', 'coffee-table'], ['default-residence', 'table']]) {
    const { sofa, tv, [tableId]: table } = sharedSceneTemplates.find(scene => scene.id === sceneId).presentation.objects;
    assert.equal(objectArt(sofa.art).src({}), sofaBack);
    assert.ok(tv.cell.y < table.cell.y && table.cell.y < sofa.cell.y, sceneId);
    if (sceneId === 'family-home') {
      const centerX = item => item.cell.x + objectArt(item.art).footprint.w / 2;
      assert.equal(centerX(tv), centerX(sofa), 'the television is centered across both sofa seats');
    }
    for (const item of [tv, table]) {
      assert.ok(item.cell.x >= sofa.cell.x && item.cell.x < sofa.cell.x + objectArt(sofa.art).footprint.w, sceneId);
    }
  }
});

test('shared homes, the restaurant kitchen and the office use the artwork matched to each furnishing', () => {
  const { sharedSceneTemplates } = load('scene-templates');
  const { objectArt, placePresentation } = load('scene-assets');
  const { presentationIssue } = load('scene-presentation');
  for (const scene of sharedSceneTemplates) assert.equal(presentationIssue(scene), undefined, scene.name);
  const scenes = {
    'default-residence': { table: 'coffee_table', tv: 'tv_off', bookcase: 'bookshelf', nightstand: 'nightstand' },
    'example-kris-home': { 'low-table': 'coffee_table', bookcase: 'bookshelf' },
    'example-vera-home': { 'fabric-rack': 'fabric_rack', mirror: 'standing_mirror' },
    restaurant: { 'window-table': 'dining_table', 'wall-table': 'dining_table', stove: 'stove_off', sink: 'kitchen_sink', fridge: 'fridge_tall', 'prep-counter': 'kitchen_counter' },
    office: { 'mini-fridge': 'fridge_small', sink: 'kitchen_sink' },
  };
  for (const [id, furnishings] of Object.entries(scenes)) {
    const scene = sharedSceneTemplates.find(template => template.id === id);
    const view = placePresentation({ configuration: { sceneSources: { site: { id, shared: true } } }, objects: [] }, 'site');
    for (const [code, file] of Object.entries(furnishings)) {
      const object = scene.objects.find(entry => entry.id === code);
      const art = objectArt(view.object('site:object:' + code)?.art);
      assert.equal(art?.src(object.state), homeBatch + file + '.png', id + '/' + code);
    }
  }
});

test('objects without registered artwork keep the generic placeholder and do not disturb the furniture', async () => {
  const { placeLayout } = load('place-layout');
  const ui = await mount();
  try {
    const { world, place, objectId, roomId } = await apartmentWorld();
    const before = placeLayout(world, place);
    // 執行中新產生的物件：id 對不回範本。
    world.objects.push(item('made-1', '紙鶴', roomId('studio'), { source: 'made', kind: 'craft', state: { 狀態: '剛摺好' } }),
      item(place + ':object:unknown-code', '神秘箱子', roomId('bathroom')));
    const layout = placeLayout(world, place);
    for (const id of ['made-1', place + ':object:unknown-code']) {
      const cell = layout.objects.find(entry => entry.id === id);
      assert.deepEqual([cell.w, cell.h, cell.blocking, cell.art], [1, 1, false, undefined], id + ' is a single non-blocking cell without artwork');
    }
    noOverlap(layout);
    for (const cell of before.objects) assert.deepEqual(layout.objects.find(entry => entry.id === cell.id), cell, cell.id + ' stayed where it was');

    await ui.render(world);
    const crane = drawnItem('made-1');
    assert.equal(crane.querySelector('img'), null);
    assert.equal(crane.querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');
    assert.equal(crane.querySelector('[data-item-art]').textContent, '紙');
    assert.match(crane.textContent, /紙鶴 · 狀態：剛摺好/);
    assert.equal(drawnItem(place + ':object:unknown-code').querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');
    assert.equal(document.querySelectorAll('[data-place-map] [data-object-id] img').length, 9, 'the nine pieces of furniture still use their artwork');

    // 圖載入失敗時退回替代圖，畫面不會留下破圖。
    const wardrobe = drawnItem(objectId('wardrobe'));
    await ui.React.act(async () => wardrobe.querySelector('img').dispatchEvent(new window.Event('error')));
    assert.equal(drawnItem(objectId('wardrobe')).querySelector('img'), null);
    assert.equal(drawnItem(objectId('wardrobe')).querySelector('[data-item-art]').getAttribute('data-item-art'), 'placeholder');
  } finally { await ui.close(); }
});

test('a place from another scene template looks the way it did: generic floor, wall and placeholders', async () => {
  const { placeLayout } = load('place-layout');
  const ui = await mount();
  try {
    const world = { ...configuredWorld(), objects: [item('studio:object:desk', '書桌', 'lobby'), item('studio:object:single-bed', '單人床', 'loft')] };
    const layout = placeLayout(world, 'studio');
    for (const room of layout.rooms) assert.deepEqual([room.floor, room.wall], [undefined, undefined]);
    for (const cell of layout.objects) assert.deepEqual([cell.w, cell.h, cell.blocking, cell.art], [1, 1, false, undefined]);
    await ui.render(world);
    for (const room of document.querySelectorAll('[data-place-map] [data-room-id]')) {
      assert.equal(room.getAttribute('data-floor-art'), null);
      assert.equal(room.getAttribute('data-wall-art'), null);
      assert.equal(room.style.getPropertyValue('--floor-image'), '');
    }
    assert.equal(document.querySelector('[data-place-map] [data-object-id] img'), null);
  } finally { await ui.close(); }
});

test('nobody stands on a cell taken by blocking furniture, however crowded the apartment gets', async () => {
  const { placeLayout } = load('place-layout');
  const { world, place, objectId, roomId } = await apartmentWorld();
  const resident = world.characters[0];
  const blockedCells = layout => new Set(occupied(layout.objects.filter(cell => cell.blocking)));
  const check = (layout, label) => {
    const blocked = blockedCells(layout);
    for (const person of layout.characters) assert.ok(!blocked.has(at(person)), label + ': ' + person.id + ' stands clear of blocking furniture');
    noOverlap(layout);
  };

  const quiet = placeLayout(world, place);
  assert.deepEqual(quiet.characters.map(cell => cell.roomId), [roomId('studio')]);
  // 擋路的家具有登記，而且多格的家具每一格都算：床佔兩格、書桌佔兩格。
  assert.ok(quiet.objects.filter(cell => cell.blocking).length >= 7);
  const bed = quiet.objects.find(cell => cell.id === objectId('single-bed')), desk = quiet.objects.find(cell => cell.id === objectId('desk'));
  assert.deepEqual(footprint(bed).map(at), [at(bed), at({ x: bed.x, y: bed.y + 1 })]);
  assert.deepEqual(footprint(desk).map(at), [at(desk), at({ x: desk.x + 1, y: desk.y })]);
  for (const part of [...footprint(bed), ...footprint(desk)]) assert.ok(blockedCells(quiet).has(at(part)));
  check(quiet, 'one resident');

  // 人多到把房間其餘的格子站滿，再多到房間必須加大：都不會有人被排到家具的格子上，也沒有人消失。
  for (const [count, label] of [[22, 'a full room'], [60, 'a room that has to grow']]) {
    const crowded = JSON.parse(JSON.stringify(world));
    for (let index = 0; index < count; index++) crowded.characters.push({ ...resident, id: 'guest-' + index, name: '客' + index, region: index % 4 ? roomId('studio') : roomId('bathroom') });
    const layout = placeLayout(crowded, place);
    assert.equal(layout.characters.length, count + 1, label);
    check(layout, label);
    for (const cell of quiet.objects) assert.deepEqual([cell.w, cell.h], (({ w, h }) => [w, h])(layout.objects.find(entry => entry.id === cell.id)));
    assert.deepEqual(placeLayout({ ...crowded, characters: [...crowded.characters].reverse() }, place), layout, 'the order characters are stored in moves nothing');
  }
});

test('furniture that was moved, picked up or crowded out still never overlaps, and rooms grow to fit', async () => {
  const { placeLayout } = load('place-layout');
  const { world, place, objectId, roomId } = await apartmentWorld();
  const home = placeLayout(world, place);
  const cellOf = (layout, code) => layout.objects.find(cell => cell.id === objectId(code));

  // 搬到別的房間的家具沿用自己的圖與佔格，位置改由自動擺放決定；留在原房間的不動。
  const moved = JSON.parse(JSON.stringify(world));
  moved.objects.find(object => object.id === objectId('single-bed')).region = roomId('bathroom');
  const afterMove = placeLayout(moved, place);
  assert.deepEqual([cellOf(afterMove, 'single-bed').roomId, cellOf(afterMove, 'single-bed').art, cellOf(afterMove, 'single-bed').h], [roomId('bathroom'), 'bed-single', 2]);
  for (const code of Object.keys(furniture).filter(code => code !== 'single-bed')) assert.deepEqual(cellOf(afterMove, code), cellOf(home, code), code);
  noOverlap(afterMove);

  // 被拿走的不佔格；放回來回到原來的格子。
  const held = JSON.parse(JSON.stringify(world));
  held.objects.find(object => object.id === objectId('chair')).holder = held.characters[0].id;
  const whileHeld = placeLayout(held, place);
  assert.equal(cellOf(whileHeld, 'chair'), undefined);
  assert.deepEqual(whileHeld.characters[0].holding, [objectId('chair')]);
  held.objects.find(object => object.id === objectId('chair')).holder = null;
  assert.deepEqual(placeLayout(held, place), home);

  // 東西多到放不下時房間加大：沒有物件消失或重疊，多格的家具仍完整在房間內。
  const full = JSON.parse(JSON.stringify(world));
  for (let index = 0; index < 70; index++) full.objects.push(item('box-' + index, '箱子' + index, roomId('studio')));
  const grown = placeLayout(full, place);
  assert.equal(grown.objects.length, 79);
  assert.ok(grown.rooms[0].h > home.rooms[0].h);
  assert.ok(grown.rooms[0].w * grown.rooms[0].h >= 70 + 8 + 1);
  for (const code of Object.keys(furniture)) assert.deepEqual([cellOf(grown, code).x, cellOf(grown, code).y], [cellOf(home, code).x, cellOf(home, code).y], code + ' keeps its cell');
  noOverlap(grown);
  assert.deepEqual(placeLayout(JSON.parse(JSON.stringify(full)), place), grown);
});

test('reopening an existing place reads the latest private template art, and a separated portion inherits only the picture', async t => {
  const { world, place, lamp, roomId } = await apartmentWorld();
  const { placeLayout } = load('place-layout');
  const source = world.configuration.sceneSources[place];
  source.shared = false;
  source.id = 'private-layout';
  const saved = { id: source.id, shared: false, objects: [{ id: 'desk-lamp', roomId: 'studio' }],
    presentation: { rooms: { studio: { floor: 'floor-tile' } }, objects: { 'desk-lamp': { art: 'chair', cell: { x: 3, y: 2 }, flipped: true } } } };
  world.objects.push({ ...lamp, id: 'new-portion', source: lamp.id, formation: { operation: 'separate', inputs: [lamp.id] } });
  const before = JSON.stringify(world);
  const first = placeLayout(world, place, [saved]);
  const room = first.rooms.find(room => room.id === roomId('studio'));
  const parent = first.objects.find(object => object.id === lamp.id);
  const portion = first.objects.find(object => object.id === 'new-portion');
  assert.equal(room.floor, 'floor-tile');
  assert.deepEqual([parent.x - room.x, parent.y - room.y, parent.art, parent.flipped], [3, 2, 'chair', true]);
  assert.equal(portion.art, 'chair');
  assert.notDeepEqual([portion.x, portion.y], [parent.x, parent.y]);
  saved.presentation.objects['desk-lamp'].art = 'bookshelf-wall-left';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ accountScope: 'account-operations:test', templates: [saved] }));
  const ui = await mount();
  try {
    await ui.render(world, 'test');
    const flipped = drawnItem(lamp.id).querySelector('img');
    const { anchorX, width } = load('scene-assets').objectArt('bookshelf-wall-left');
    assert.equal(flipped.style.transform, 'scaleX(-1)');
    assert.equal(pixels(flipped.style.marginLeft) + width - anchorX, 0, 'flipping keeps the mirrored anchor on the cell center');
  } finally { await ui.close(); }
  delete saved.presentation.objects['desk-lamp'];
  assert.equal(placeLayout(world, place, [saved]).objects.find(object => object.id === lamp.id).art, undefined);
  assert.equal(JSON.stringify(world), before);
});

test('the park renders two open-air areas joined by a walkable path; indoor and mixed shared walls retain doors', async () => {
  const { placeLayout } = load('place-layout');
  const { world, place } = await apartmentWorld();
  const park = load('built-in-scenes').builtInSceneTemplates.find(scene => scene.id === 'park');
  const start = await require('./create-world-via-opening.cjs')({ load, name: '戶外公園', scene: park, roomId: 'lawn' });
  const parkWorld = (await (await load('route').GET(new Request('https://test.invalid/api/world?save=' + start.input.id))).json()).world;
  const outdoor = placeLayout(parkWorld, parkWorld.configuration.locations[0].id);
  assert.deepEqual(outdoor.rooms.map(room => [room.name, room.outdoor]), [['草地', true], ['長椅區', true]]);
  assert.deepEqual(outdoor.connections.map(link => [link.name, link.kind, link.state]), [['步道', 'path', 'open']]);
  const [path] = outdoor.connections;
  assert.notDeepEqual(path.points[0], path.points.at(-1), 'adjacent areas still show a visible segment');
  const inside = (point, room) => point.x > room.x && point.x < room.x + room.w && point.y > room.y && point.y < room.y + room.h;
  assert.ok(inside(path.points[0], outdoor.rooms.find(room => room.id === path.regions[0])));
  assert.ok(inside(path.points.at(-1), outdoor.rooms.find(room => room.id === path.regions[1])));
  assert.ok(!JSON.stringify(parkWorld).includes('"outdoor"'));
  assert.equal(placeLayout(world, place).connections[0].kind, 'door');
  world.configuration.sceneSources[place] = { id: 'private-garden', shared: false };
  const garden = { id: 'private-garden', shared: false, objects: [], presentation: { rooms: { studio: { outdoor: true } } } };
  assert.equal(placeLayout(world, place, [garden]).connections[0].kind, 'door');
  garden.presentation.rooms.studio.origin = { x: 0, y: 5 };
  garden.presentation.rooms.bathroom = { outdoor: true, origin: { x: 0, y: 0 } };
  const stacked = placeLayout(world, place, [garden]);
  const [verticalPath] = stacked.connections;
  assert.equal(verticalPath.kind, 'path');
  assert.equal(verticalPath.points[0].x, verticalPath.points.at(-1).x);
  assert.ok(inside(verticalPath.points[0], stacked.rooms.find(room => room.id === verticalPath.regions[0])));
  assert.ok(inside(verticalPath.points.at(-1), stacked.rooms.find(room => room.id === verticalPath.regions[1])));
  const door = world.configuration.doors.find(door => door.regions.every(region => region.startsWith(place)));
  world.scene.doors[door.id] = 'closed';
  const privatePath = placeLayout(world, place, [garden]).connections[0];
  assert.deepEqual([privatePath.kind, privatePath.state], ['path', 'closed']);
  world.configuration.blockedRoomConnections = [door.regions];
  assert.deepEqual(placeLayout(world, place, [garden]).connections.map(link => [link.kind, link.state]), [['path', 'blocked']]);
});

test('an automatic room keeps its door to a custom-sized room when only its neighbour has a saved position', async () => {
  const { world, place, roomId } = await apartmentWorld();
  const source = world.configuration.sceneSources[place];
  source.shared = false;
  const template = { id: source.id, shared: false, objects: [],
    presentation: { rooms: { studio: { size: { w: 8, h: 7 }, origin: { x: 10, y: 9 } } } } };
  const { placeLayout } = load('place-layout');
  const layout = placeLayout(world, place, [template]);
  const studio = layout.rooms.find(room => room.id === roomId('studio'));
  assert.deepEqual([studio.x, studio.y, studio.w, studio.h], [10, 9, 8, 7]);
  assert.equal(layout.connections.length, 1);
  assert.equal(layout.connections[0].kind, 'door');
  assert.deepEqual(placeLayout(world, place, [template]), layout);
});

test('registered runtime kinds use the catalogue image and footprint, including split portions', async t => {
  const { world, place, roomId } = await apartmentWorld();
  const kind = 'fixture-kind';
  // 只在這個測試程序的素材清單登記，使用現成的兩格圖驗證佔格。
  manifest.byKind[kind] = 'desk';
  t.after(() => { delete manifest.byKind[kind]; });
  const region = roomId('studio');
  const make = (id, type, source) => item(id, id, region, {
    kind, source, formation: { operation: type, at: 0, inputs: [source] },
  });
  world.objects.push(make('made', 'materialize', 'supply'), make('portion', 'separate', 'made'),
    { ...make('unknown', 'materialize', 'supply'), kind: 'unknown-kind' },
    item('opening-object', '額外家具', region, { kind }));
  const layout = load('place-layout').placeLayout(world, place);
  const byId = id => layout.objects.find(object => object.id === id);
  for (const id of ['made', 'portion']) {
    const { art, w, h, blocking } = byId(id);
    assert.deepEqual([art, w, h, blocking], ['desk', 2, 1, true]);
  }
  assert.notDeepEqual(at(byId('made')), at(byId('portion')));
  assert.equal(byId('unknown').art, undefined);
  assert.equal(byId('opening-object').art, undefined);
});

test('changing the room layout, city positions and card appearance together leaves opening model messages identical', () => {
  const task = load('opening-arrangement-model').openingArrangementTask;
  const apartment = load('built-in-scenes').builtInSceneTemplates[0];
  const { presentation, ...story } = apartment;
  const card = load('example-content').exampleCharacterCards[0];
  const draft = { body: { description: '試住', city: { places: [], characters: [] } }, sources: { cards: [card], scenes: [story] } };
  const before = task(draft).messages;
  draft.body.mapPositions = [{ placeId: 'home', x: 30, y: 40 }];
  draft.sources.cards = [{ ...card, appearanceKey: 'vera' }];
  draft.sources.scenes = [{ ...story, presentation }];
  assert.deepEqual(task(draft).messages, before);
});

test('with the same scripted decision an authored layout leaves every event and the resulting world identical', async t => {
  const { prepareCity } = load('city-creation');
  const { scriptedModel } = load('scripted-model');
  const { fixtureDecision } = require('./pursuit-fixture.cjs');
  const { GET, POST } = load('route');
  const card = load('example-content').exampleCharacterCards[0];
  const apartment = load('built-in-scenes').builtInSceneTemplates[0];
  const draft = { places: [{ id: 'home', name: '家', templateId: apartment.id, version: apartment.version }],
    characters: [{ templateId: card.id, version: card.version, placeId: 'home', roomId: 'studio' }] };
  const seed = load('world').seedWorld();
  const now = Date.now();
  let identity = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(Math, 'random', () => .5);
  t.mock.method(crypto, 'randomUUID', () => 'aaaaaaaa-bbbb-4ccc-8ddd-' + (++identity).toString(16).padStart(12, '0'));
  async function run(template) {
    identity = 0;
    const { world, preview } = await prepareCity('test-owner', draft, seed, { scenes: [template], cards: [card] });
    assert.ok(world, JSON.stringify(preview.issues));
    world.adjudication = { provider: 'openai', model: 'gpt-6-luna' };
    load('store').install(world);
    const origin = 'https://test.invalid';
    const scope = await (await GET(new Request(origin + '/api/world'))).json();
    const model = scriptedModel(dispatch => ({ reply: fixtureDecision(JSON.parse(dispatch.messages[1].content), {
      type: 'reflect', target: '', content: '我想一想。', mood: '好奇', durationMinutes: 15, intents: [], attentionConditions: [], memorySelections: [],
    }), usage: { inputTokens: 30, outputTokens: 10 } }));
    const post = async operation => {
      const result = await POST(new Request(origin + '/api/world', { method: 'POST', headers: { origin, 'X-World-Time-Policy': 'round-v2' },
        body: JSON.stringify({ operationScope: scope.operationScope, worldContext: world.contextId, mode: 'openai', model: 'gpt-6-luna',
          operationId: now + ':' + crypto.randomUUID(), ...operation }) }), { modelTransport: model });
      const body = await result.json();
      assert.equal(result.status, 200, JSON.stringify(body.error));
      return body;
    };
    await post({ operation: 'set-model-key', key: 'fixture' });
    const result = await post({ operation: 'advance', minutes: 5, timeContract: 'five-minute-v1' });
    assert.ok(model.dispatches.length && result.world.turn > world.turn);
    return { messages: model.dispatches.map(dispatch => dispatch.messages), world: result.world };
  }
  const rendered = await run(apartment);
  const plain = { ...apartment };
  delete plain.presentation;
  assert.deepEqual(rendered, await run(plain));
});
