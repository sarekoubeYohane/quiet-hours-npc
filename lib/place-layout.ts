import type { World } from './world';
import { worldRegions } from './world-configuration';

// 場所配置的純投影（#434、#438）：只讀世界，算出一個場所在俯視格子上的房間矩形與人物格子。
// 呈現資料不寫回世界、不經世界效果、不進 NPC 輸入；同一個世界狀態每次算出相同結果。

// 以下數值都是暫定的，素材試拼後才定案（#434 待釐清）；要調整只改這裡。
export const tileSize = 48;
const defaultRoom = { w: 6, h: 5 };
const roomsPerRow = 3;

export type Cell = { x: number; y: number };
export type Rect = Cell & { w: number; h: number };
export type RoomLayout = Rect & { id: string; name: string };
export type CharacterCell = Cell & { id: string; roomId: string };
export type PlaceLayout = { cols: number; rows: number; rooms: RoomLayout[]; characters: CharacterCell[] };

// 格子座標換成畫面位置只在這裡做。日後若改成斜角，換這個函式與牆的畫法即可（#434 視角決定）。
export function cellBox(cell: Cell & Partial<Pick<Rect, 'w' | 'h'>>) {
  return { left: cell.x * tileSize, top: cell.y * tileSize, width: (cell.w ?? 1) * tileSize, height: (cell.h ?? 1) * tileSize };
}

// 先站彼此隔一格的位置，人多了才補中間，最後才用到貼牆的格子。
const standingRank = (dx: number, dy: number) => [3, 2, 1, 0][(dx % 2) * 2 + (dy % 2)];
function standingCells(room: Rect): Cell[] {
  const cells: (Cell & { rank: number })[] = [];
  for (let dy = 0; dy < room.h; dy++) for (let dx = 0; dx < room.w; dx++) cells.push({ x: room.x + dx, y: room.y + dy, rank: standingRank(dx, dy) });
  return cells.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x).map(({ x, y }) => ({ x, y }));
}

export function placeLayout(world: Pick<World, 'configuration' | 'characters'>, placeId: string): PlaceLayout {
  const regions = worldRegions(world).filter(region => region.location === placeId);
  if (!regions.length) return { cols: 0, rows: 0, rooms: [], characters: [] };
  const roomIds = new Set(regions.map(region => region.id));
  // 人物的房間對不到這個場所時站在入口房間，畫面上不會少人。
  const occupants = new Map<string, string[]>(regions.map(region => [region.id, []]));
  for (const person of world.characters) {
    if (person.location !== placeId || person.plan?.journey) continue;
    occupants.get(person.region && roomIds.has(person.region) ? person.region : regions[0].id)!.push(person.id);
  }

  const rooms: RoomLayout[] = [];
  let x = 0, y = 0, rowHeight = 0, cols = 0;
  regions.forEach((region, index) => {
    if (index && index % roomsPerRow === 0) { x = 0; y += rowHeight; rowHeight = 0; }
    // 站不下時房間往下加大，不讓人物重疊或消失。
    const h = Math.max(defaultRoom.h, Math.ceil(occupants.get(region.id)!.length / defaultRoom.w));
    rooms.push({ id: region.id, name: region.name, x, y, w: defaultRoom.w, h });
    x += defaultRoom.w; rowHeight = Math.max(rowHeight, h); cols = Math.max(cols, x);
  });

  const characters = rooms.flatMap(room => {
    const cells = standingCells(room);
    // 依人物代號排序，世界內人物的保存順序不影響誰站哪一格。
    return [...occupants.get(room.id)!].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((id, index) => ({ id, roomId: room.id, ...cells[index] }));
  });
  return { cols, rows: y + rowHeight, rooms, characters };
}
