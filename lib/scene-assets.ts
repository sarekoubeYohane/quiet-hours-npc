import manifest from '@/public/scene-assets/manifest.json';
import type { World } from './world';
import { cityRegionId } from './world-configuration';

// 場景素材（#434、#451）。圖庫登記在 public/scene-assets/manifest.json，做法比照人物素材清單：
// 每張圖的檔案、尺寸、佔格、是否擋路、物件狀態對應的圖都寫在清單裡，新增素材只改清單，不必改畫面程式。
// 這裡的資料只給畫面用：不寫回世界、不經世界效果、不進 NPC 輸入。

type Image = { src: string; width: number; height: number; scale: number };
/** state 的值等於 value 時用這張圖；沒寫 value 表示這個狀態只要存在就符合。由上而下取第一條符合的。 */
type StateImage = { state: string; value?: string; src: string };
type ObjectEntry = Image & { footprint: { w: number; d: number }; blocking: boolean; baselineY: number; states?: StateImage[] };
type WallEntry = Image & { shownHeight: number; trimHeight: number; edgeColor: string };

/** 畫面上的大小：一個遊戲像素等於一個 CSS 像素，所以是檔案尺寸除以放大倍數。 */
const shown = (image: Image) => ({ width: image.width / image.scale, height: image.height / image.scale });
const entry = <T>(table: Record<string, T>, code: string | undefined) => (code && Object.hasOwn(table, code) ? table[code] : undefined);

export type ObjectArt = {
  code: string; width: number; height: number;
  /** 佔格（寬×深，單位是格）與是否擋路。 */
  footprint: { w: number; h: number }; blocking: boolean;
  /** 圖中不透明區域的底邊（遊戲像素，由上往下算）；畫面把這條線對到佔格的底邊。 */
  baselineY: number;
  /** 依物件狀態挑圖。 */
  src: (state: Record<string, string>) => string;
};
export function objectArt(code: string | undefined): ObjectArt | undefined {
  const item = entry<ObjectEntry>(manifest.objects, code);
  if (!item || !code) return undefined;
  return {
    code, ...shown(item), footprint: { w: item.footprint.w, h: item.footprint.d }, blocking: item.blocking, baselineY: item.baselineY,
    src: state => item.states?.find(rule => Object.hasOwn(state, rule.state) && (rule.value === undefined || state[rule.state] === rule.value))?.src ?? item.src,
  };
}
export type FloorArt = { code: string; src: string; width: number; height: number };
export function floorArt(code: string | undefined): FloorArt | undefined {
  const item = entry<Image>(manifest.floors, code);
  return item && code ? { code, src: item.src, ...shown(item) } : undefined;
}
/** shownHeight：矮牆在畫面上的高度，取牆圖最下面這一段（含踢腳板）；trimHeight：牆圖最上面的收邊，疊在矮牆頂端；edgeColor：左右與下緣牆線的顏色。 */
export type WallArt = FloorArt & { shownHeight: number; trimHeight: number; edgeColor: string };
export function wallArt(code: string | undefined): WallArt | undefined {
  const item = entry<WallEntry>(manifest.walls, code);
  return item && code ? { code, src: item.src, ...shown(item), shownHeight: item.shownHeight, trimHeight: item.trimHeight, edgeColor: item.edgeColor } : undefined;
}

// 哪個場景範本的房間與物件用哪張圖、擺在房間的哪一格（相對於房間左上角）。
// 這張表暫代 #434 第 3 段「場景範本的呈現欄位」：之後範本自己帶這些欄位時，改成從範本讀，這張表就可以刪掉。
type TemplatePresentation = {
  rooms: Record<string, { floor?: string; wall?: string }>;
  objects: Record<string, { art: string; roomId: string; cell?: { x: number; y: number } }>;
};
const templatePresentation: Record<string, TemplatePresentation> = {
  'apartment-studio': {
    rooms: { studio: { floor: 'floor-wood', wall: 'wall-plaster' }, bathroom: { floor: 'floor-tile', wall: 'wall-plaster' } },
    objects: {
      // 人物優先站在奇數欄、奇數列的格子；家具排在這些格子的旁邊，不排在正前方，人物的名字才不會被前面的家具蓋住。
      'mini-fridge': { art: 'fridge-small', roomId: 'studio', cell: { x: 0, y: 1 } },
      wardrobe: { art: 'wardrobe', roomId: 'studio', cell: { x: 1, y: 1 } },
      'desk-lamp': { art: 'lamp', roomId: 'studio', cell: { x: 4, y: 1 } },
      'single-bed': { art: 'bed-single', roomId: 'studio', cell: { x: 5, y: 1 } },
      chair: { art: 'chair', roomId: 'studio', cell: { x: 2, y: 2 } },
      desk: { art: 'desk', roomId: 'studio', cell: { x: 2, y: 3 } },
      toilet: { art: 'toilet', roomId: 'bathroom', cell: { x: 2, y: 1 } },
      washbasin: { art: 'sink', roomId: 'bathroom', cell: { x: 4, y: 1 } },
      shower: { art: 'shower', roomId: 'bathroom', cell: { x: 5, y: 1 } },
    },
  },
};

export type PlacePresentation = {
  /** 房間的地板與牆用哪張圖；沒登記就是 undefined，畫面用程式畫的通用地板與矮牆。 */
  room: (regionId: string) => { floor?: string; wall?: string } | undefined;
  /** 物件用哪張圖、範本指定在哪個房間的哪一格；對不到範本的物件（其他範本、執行中新產生的）是 undefined。 */
  object: (objectId: string) => { art: string; regionId: string; cell?: { x: number; y: number } } | undefined;
};
/** 場所來自哪個場景範本記在世界設定的 sceneSources；物件與房間的代號由場所代號加範本內的代號組成，可以直接對回範本。 */
export function placePresentation(world: Pick<World, 'configuration'>, placeId: string): PlacePresentation {
  const templateId = world.configuration?.sceneSources?.[placeId]?.id;
  const template = entry(templatePresentation, templateId);
  if (!template) return { room: () => undefined, object: () => undefined };
  const rooms = new Map(Object.entries(template.rooms).map(([id, room]) => [cityRegionId(placeId, id), room]));
  const objects = new Map(Object.entries(template.objects).map(([id, item]) => [placeId + ':object:' + id, { art: item.art, regionId: cityRegionId(placeId, item.roomId), cell: item.cell }]));
  return { room: id => rooms.get(id), object: id => objects.get(id) };
}
