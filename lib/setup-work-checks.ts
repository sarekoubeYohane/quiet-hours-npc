import { BudgetExceeded } from './activities';
import { CharacterTemplateValidationError } from './character-templates';
import { prepareCity } from './city-creation';
import { setupTaskLabel } from './model-task';
import { SetupReplyError } from './model-task-replies';
import { openingArrangementInputIssue } from './opening-arrangement-model';
import { readArrangement, type ArrangementRequest, type ArrangementRow } from './opening-arrangement-store';
import type { OpeningDraft } from './opening-drafts';
import { openingResourcesInputIssue, validateOpeningResourceRequest } from './opening-resources';
import type { World } from './world';

/** 一次製作操作在做哪項製作工作；`arrange-resources` 是整理流程裡的開局備料。 */
export type SetupWork = 'opening-resources' | 'arrange-resources' | 'opening-arrangement' | 'opening-road-repair' | 'card-assessment' | 'character-generation' | 'initialize-city' | 'opening-relationships';
/** 各製作工作的模型任務名稱、失敗時保留了什麼，以及不可修正的失敗用的固定句。 */
const works: Record<SetupWork, { task: string; kept: string; fixed: string }> = {
  'opening-resources': { task: 'opening-resources', kept: '尚未新增物資；原世界與回合已保留。', fixed: '日常物資未能完整確認，尚未新增物資；原世界與回合已保留。' },
  'arrange-resources': { task: 'opening-resources', kept: '原設定已保留。', fixed: '開局備料未能完成，原設定已保留。' },
  'opening-arrangement': { task: 'opening-arrangement', kept: '原設定已保留。', fixed: 'AI 開局整理未能完成，原設定已保留。' },
  'opening-road-repair': { task: 'opening-road-repair', kept: '原設定已保留。', fixed: '補路建議未能完成，原設定已保留。' },
  'card-assessment': { task: 'card-assessment', kept: '尚未形成數值，原文字已保留。', fixed: '人物背景未能判讀，尚未形成數值，原文字已保留。' },
  'character-generation': { task: 'character-generation', kept: '原設定已保留。', fixed: '人物草稿未能生成，原設定已保留。' },
  'initialize-city': { task: 'initialize-city', kept: '原設定已保留。', fixed: '場所未能定稿，原設定已保留。' },
  'opening-relationships': { task: 'opening-relationships', kept: '原設定已保留。', fixed: '開局關聯未能整理，原設定已保留。' },
};

/**
 * 製作工作失敗時給使用者的錯誤（#418）。
 * 回覆在解析、驗證或套用時被拒絕：講明工作名稱、步驟與原因，例如
 * 「AI 開局整理的回覆驗證失敗：欄位 …：收到 …，預期 …。原設定已保留。」。
 * 預算已達上限與人物範本的驗證錯誤原樣顯示；其餘不可修正的失敗維持各工作固定的一句。
 */
export function setupFailure(error: unknown, work: SetupWork): Error {
  if (error instanceof BudgetExceeded || error instanceof CharacterTemplateValidationError) return error;
  const { task, kept, fixed } = works[work];
  return Error(error instanceof SetupReplyError ? `${setupTaskLabel(task)}的回覆${error.step}失敗：${error.message}${kept}` : fixed);
}

type Block = { error: string; status: 400 | 409 } | undefined;
const tooLarge = (error?: string): Block => error ? { error, status: 400 } : undefined;

/** prepare-opening-resources 受理前的檢查（#418 第 1 類）：世界前提或需求不合規定回 409，依據超出容量回 400。 */
export function resourcesBlock(world: World, request: unknown): Block {
  try { validateOpeningResourceRequest(world, request); } catch (error) { return { error: (error as Error).message, status: 409 }; }
  return tooLarge(openingResourcesInputIssue(world, request));
}

/**
 * arrange-opening 受理前的檢查（#418 第 1 類）：使用者輸入與世界前提不合規定時回傳要回應的原因，
 * 操作不受理、不派送、不產生用量。輸入過長回 400；前提已過期回 409。
 */
export async function arrangementBlock(accountId: string, world: World, arrangement: ArrangementRow): Promise<Block> {
  let requested: ArrangementRequest, snapshot: OpeningDraft;
  // 整理紀錄讀不出來不是使用者輸入的問題：放行，交給 run 照舊以固定句失敗。
  try { requested = JSON.parse(arrangement.request); snapshot = JSON.parse(arrangement.snapshot); } catch { return; }
  if (requested.purpose === 'resources') {
    const { world: candidate } = await prepareCity(accountId, snapshot.body.city, world, snapshot.sources);
    if (!candidate) return { error: '請先完成起點與物資配置。', status: 409 };
    delete candidate.openingResources;
    return tooLarge(openingResourcesInputIssue(candidate, requested.resourceRequest ?? ''));
  }
  if (requested.repairOf) {
    const source = await readArrangement(accountId, arrangement.draft_id, requested.repairOf.operationId);
    return !source?.result || source.revision !== requested.repairOf.version ? { error: '補路依據已變更。', status: 409 } : undefined;
  }
  return tooLarge(openingArrangementInputIssue(snapshot, requested));
}
