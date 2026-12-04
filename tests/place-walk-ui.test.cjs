/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { configuredWorld } = require('./fixtures/world-configuration.cjs');
const load = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'));
const xy = ({ x, y }) => ({ x, y });
const single = (...args) => load('place-walk').placeWalks(...args)[0];

function movement() {
  const before = structuredClone(configuredWorld());
  const world = structuredClone(before);
  world.turn++;
  world.characters[0].region = 'loft';
  world.scene.doors['loft-door'] = 'open';
  world.events.push({ id: 'arrived', kind: 'move', actor: 'river', scene: { from: 'studio', to: 'studio', fromRegion: 'lobby', toRegion: 'loft' } });
  const layout = w => load('place-layout').placeLayout(w, 'studio');
  return { before, world, old: layout(before), current: layout(world) };
}

test('one committed move starts at the previous stand, crosses an open door and reaches the saved destination', () => {
  const { before, world, old, current } = movement();
  const walk = single(before, world, old, current, 'studio');
  assert.equal(walk.actor, 'river');
  assert.equal(walk.kind, 'walk');
  assert.deepEqual(walk.points[0], xy(old.characters.find(c => c.id === 'river')));
  assert.deepEqual(walk.points.at(-1), xy(current.characters.find(c => c.id === 'river')));
  const door = current.connections[0];
  assert.ok(walk.points.some(p => p.x + .5 === door.at.x && p.y + .5 === door.at.y), 'feet cross the displayed doorway');
});

test('a closed or blocked door, or blocking furniture across the whole room, falls back to the committed position', () => {
  const { before, world, old, current } = movement();
  const walk = () => single(before, world, old, current, 'studio');
  const room = current.rooms.find(r => r.id === 'lobby');
  for (const state of ['closed', 'blocked']) {
    current.connections[0].state = state;
    assert.deepEqual(walk(), { actor: 'river', kind: 'fade', points: [xy(old.characters[0]), xy(current.characters.find(c => c.id === 'river'))] });
  }
  current.connections[0].state = 'open';
  current.objects.push({ x: room.x + room.w - 1, y: room.y, w: 1, h: room.h, blocking: true });
  assert.equal(walk().kind, 'fade');
  current.objects[0].blocking = false;
  assert.equal(walk().kind, 'walk');
});

test('the replay traverses an open path in its displayed order, including a reverse crossing', () => {
  const { before, world } = movement();
  const config = world.configuration;
  config.regions.push({ id: 'third', name: '工作區', location: 'studio' });
  config.doors.push({ id: 'passage', name: '小路', regions: ['loft', 'third'] }, { id: 'work-door', name: '工作區門', regions: ['lobby', 'third'] });
  before.configuration = structuredClone(config);
  before.characters[0].region = 'third';
  world.events[0].scene.fromRegion = 'third';
  const layout = w => load('place-layout').placeLayout(w, 'studio');
  const current = layout(world), path = current.connections.find(link => link.id === 'passage');
  assert.equal(path.kind, 'path');
  // 另一條可繞行的門關起來，唯一的通路是從小路末端走回起點。
  current.connections.find(link => link.id === 'work-door').state = 'closed';
  const walk = single(before, world, layout(before), current, 'studio');
  assert.equal(walk.kind, 'walk');
  const route = walk.points.map(p => [p.x + .5, p.y + .5].join(','));
  const indices = [...path.points].reverse().map(p => route.indexOf([p.x, p.y].join(',')));
  assert.ok(indices.every((i, j) => i >= 0 && (!j || i > indices[j - 1])));
});

test('reloading, rewinding, excessive events and an inconsistent event chain settle immediately', () => {
  const { before, world, old, current } = movement();
  const run = (b, w) => single(b, w, old, current, 'studio');
  assert.equal(run(world, structuredClone(world)), undefined);
  assert.equal(run({ ...before, turn: world.turn + 1 }, world), undefined);
  const event = world.events[0];
  assert.equal(run(before, { ...world, events: [event, { ...event, id: 'second' }] }), undefined);
  assert.equal(run(before, { ...world, events: [event, ...Array.from({ length: 12 }, (_, i) => ({ id: 'say-' + i, actor: 'river', kind: 'say' }))] }), undefined);
});

test('several people including a returning walker replay in the exact committed order', () => {
  const { before, world } = movement();
  world.characters[0].region = 'lobby';
  world.characters[1].region = 'lobby';
  const later = actor => ({ id: actor + '-back', kind: 'move', actor, scene: { from: 'studio', to: 'studio', fromRegion: 'loft', toRegion: 'lobby' } });
  world.events.push(later('cedar'), later('river'));
  world.events.push({ ...later('river'), id: 'river-stays', scene: { from: 'studio', to: 'studio', fromRegion: 'lobby', toRegion: 'lobby' } });
  const layout = w => load('place-layout').placeLayout(w, 'studio');
  const old = layout(before), current = layout(world);
  const walks = load('place-walk').placeWalks(before, world, old, current, 'studio');
  assert.deepEqual(walks.map(walk => [walk.actor, walk.kind]), [['river','walk'], ['cedar','walk'], ['river','walk']]);
  assert.deepEqual(walks[0].points.at(-1), walks[2].points[0]);
  for (const [actor, last] of [['river',2], ['cedar',1]]) {
    assert.deepEqual(walks[last].points.at(-1), xy(current.characters.find(person => person.id === actor)));
  }
  const loft = current.rooms.find(room => room.id === 'loft');
  current.objects.push({ x: loft.x, y: loft.y, w: loft.w, h: loft.h, blocking: true });
  const crowded = load('place-walk').placeWalks(before, world, old, current, 'studio');
  assert.deepEqual(crowded.map(walk => [walk.actor, walk.kind]), [['cedar','fade']]);
  assert.deepEqual(crowded[0].points.at(-1), xy(current.characters.find(person => person.id === 'cedar')));
});
