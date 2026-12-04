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
// 第三層從人物回饋（npc-feedback）拿掉的欄位；活動、安排、需求與意圖保留。
export const actorHistoryKeys = ['memories', 'observations', 'shortTerm'] as const;

type OmissionView = { gap?: unknown; gaps?: unknown; omittedOriginalBytes?: unknown };
const gapsOf = (trace: OmissionView) => Array.isArray(trace.gaps) ? trace.gaps : [];
const fieldLayer = { worldSnapshot: traceOmissionLayers[0].gap, requestBody: traceOmissionLayers[1].gap } as const;

// 派送缺這個欄位，是不是因為單筆上限被省略（而不是本來就沒存）。
export function omittedByLimit(trace: OmissionView, field: keyof typeof fieldLayer): boolean {
  return trace.gap === traceSkeletonGap || gapsOf(trace).includes(fieldLayer[field]);
}

// 資料缺口清單裡的單筆上限代碼改用中文顯示；其他缺口代碼照原樣。
export function traceGapLabel(gap: string): string {
  if (gap === traceSkeletonGap) return '因單筆上限只剩骨架';
  const layer = traceOmissionLayers.find(item => item.gap === gap);
  return layer ? `因單筆上限省略：${layer.label}` : gap;
}

// 給觀察者看的中文說明；沒有因上限省略時回 undefined。
export function traceOmissionNotice(trace: OmissionView): string | undefined {
  const size = typeof trace.omittedOriginalBytes === 'number' ? `${trace.omittedOriginalBytes.toLocaleString()} bytes` : '大小未記錄';
  const over = `這筆私有決策實錄保存時達到 ${size}，超過單筆上限 ${traceRecordLimitBytes.toLocaleString()} bytes`;
  // 舊版骨架與保存端直接退回的骨架不一定經過三層省略、也不一定有步驟與部署版本，所以不列舉骨架裡有什麼。
  if (trace.gap === traceSkeletonGap) return `${over}，只剩骨架；保留了哪些內容，以下方實際列出的步驟與派送收據為準。`;
  const omitted = traceOmissionLayers.filter(layer => gapsOf(trace).includes(layer.gap)).map(layer => layer.label);
  if (!omitted.length) return undefined;
  return `${over}，已依序省略：${omitted.join('、')}。模型回覆、失敗原因與格式修正都保留。`;
}
