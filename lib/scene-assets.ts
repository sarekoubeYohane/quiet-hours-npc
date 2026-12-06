import type { TemplatePresentation } from './scene-presentation';
import { sharedSceneTemplates } from './scene-templates';
import manifest from '@/public/scene-assets/manifest.json';
import type { World } from './world';
import { cityRegionId } from './world-configuration';

// 場景素材（#434、#451）。圖庫登記在 public/scene-assets/manifest.json，做法比照人物素材清單：
// 每張圖的檔案、尺寸、佔格、是否擋路、物件狀態對應的圖都寫在清單裡，新增素材只改清單，不必改畫面程式。
// 這裡的資料只給畫面用：不寫回世界、不經世界效果、不進 NPC 輸入。

type Image = { src: string; width: number; height: number; scale: number };
/** state 的值等於 value 時用這張圖；沒寫 value 表示這個狀態只要存在就符合。由上而下取第一條符合的。 */
type StateImage = { state: string; value?: string; src: string };
type ObjectEntry = Image & { footprint: { w: number; d: number }; blocking: boolean; anchorX?: number; baselineY: number; states?: StateImage[] };
type WallEntry = Image & { shownHeight: number; trimHeight: number; edgeColor: string };

/** 畫面上的大小：一個遊戲像素等於一個 CSS 像素，所以是檔案尺寸除以放大倍數。 */
const shown = (image: Image) => ({ width: image.width / image.scale, height: image.height / image.scale });
const entry = <T>(table: Record<string, T>, code: string | undefined) => (code && Object.hasOwn(table, code) ? table[code] : undefined);

export type ObjectArt = {
  code: string; width: number; height: number;
  /** 佔格（寬×深，單位是格）與是否擋路。 */
  footprint: { w: number; h: number }; blocking: boolean;
  /** 圖上對齊佔格水平中線的原生像素座標，預設取圖片中心。 */
  anchorX: number;
  /** 圖中不透明區域的底邊（遊戲像素，由上往下算）；畫面把這條線對到佔格的底邊。 */
  baselineY: number;
  /** 依物件狀態挑圖。 */
  src: (state: Record<string, string>) => string;
};
export function objectArt(code: string | undefined): ObjectArt | undefined {
  const item = entry<ObjectEntry>(manifest.objects, code);
  if (!item || !code) return undefined;
  const size = shown(item);
  return {
    code, ...size, footprint: { w: item.footprint.w, h: item.footprint.d }, blocking: item.blocking,
    anchorX: item.anchorX ?? size.width / 2, baselineY: item.baselineY,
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

export type SceneViewSource = {
  id: string; shared: boolean; objects: { id: string; roomId: string }[]; presentation?: TemplatePresentation;
};
export type PlacePresentation = {
  room: (regionId: string) => NonNullable<TemplatePresentation['rooms']>[string] | undefined;
  object: (objectId: string) => { art?: string; regionId?: string; cell?: { x: number; y: number }; flipped?: boolean } | undefined;
};

export function placePresentation(world: Pick<World, 'configuration' | 'objects'>, placeId: string, sources: readonly SceneViewSource[] = []): PlacePresentation {
  const rooms = new Map<string, NonNullable<TemplatePresentation['rooms']>[string]>();
  const items = new Map<string, NonNullable<ReturnType<PlacePresentation['object']>>>();
  for (const [origin, source] of Object.entries(world.configuration?.sceneSources ?? {})) {
    const template = (source.shared ? sharedSceneTemplates : sources).find(item => item.id === source.id && item.shared === source.shared);
    const data = template?.presentation;
    if (!template || !data) continue;
    if (origin === placeId) {
      for (const [id, room] of Object.entries(data.rooms ?? {})) rooms.set(cityRegionId(origin, id), room);
    }
    for (const object of template.objects) {
      const item = entry(data.objects ?? {}, object.id);
      if (item) items.set(origin + ':object:' + object.id, { ...item, regionId: cityRegionId(origin, object.roomId) });
    }
  }
  const byId = new Map(world.objects?.map(object => [object.id, object]));
  function artwork(id: string) {
    if (items.has(id)) return items.get(id);
    // 分割物沿用來源圖，位置仍由自己的房間決定。
    let object = byId.get(id);
    const seen = new Set<string>();
    while (object?.formation?.operation === 'separate') {
      if (seen.has(object.id)) return;
      seen.add(object.id);
      const authored = items.get(object.source);
      if (authored) return { art: authored.art, flipped: authored.flipped };
      const parent = byId.get(object.source);
      if (!parent) break;
      object = parent;
    }
    // 只為世界中形成的物件查種類。舊範本與開局追加的家具皆可保留通用圖。
    if (!object?.formation) return;
    const art = entry<string>(manifest.byKind, object.kind);
    if (art && Object.hasOwn(manifest.objects, art)) return { art };
  }
  return { room: id => rooms.get(id), object: artwork };
}
