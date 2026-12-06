import { defaultRoomSize as defaultRoom } from './scene-presentation';
import type { SceneViewSource } from './scene-assets';
import type { World } from './world';
import { arrangeRooms, mapConnections, roomLinks, type Cell, type Rect, type RoomLayout, type MapConnection } from './place-connections';
import { objectArt, placePresentation, type PlacePresentation } from './scene-assets';
import { worldRegions } from './world-configuration';

// 場所配置的純投影（#434、#438、#439、#451）：只讀世界，算出一個場所在俯視格子上的房間矩形、人物格子、
// 物件格子（含佔格與是否擋路），以及誰持有哪些物件。房間與物件用哪張圖也在這裡帶出代號，圖本身登記在素材清單。
// 呈現資料不寫回世界、不經世界效果、不進 NPC 輸入；同一個世界狀態每次算出相同結果。

// 以下數值都是暫定的，素材試拼後才定案（#434 待釐清）；要調整只改這裡。
export const tileSize = 48;


export type { Cell, Rect, RoomLayout } from './place-connections';
// holding：這個人物持有的物件代號（#439）。被持有的物件不佔格，畫在持有者身上。
export type CharacterCell = Cell & { id: string; roomId: string; holding: string[] };
// 放在房間地上的物件（#439）。x、y 是佔格的左上角，w、h 是佔格的寬與深；blocking 是擋不擋路；
// art 是素材代號（#451）。沒有對應素材的物件是單格、不擋路、沒有 art，畫面用通用替代圖。
export type ObjectCell = Rect & { id: string; roomId: string; blocking: boolean; art?: string; flipped?: boolean };
export type PlaceLayout = { cols: number; rows: number; rooms: RoomLayout[]; characters: CharacterCell[]; objects: ObjectCell[]; connections: MapConnection[] };

// 格子座標換成畫面位置只在這裡做。日後若改成斜角，換這個函式與牆的畫法即可（#434 視角決定）。
export function cellBox(cell: Cell & Partial<Pick<Rect, 'w' | 'h'>>) {
  return { left: cell.x * tileSize, top: cell.y * tileSize, width: (cell.w ?? 1) * tileSize, height: (cell.h ?? 1) * tileSize };
}

// 同一區內先站彼此隔一格的位置，人多了才補中間。
const standingRank = (dx: number, dy: number) => [3, 2, 1, 0][(dx % 2) * 2 + (dy % 2)];
function rankedCells(room: Rect, rank: (dx: number, dy: number) => number): Cell[] {
  const cells: (Cell & { rank: number })[] = [];
  for (let dy = 0; dy < room.h; dy++) for (let dx = 0; dx < room.w; dx++) cells.push({ x: room.x + dx, y: room.y + dy, rank: rank(dx, dy) });
  return cells.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x).map(({ x, y }) => ({ x, y }));
}
export function standingCells(room: Rect & { outdoor?: boolean; id?: string }, objects: readonly ObjectCell[] = []) {
  if (room.outdoor) return rankedCells(room, standingRank);
  // 人物頭部與高家具可能各自延伸到前一格。同一房間裡優先留出家具前後的一格。
  const besideFurniture = new Set<string>();
  for (const item of objects) {
    if (!item.blocking || item.roomId !== room.id) continue;
    for (let x = item.x; x < item.x + item.w; x++) {
      besideFurniture.add(key({ x, y: item.y - 1 }));
      besideFurniture.add(key({ x, y: item.y + item.h }));
    }
  }
  return rankedCells(room, (dx, dy) => {
    // 人物高過腳下的格子。室內先留出背牆與房名下方的一列，側牆與門檻也排在空曠地板之後。
    // 小房間與人潮仍可依序用到所有空格。
    const wallRank = dy === 0 ? 3 : dy === 1 ? 2 : (dx === 0 || dx === room.w - 1 || dy === room.h - 1) ? 1 : 0;
    const beside = besideFurniture.has(key({ x: room.x + dx, y: room.y + dy }));
    return wallRank * 8 + (beside ? 4 : 0) + standingRank(dx, dy);
  });
}
// 物件的順序與人物相反：先用人物最後才會站的格子，所以東西不多時，物件出現或消失不會擠動人物。
// 最上面一列畫著矮牆，留到最後才放。
const objectCells = (room: Rect) => rankedCells(room, (dx, dy) => (dy ? 3 - standingRank(dx, dy) : 4));
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const key = (cell: Cell) => cell.x + ',' + cell.y;

export function placeLayout(world: Pick<World, 'configuration' | 'characters' | 'objects' | 'scene'>, placeId: string, sources?: readonly SceneViewSource[]): PlaceLayout {
  const regions = worldRegions(world).filter(region => region.location === placeId);
  if (!regions.length) return { cols: 0, rows: 0, rooms: [], characters: [], objects: [], connections: [] };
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

  // 每個房間先排好物件再決定高度：人物與物件放不下時房間往下加大，不讓任何一個重疊或消失。
  const presentation = placePresentation(world, placeId, sources);
  const placed = new Map(regions.map(region => [region.id, placeRoomObjects(floor.get(region.id)!, occupants.get(region.id)!.length, presentation, region.id)]));

  const links = roomLinks(world, regions);
  const origins = new Map(regions.flatMap(region => {
    const origin = presentation.room(region.id)?.origin;
    return origin ? [[region.id, origin] as const] : [];
  }));
  const rooms = arrangeRooms(regions.map(region => {
    const art = presentation.room(region.id);
    return { id: region.id, name: region.name, x: 0, y: 0, w: (art?.size ?? defaultRoom).w, h: placed.get(region.id)!.h,
      ...(art?.floor ? { floor: art.floor } : {}), ...(art?.wall && !art.outdoor ? { wall: art.wall } : {}),
      ...(art?.outdoor ? { outdoor: true } : {}), ...(art?.rug ? { rug: art.rug } : {}) };
  }), links, origins);

  const objects = rooms.flatMap(room => placed.get(room.id)!.objects.map(item => ({ ...item, roomId: room.id, x: room.x + item.x, y: room.y + item.y })));
  // 人物站剩下的空格；家具佔用的每一格都不站人（多格的家具也一樣）。
  const taken = new Set(objects.flatMap(footprintCells).map(key));
  const characters = rooms.flatMap(room => {
    const cells = standingCells(room, objects).filter(cell => !taken.has(key(cell)));
    // 人物依代號排序，世界內人物的保存順序不影響誰站哪一格。
    return [...occupants.get(room.id)!].sort(byId).map((id, index) => ({ id, roomId: room.id, ...cells[index], holding: [...(holding.get(id) ?? [])].sort(byId) }));
  });
  const cols = Math.max(...rooms.map(r => r.x + r.w)), rows = Math.max(...rooms.map(r => r.y + r.h));
  return { cols, rows, rooms, characters, objects, connections: mapConnections(rooms, links) };
}

const footprintCells = (rect: Rect): Cell[] => Array.from({ length: rect.w * rect.h }, (_, index) => ({ x: rect.x + (index % rect.w), y: rect.y + Math.floor(index / rect.w) }));

// 排一個房間裡放在地上的物件，座標相對於房間左上角。佔格與是否擋路來自素材清單；沒有對應素材的物件是單格、不擋路。
// 範本指定了格子、而且還在原房間的物件先放到指定的格子；其餘依世界內的保存順序（也就是產生的先後）放進空格，
// 所以執行中新產生的物件排在最後，不會把原有的物件擠到別格。放不下、或剩下的空格不夠人物站時，房間加高一列重排。
export function placeRoomObjects(ids: string[], people: number, presentation: PlacePresentation, regionId: string) {
  const size = presentation.room(regionId)?.size ?? defaultRoom;
  const items = ids.map(id => {
    const spec = presentation.object(id), art = objectArt(spec?.art);
    return {
      id, w: Math.min(art?.footprint.w ?? 1, size.w), h: art?.footprint.h ?? 1, blocking: art?.blocking ?? false,
      ...(art ? { art: art.code } : {}), ...(art && spec?.flipped ? { flipped: true } : {}),
    };
  });
  const fixed = (id: string) => { const spec = presentation.object(id); return spec?.regionId === regionId ? spec.cell : undefined; };
  const area = items.reduce((sum, item) => sum + item.w * item.h, 0);
  for (let h = Math.max(size.h, Math.ceil((people + area) / size.w)); ; h++) {
    const room = { x: 0, y: 0, w: size.w, h }, taken = new Set<string>(), at = new Map<string, Cell>();
    const fits = (item: { w: number; h: number }, cell: Cell) => cell.x >= 0 && cell.y >= 0 && cell.x + item.w <= room.w && cell.y + item.h <= room.h
      && footprintCells({ ...cell, w: item.w, h: item.h }).every(part => !taken.has(key(part)));
    const put = (item: typeof items[number], cell: Cell) => { at.set(item.id, cell); for (const part of footprintCells({ ...cell, w: item.w, h: item.h })) taken.add(key(part)); };
    for (const item of items) { const cell = fixed(item.id); if (cell && fits(item, cell)) put(item, cell); }
    const anchors = objectCells(room);
    for (const item of items) {
      if (at.has(item.id)) continue;
      const cell = anchors.find(anchor => fits(item, anchor));
      if (cell) put(item, cell);
    }
    if (at.size < items.length || room.w * h - taken.size < people) continue;
    return { h, objects: items.map(item => ({ ...item, ...at.get(item.id)! })) };
  }
}
