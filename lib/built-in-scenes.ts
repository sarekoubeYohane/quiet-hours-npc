import type { SceneTemplate } from './scene-templates';

/**
 * Built-in scene templates added by #443. Pure content: rooms, connections,
 * objects and entry-rule defaults. Who lives or works there is chosen at the
 * opening, never here. Object ids are stable; artwork is matched to them (#451).
 *
 * Objects are furnishings only (no consumables), 3–6 per room and at most 20
 * per scene; tests/built-in-scene-rules.test.mjs guards those rules.
 */
export const builtInSceneTemplates: readonly SceneTemplate[] = [{
  id: 'apartment-studio',
  version: 1,
  shared: true,
  name: '公寓套房',
  note: '一個人住的小套房，房間帶一間浴室。',
  presentation: {
    rooms: { studio: { floor: 'floor-wood', wall: 'wall-plaster' }, bathroom: { floor: 'floor-tile', wall: 'wall-plaster' } },
    objects: {
      // 人物優先站在奇數欄、奇數列的格子；家具排在這些格子的旁邊，不排在正前方，人物的名字才不會被前面的家具蓋住。
      'mini-fridge': { art: 'fridge-small', cell: { x: 0, y: 1 } },
      wardrobe: { art: 'wardrobe', cell: { x: 1, y: 1 } },
      'desk-lamp': { art: 'lamp', cell: { x: 4, y: 1 } },
      'single-bed': { art: 'bed-single', cell: { x: 5, y: 1 } },
      chair: { art: 'chair', cell: { x: 2, y: 2 } },
      desk: { art: 'desk', cell: { x: 2, y: 3 } },
      toilet: { art: 'toilet', cell: { x: 2, y: 1 } },
      washbasin: { art: 'sink', cell: { x: 4, y: 1 } },
      shower: { art: 'shower', cell: { x: 5, y: 1 } },
    },
  },
  access: { building: 'residents', rooms: {} },
  rooms: [{ id: 'studio', name: '房間' }, { id: 'bathroom', name: '浴室' }],
  connections: [{ id: 'bathroom-door', name: '浴室門', rooms: ['studio', 'bathroom'], state: 'open' }],
  objects: [
    { id: 'single-bed', name: '單人床', roomId: 'studio', state: {} },
    { id: 'desk', name: '書桌', roomId: 'studio', state: {} },
    { id: 'chair', name: '椅子', roomId: 'studio', state: {} },
    { id: 'wardrobe', name: '衣櫃', roomId: 'studio', state: {} },
    { id: 'mini-fridge', name: '小冰箱', roomId: 'studio', state: {} },
    { id: 'desk-lamp', name: '檯燈', roomId: 'studio', state: { 電源: '關閉' } },
    { id: 'toilet', name: '馬桶', roomId: 'bathroom', state: {} },
    { id: 'washbasin', name: '洗手台', roomId: 'bathroom', state: {} },
    { id: 'shower', name: '淋浴間', roomId: 'bathroom', state: {} },
  ],
}];
