import type { World } from './world';
import { worldDoors } from './world-configuration';

export type Cell = { x: number; y: number };
export type Rect = Cell & { w: number; h: number };
export type RoomLayout = Rect & { id: string; name: string; floor?: string; wall?: string; outdoor?: boolean };

type RoomLink = { id: string; name: string; regions: [string, string]; state: 'open' | 'closed' | 'blocked' };
type Wall = { at: Cell; axis: 'vertical' | 'horizontal' };
export type MapConnection = RoomLink & ({ kind: 'door' } & Wall | { kind: 'path'; points: Cell[] });

const pairKey = (ends: readonly string[]) => JSON.stringify([...ends].sort());

// 開局定案為堵住的連線只留下房間對，不在 doors 內，名稱也沒有保存。
export function roomLinks(world: Pick<World, 'configuration' | 'scene'>, rooms: readonly { id: string; name: string }[]): RoomLink[] {
  const names = new Map(rooms.map(room => [room.id, room.name]));
  const links = new Map<string, RoomLink>();
  for (const door of worldDoors(world)) {
    if (door.regions.every(id => names.has(id))) links.set(pairKey(door.regions), { ...door, state: world.scene?.doors[door.id] ?? 'open' });
  }
  for (const regions of world.configuration?.blockedRoomConnections ?? []) {
    if (!regions.every(id => names.has(id))) continue;
    const key = pairKey(regions), existing = links.get(key);
    links.set(key, { regions, id: existing?.id ?? 'blocked:' + key, name: existing?.name ?? regions.map(id => names.get(id)).join(' ↔ '), state: 'blocked' });
  }
  return [...links.values()];
}

function sharedWall(a: Rect, b: Rect): Wall | undefined {
  const top = Math.max(a.y, b.y), bottom = Math.min(a.y + a.h, b.y + b.h);
  if (top < bottom && (a.x + a.w === b.x || b.x + b.w === a.x)) {
    return { axis: 'vertical', at: { x: Math.max(a.x, b.x), y: (top + bottom) / 2 } };
  }
  const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w);
  if (left < right && (a.y + a.h === b.y || b.y + b.h === a.y)) {
    return { axis: 'horizontal', at: { x: (left + right) / 2, y: Math.max(a.y, b.y) } };
  }
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function bounds(rooms: Rect[]) {
  const x = Math.min(...rooms.map(r => r.x)), y = Math.min(...rooms.map(r => r.y));
  return { x, y, w: Math.max(...rooms.map(r => r.x + r.w)) - x, h: Math.max(...rooms.map(r => r.y + r.h)) - y };
}

// 先排與已放房間連線最多的房間；在各邊試放時，優先保留最多連線共用牆，再挑貼合最多房間的位置。
// 平手沿用範本的房間順序與固定的試放方向；輸出順序仍是範本順序（第一間是入口）。
export function arrangeRooms(rooms: RoomLayout[], links: RoomLink[], origins?: ReadonlyMap<string, Cell>): RoomLayout[] {
  if (!rooms.length) return [];
  if (origins?.size) {
    const automatic = arrangeRooms(rooms, links);
    const placed: RoomLayout[] = [];
    const remaining = new Set(rooms.map(room => room.id));
    function reserve(room: RoomLayout) {
      if (placed.some(other => overlaps(room, other))) return;
      placed.push(room);
      remaining.delete(room.id);
    }
    // Growing a crowded room can invalidate a saved neighbour's position.
    for (const room of rooms) {
      const origin = origins.get(room.id);
      if (origin) reserve({ ...room, ...origin });
    }
    for (const room of automatic) if (remaining.has(room.id)) reserve(room);
    const pending = rooms.filter(room => remaining.has(room.id));
    const adjusted = fillGaps(placed, pending, links, true);
    return rooms.map(room => adjusted.get(room.id)!);
  }
  const cells = fillGaps([rooms[0]], rooms.slice(1), links, false);
  const origin = bounds([...cells.values()]);
  return rooms.map(room => {
    const at = cells.get(room.id)!;
    return { ...room, x: at.x - origin.x, y: at.y - origin.y };
  });
}

function fillGaps(placed: RoomLayout[], pending: RoomLayout[], links: RoomLink[], keepOrigin: boolean) {
  const rooms = [...placed, ...pending];
  const neighbours = new Map(rooms.map(room => [room.id, new Set<string>()]));
  for (const { regions: [a, b] } of links) {
    neighbours.get(a)!.add(b);
    neighbours.get(b)!.add(a);
  }
  while (pending.length) {
    const connected = (id: string) => placed.filter(room => neighbours.get(id)!.has(room.id));
    const counts = pending.map(room => connected(room.id).length);
    const [next] = pending.splice(counts.indexOf(Math.max(...counts)), 1);
    const linked = connected(next.id);
    const choices = placed.flatMap(r => [
      { x: r.x + r.w, y: r.y }, { x: r.x, y: r.y + r.h }, { x: r.x - next.w, y: r.y }, { x: r.x, y: r.y - next.h },
    ]).map(cell => ({ ...next, ...cell })).filter(candidate => (!keepOrigin || candidate.x >= 0 && candidate.y >= 0) && placed.every(room => !overlaps(candidate, room)));
    const scored = choices.map(room => ({ room, doors: linked.filter(other => sharedWall(room, other)).length,
      touching: placed.filter(other => sharedWall(room, other)).length }));
    scored.sort((a, b) => b.doors - a.doors || b.touching - a.touching);
    placed.push(scored[0].room);
  }
  return new Map(placed.map(room => [room.id, room]));
}

function entrances(room: Rect): Cell[] {
  const x = room.x + Math.floor(room.w / 2), y = room.y + Math.floor(room.h / 2);
  return [{ x: room.x, y }, { x: room.x + room.w, y }, { x, y: room.y }, { x, y: room.y + room.h }];
}

// 優先經空地走，入口從牆面向外延伸；房間緊貼且缺乏空地時允許沿牆邊繞行。兩者都不穿過房間內部。
function pathBetween(a: RoomLayout, b: RoomLayout, rooms: RoomLayout[], box: Rect, alongWalls: boolean): Cell[] | undefined {
  const key = (p: Cell) => p.x + ',' + p.y;
  const queue = entrances(a), previous = new Map(queue.map(p => [key(p), null as Cell | null]));
  const ends = new Set(entrances(b).map(key));
  for (let i = 0; i < queue.length; i++) {
    const here = queue[i];
    if (ends.has(key(here))) {
      const path: Cell[] = [];
      for (let p: Cell | null = here; p; p = previous.get(key(p))!) path.push(p);
      path.reverse();
      return path.filter((p, j) => j === 0 || j === path.length - 1 ||
        (path[j - 1].x !== path[j + 1].x && path[j - 1].y !== path[j + 1].y));
    }
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const next = { x: here.x + dx, y: here.y + dy };
      if (previous.has(key(next)) || next.x < box.x || next.y < box.y || next.x > box.x + box.w || next.y > box.y + box.h) continue;
      const x = here.x + dx / 2, y = here.y + dy / 2;
      const obstructed = rooms.some(r => alongWalls
        ? x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h
        : x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      if (obstructed) continue;
      previous.set(key(next), here);
      queue.push(next);
    }
  }
}

export function mapConnections(rooms: RoomLayout[], links: RoomLink[]): MapConnection[] {
  const byId = new Map(rooms.map(room => [room.id, room]));
  const box = bounds(rooms);
  return links.map(link => {
    const [a, b] = link.regions.map(id => byId.get(id)!);
    const wall = sharedWall(a, b);
    if (wall && a.outdoor && b.outdoor) {
      // 步道連接兩側的邊界格中心。端點次序與 regions 一致，反向走時仍可沿原路返回。
      const { x, y } = wall.at;
      const points = [a, b].map(room => wall.axis === 'vertical'
        ? { x: x + (room.x === x ? 0.5 : -0.5), y: Math.floor(y) + 0.5 }
        : { x: Math.floor(x) + 0.5, y: y + (room.y === y ? 0.5 : -0.5) });
      return { ...link, kind: 'path', points };
    }
    if (wall) return { ...link, kind: 'door', ...wall };
    // 房間不重疊且在整數格上，沿格線與牆邊一定能抵達兩房的邊緣。
    const points = pathBetween(a, b, rooms, box, false) ?? pathBetween(a, b, rooms, box, true)!;
    return { ...link, kind: 'path', points };
  });
}
