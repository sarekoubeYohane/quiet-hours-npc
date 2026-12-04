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
}, {
  id: 'family-home', version: 1, shared: true, name: '家庭住宅',
  note: '一家人共住的住宅，客廳通往廚房、兩間臥室與浴室。',
  access: { building: 'residents', rooms: {} },
  rooms: [
    { id: 'living-room', name: '客廳' },
    { id: 'kitchen', name: '廚房' },
    { id: 'main-bedroom', name: '主臥室' },
    { id: 'second-bedroom', name: '次臥室' },
    { id: 'bathroom', name: '浴室' },
  ],
  connections: [
    { id: 'kitchen-door', name: '廚房門', rooms: ['living-room', 'kitchen'], state: 'open' },
    { id: 'main-bedroom-door', name: '主臥室門', rooms: ['living-room', 'main-bedroom'], state: 'open' },
    { id: 'second-bedroom-door', name: '次臥室門', rooms: ['living-room', 'second-bedroom'], state: 'open' },
    { id: 'bathroom-door', name: '浴室門', rooms: ['living-room', 'bathroom'], state: 'open' },
  ],
  objects: [
    { id: 'sofa', name: '沙發', roomId: 'living-room', state: {} },
    { id: 'coffee-table', name: '茶几', roomId: 'living-room', state: {} },
    { id: 'tv', name: '電視', roomId: 'living-room', state: { 電源: '關閉' } },
    { id: 'dining-table', name: '餐桌', roomId: 'living-room', state: {} },
    { id: 'bookcase', name: '書架', roomId: 'living-room', state: {} },
    { id: 'gas-stove', name: '瓦斯爐', roomId: 'kitchen', state: { 爐火: '關閉' } },
    { id: 'sink', name: '水槽', roomId: 'kitchen', state: {} },
    { id: 'fridge', name: '冰箱', roomId: 'kitchen', state: {} },
    { id: 'kitchen-counter', name: '流理台', roomId: 'kitchen', state: {} },
    { id: 'double-bed', name: '雙人床', roomId: 'main-bedroom', state: {} },
    { id: 'main-wardrobe', name: '主臥室衣櫃', roomId: 'main-bedroom', state: {} },
    { id: 'dressing-table', name: '梳妝台', roomId: 'main-bedroom', state: {} },
    { id: 'single-bed', name: '單人床', roomId: 'second-bedroom', state: {} },
    { id: 'desk', name: '書桌', roomId: 'second-bedroom', state: {} },
    { id: 'second-wardrobe', name: '次臥室衣櫃', roomId: 'second-bedroom', state: {} },
    { id: 'toilet', name: '馬桶', roomId: 'bathroom', state: {} },
    { id: 'washbasin', name: '洗手台', roomId: 'bathroom', state: {} },
    { id: 'bathtub', name: '浴缸', roomId: 'bathroom', state: {} },
  ],
}, {
  id: 'convenience-store', version: 1, shared: true, name: '便利商店',
  note: '賣場供顧客購物與內用，後方的倉庫供員工使用。',
  access: { building: 'public', rooms: { stockroom: 'workers' } },
  rooms: [
    { id: 'sales-floor', name: '賣場' },
    { id: 'stockroom', name: '倉庫' },
  ],
  connections: [
    { id: 'stockroom-door', name: '倉庫門', rooms: ['sales-floor', 'stockroom'], state: 'open' },
  ],
  objects: [
    { id: 'counter', name: '櫃檯', roomId: 'sales-floor', state: {} },
    { id: 'shelves', name: '貨架', roomId: 'sales-floor', state: {} },
    { id: 'refrigerated-case', name: '冷藏櫃', roomId: 'sales-floor', state: {} },
    { id: 'microwave', name: '微波爐', roomId: 'sales-floor', state: {} },
    { id: 'coffee-machine', name: '咖啡機', roomId: 'sales-floor', state: {} },
    { id: 'seating', name: '內用座位', roomId: 'sales-floor', state: {} },
    { id: 'stockroom-rack', name: '倉庫層架', roomId: 'stockroom', state: {} },
    { id: 'boxes', name: '紙箱堆', roomId: 'stockroom', state: {} },
    { id: 'cart', name: '推車', roomId: 'stockroom', state: {} },
    { id: 'staff-locker', name: '員工置物櫃', roomId: 'stockroom', state: {} },
  ],
}, {
  id: 'restaurant', version: 1, shared: true, name: '餐館',
  note: '用餐區對外開放，廚房供員工備餐。',
  access: { building: 'public', rooms: { kitchen: 'workers' } },
  rooms: [
    { id: 'dining-room', name: '用餐區' },
    { id: 'kitchen', name: '廚房' },
  ],
  connections: [
    { id: 'kitchen-door', name: '廚房門', rooms: ['dining-room', 'kitchen'], state: 'open' },
  ],
  objects: [
    { id: 'window-table', name: '靠窗餐桌', roomId: 'dining-room', state: {} },
    { id: 'wall-table', name: '靠牆餐桌', roomId: 'dining-room', state: {} },
    { id: 'order-counter', name: '點餐櫃檯', roomId: 'dining-room', state: {} },
    { id: 'drink-fridge', name: '飲料冰箱', roomId: 'dining-room', state: {} },
    { id: 'utensil-cabinet', name: '餐具櫃', roomId: 'dining-room', state: {} },
    { id: 'stove', name: '爐台', roomId: 'kitchen', state: { 爐火: '關閉' } },
    { id: 'sink', name: '水槽', roomId: 'kitchen', state: {} },
    { id: 'fridge', name: '冰箱', roomId: 'kitchen', state: {} },
    { id: 'prep-counter', name: '備料檯', roomId: 'kitchen', state: {} },
  ],
}];
