import type { World } from './world';
import { worldRegions } from './world-configuration';

// 場所配置的純投影（#434、#438、#439）：只讀世界，算出一個場所在俯視格子上的房間矩形、人物格子、
// 物件格子，以及誰持有哪些物件。
// 呈現資料不寫回世界、不經世界效果、不進 NPC 輸入；同一個世界狀態每次算出相同結果。

// 以下數值都是暫定的，素材試拼後才定案（#434 待釐清）；要調整只改這裡。
export const tileSize = 48;
const defaultRoom = { w: 6, h: 5 };
const roomsPerRow = 3;

export type Cell = { x: number; y: number };
export type Rect = Cell & { w: number; h: number };
export type RoomLayout = Rect & { id: string; name: string };
// holding：這個人物持有的物件代號（#439）。被持有的物件不佔格，畫在持有者身上。
export type CharacterCell = Cell & { id: string; roomId: string; holding: string[] };
// 放在房間地上的物件，一律單格、不擋路（#439）；佔格大小與擋路要等圖庫登記（#451）。
export type ObjectCell = Cell & { id: string; roomId: string };
export type PlaceLayout = { cols: number; rows: number; rooms: RoomLayout[]; characters: CharacterCell[]; objects: ObjectCell[] };

// 格子座標換成畫面位置只在這裡做。日後若改成斜角，換這個函式與牆的畫法即可（#434 視角決定）。
export function cellBox(cell: Cell & Partial<Pick<Rect, 'w' | 'h'>>) {
  return { left: cell.x * tileSize, top: cell.y * tileSize, width: (cell.w ?? 1) * tileSize, height: (cell.h ?? 1) * tileSize };
}

// 先站彼此隔一格的位置，人多了才補中間，最後才用到貼牆的格子。
const standingRank = (dx: number, dy: number) => [3, 2, 1, 0][(dx % 2) * 2 + (dy % 2)];
function rankedCells(room: Rect, rank: (dx: number, dy: number) => number): Cell[] {
  const cells: (Cell & { rank: number })[] = [];
  for (let dy = 0; dy < room.h; dy++) for (let dx = 0; dx < room.w; dx++) cells.push({ x: room.x + dx, y: room.y + dy, rank: rank(dx, dy) });
  return cells.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x).map(({ x, y }) => ({ x, y }));
}
const standingCells = (room: Rect) => rankedCells(room, standingRank);
// 物件的順序與人物相反：先用人物最後才會站的格子，所以東西不多時，物件出現或消失不會擠動人物。
// 最上面一列畫著矮牆，留到最後才放。
const objectCells = (room: Rect) => rankedCells(room, (dx, dy) => (dy ? 3 - standingRank(dx, dy) : 4));
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const key = (cell: Cell) => cell.x + ',' + cell.y;

export function placeLayout(world: Pick<World, 'configuration' | 'characters' | 'objects'>, placeId: string): PlaceLayout {
  const regions = worldRegions(world).filter(region => region.location === placeId);
  if (!regions.length) return { cols: 0, rows: 0, rooms: [], characters: [], objects: [] };
  const roomIds = new Set(regions.map(region => region.id));
  // 人物的房間對不到這個場所時站在入口房間，畫面上不會少人。
  const occupants = new Map<string, string[]>(regions.map(region => [region.id, []]));
  for (const person of world.characters) {
    if (person.location !== placeId || person.plan?.journey) continue;
    occupants.get(person.region && roomIds.has(person.region) ? person.region : regions[0].id)!.push(person.id);
  }
  // 物件的顯示範圍與清單檢視相同：仍存在的才顯示，開局標為隱藏的也照樣顯示（隱藏是針對 NPC 的認知）。
  // 沒人持有的放在所屬房間的地上；被持有的不佔格，跟著持有者。
  const floor = new Map<string, string[]>(regions.map(region => [region.id, []]));
  const holding = new Map<string, string[]>();
  for (const object of world.objects ?? []) {
    if (object.lifecycle !== 'active') continue;
    if (object.holder === null) floor.get(object.region)?.push(object.id);
    else holding.set(object.holder, [...(holding.get(object.holder) ?? []), object.id]);
  }

  const rooms: RoomLayout[] = [];
  let x = 0, y = 0, rowHeight = 0, cols = 0;
  regions.forEach((region, index) => {
    if (index && index % roomsPerRow === 0) { x = 0; y += rowHeight; rowHeight = 0; }
    // 人物與物件加起來放不下時房間往下加大，不讓任何一個重疊或消失。
    const h = Math.max(defaultRoom.h, Math.ceil((occupants.get(region.id)!.length + floor.get(region.id)!.length) / defaultRoom.w));
    rooms.push({ id: region.id, name: region.name, x, y, w: defaultRoom.w, h });
    x += defaultRoom.w; rowHeight = Math.max(rowHeight, h); cols = Math.max(cols, x);
  });

  // 物件先佔格，人物站剩下的空格。物件依世界內的保存順序（也就是產生的先後）排，
  // 執行中新產生的物件排在最後、放進空格，不會把原有的物件擠到別格。
  const objects = rooms.flatMap(room => {
    const cells = objectCells(room);
    return floor.get(room.id)!.map((id, index) => ({ id, roomId: room.id, ...cells[index] }));
  });
  const taken = new Set(objects.map(key));
  const characters = rooms.flatMap(room => {
    const cells = standingCells(room).filter(cell => !taken.has(key(cell)));
    // 人物依代號排序，世界內人物的保存順序不影響誰站哪一格。
    return [...occupants.get(room.id)!].sort(byId).map((id, index) => ({ id, roomId: room.id, ...cells[index], holding: [...(holding.get(id) ?? [])].sort(byId) }));
  });
  return { cols, rows: y + rowHeight, rooms, characters, objects };
}
