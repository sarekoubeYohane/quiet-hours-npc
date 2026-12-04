// 私有決策實錄超過單筆上限時依序省略的內容（#382、ADR 0004 的 2026-12-04 修訂）。
// 依「能否從別處重建」排序；一旦降到上限以下就停，仍超限才退回骨架。
// 分析頁與保存端共用這份清單，所以這裡不引用任何伺服器端模組。
export const traceRecordLimitBytes = 1024 * 1024;
export const traceSkeletonGap = 'single-record-limit';
export const traceOmissionLayers = [
  { gap: 'world-snapshots-omitted', label: '每次派送的世界快照' },
  { gap: 'request-bodies-omitted', label: '送給模型的請求本文' },
  { gap: 'result-and-actor-history-omitted', label: '回合結束時的世界快照，以及人物回饋中的記憶、觀察與短期經歷' },
] as const;
export type TraceOmissionGap = typeof traceOmissionLayers[number]['gap'];
// 第三層從人物回饋（npc-feedback）拿掉的欄位；活動、安排、需求與意圖保留。
export const actorHistoryKeys = ['memories', 'observations', 'shortTerm'] as const;

type OmissionView = { gap?: unknown; gaps?: unknown; omittedOriginalBytes?: unknown };
const gapsOf = (trace: OmissionView) => Array.isArray(trace.gaps) ? trace.gaps : [];
const fieldLayer = { worldSnapshot: 'world-snapshots-omitted', requestBody: 'request-bodies-omitted' } as const;

// 派送缺這個欄位，是不是因為單筆上限被省略（而不是本來就沒存）。
export function omittedByLimit(trace: OmissionView, field: keyof typeof fieldLayer): boolean {
  return trace.gap === traceSkeletonGap || gapsOf(trace).includes(fieldLayer[field]);
}

// 給觀察者看的中文說明；沒有因上限省略時回 undefined。
export function traceOmissionNotice(trace: OmissionView): string | undefined {
  const size = typeof trace.omittedOriginalBytes === 'number' ? `${trace.omittedOriginalBytes.toLocaleString()} bytes` : '大小未記錄';
  const over = `這筆私有決策實錄保存時達到 ${size}，超過單筆上限 ${traceRecordLimitBytes.toLocaleString()} bytes`;
  if (trace.gap === traceSkeletonGap) return `${over}；省略三層內容後仍超過，只剩骨架：步驟的種類與時間、失敗原因的分類、派送收據、已知用量與部署版本。`;
  const omitted = traceOmissionLayers.filter(layer => gapsOf(trace).includes(layer.gap)).map(layer => layer.label);
  if (!omitted.length) return undefined;
  return `${over}，已依序省略：${omitted.join('、')}。模型回覆、失敗原因與格式修正都保留。`;
}
