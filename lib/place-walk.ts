import type { Cell, Rect, RoomLayout } from './place-connections';
import type { PlaceLayout } from './place-layout';
import { replayEvents } from './pixel-scene';
import type { World } from './world';

export type PlaceWalk = { actor: string; kind: 'walk' | 'fade'; points: Cell[] };
const key = (p: Cell) => p.x + ',' + p.y;
const inside = (p: Cell, r: Rect) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
const cellAtWall = (p: Cell, r: Rect) => ({
  x: Math.min(r.x + r.w - 1, Math.max(r.x, Math.floor(p.x))),
  y: Math.min(r.y + r.h - 1, Math.max(r.y, Math.floor(p.y))),
});

// 房內只走上下左右的格子；換房只能經過開啟的門或小路。小路的格線座標轉成以人物格子左上角為基準。
function route(layout: PlaceLayout, start: Cell, end: Cell): Cell[] | undefined {
  const rooms = new Map(layout.rooms.map(room => [room.id, room]));
  const floors = new Map<string, RoomLayout>();
  for (const room of layout.rooms) {
    for (let x = room.x; x < room.x + room.w; x++) for (let y = room.y; y < room.y + room.h; y++) floors.set(key({ x, y }), room);
  }
  for (const item of layout.objects.filter(item => item.blocking)) {
    for (let x = item.x; x < item.x + item.w; x++) for (let y = item.y; y < item.y + item.h; y++) floors.delete(key({ x, y }));
  }
  if (!floors.has(key(start)) || !floors.has(key(end))) return;
  type Step = { to: Cell; via: Cell[] };
  const crossings = new Map<string, Step[]>();
  const connect = (from: Cell, to: Cell, via: Cell[]) => crossings.set(key(from), [...(crossings.get(key(from)) ?? []), { to, via }]);
  for (const link of layout.connections) {
    if (link.state !== 'open') continue;
    const points = link.kind === 'door' ? [link.at] : link.points;
    const [a, b] = link.regions.map(id => rooms.get(id)!);
    const from = cellAtWall(points[0], a), to = cellAtWall(points[points.length - 1], b);
    const via = points.map(({ x, y }) => ({ x: x - .5, y: y - .5 }));
    connect(from, to, via);
    connect(to, from, [...via].reverse());
  }
  const queue = [start], previous = new Map<string, { from: Cell; via: Cell[] }>();
  const visited = new Set([key(start)]);
  for (let index = 0; index < queue.length; index++) {
    const here = queue[index];
    if (key(here) === key(end)) {
      const path = [end];
      for (let step = previous.get(key(end)); step; step = previous.get(key(step.from))) path.push(...[...step.via].reverse(), step.from);
      return path.reverse();
    }
    const room = floors.get(key(here))!;
    const neighbours = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => ({ x: here.x + dx, y: here.y + dy }))
      .filter(cell => inside(cell, room)).map(to => ({ to, via: [] as Cell[] }));
    for (const { to, via } of [...neighbours, ...(crossings.get(key(here)) ?? [])]) {
      if (!floors.has(key(to)) || visited.has(key(to))) continue;
      visited.add(key(to));
      queue.push(to);
      previous.set(key(to), { from: here, via });
    }
  }
}

// 以提交事件核對前後兩份世界的站位。多筆移動仍直接顯示已提交世界，避免推測播放順序。
export function placeWalk(before: World, world: World, old: PlaceLayout, current: PlaceLayout, place: string): PlaceWalk | undefined {
  const moves = replayEvents(before, world).filter(e => e.kind === 'move');
  if (moves.length !== 1) return;
  const { actor, scene } = moves[0];
  if (!scene || scene.from !== place || scene.to !== place || !scene.fromRegion || scene.fromRegion === scene.toRegion) return;
  const source = old.characters.find(p => p.id === actor && p.roomId === scene.fromRegion);
  const destination = current.characters.find(p => p.id === actor && p.roomId === scene.toRegion);
  const oldRoom = old.rooms.find(r => r.id === scene.fromRegion), room = current.rooms.find(r => r.id === scene.fromRegion);
  if (!source || !destination || !oldRoom || !room) return;
  const from = { x: room.x + source.x - oldRoom.x, y: room.y + source.y - oldRoom.y };
  const to = { x: destination.x, y: destination.y };
  const path = inside(from, room) ? route(current, from, to) : undefined;
  return { actor, kind: path ? 'walk' : 'fade', points: path ?? [from, to] };
}
