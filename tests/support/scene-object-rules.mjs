// 內建場景範本的物件原則（#443 第 3、4 條）中可以機械檢查的部分。
// 房間類型只從現有資料辨認，不為此改場景範本的保存格式：
// - 臥室、廚房、浴室：看房間名稱（「主臥室」「次臥室」也算臥室）。
// - 單間住處：進入限制預設是「本場所住戶」而且沒有任何房間叫臥室的範本；
//   這種住處只要求浴室、廚房以外的房間裡有一張床。
const bed = /床(?!頭櫃)/, stove = /(?<!微波)爐/, sink = /水槽/, toilet = /馬桶/, basin = /洗手台/;
export const roomObjectRange = { min: 3, max: 6 }, sceneObjectLimit = 20;

/** 回傳這個範本違反的原則；空陣列表示符合。 */
export function objectRuleViolations(template) {
 const found = [];
 const inRoom = room => template.objects.filter(object => object.roomId === room.id).map(object => object.name);
 const need = (room, pattern, label) => { if (!inRoom(room).some(name => pattern.test(name))) found.push(`「${room.name}」沒有${label}`); };
 for (const room of template.rooms) {
  const count = inRoom(room).length;
  if (count < roomObjectRange.min || count > roomObjectRange.max) found.push(`「${room.name}」有 ${count} 件物件，應為 ${roomObjectRange.min} 到 ${roomObjectRange.max} 件`);
  if (/臥室/.test(room.name)) need(room, bed, '床');
  if (/廚房/.test(room.name)) { need(room, stove, '爐'); need(room, sink, '水槽'); }
  if (/浴室/.test(room.name)) { need(room, toilet, '馬桶'); need(room, basin, '洗手台'); }
 }
 if (template.objects.length > sceneObjectLimit) found.push(`整個場景有 ${template.objects.length} 件物件，上限 ${sceneObjectLimit} 件`);
 const dwelling = template.access?.building === 'residents';
 if (dwelling && !template.rooms.some(room => /臥室/.test(room.name))) {
  const living = template.rooms.filter(room => !/浴室|廚房/.test(room.name));
  if (!living.some(room => inRoom(room).some(name => bed.test(name)))) found.push('單間住處沒有床');
 }
 return found;
}
