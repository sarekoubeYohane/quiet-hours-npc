import { ZodError, type ZodIssue } from 'zod';
import { CharacterTemplateValidationError } from './character-templates';
import { DecisionFieldError } from './decision-field-error';
import { redactDiagnosticText } from './diagnostic-redaction';
import { requestModel, type ModelService } from './model-adapter';
import type { ModelTaskContent, ReplyVerdict } from './model-task';

/**
 * 製作工作的回覆在哪一步被拒絕（#418）。`message` 只有原因本身，不含工作名稱；給使用者的整句由 `setupFailure` 組成。
 * `fixable`：只看回覆與當初送出的輸入就能判定、可以把原因回送給模型的失敗（第 2 類）。
 * 超過大小上限與套用到世界時的失敗不可修正（第 3 類）。判定把不可修正的失敗標成 `final`，模型任務 module 就不重問。
 */
export class SetupReplyError extends Error {
  constructor(readonly step: '解析' | '驗證' | '套用', reason: string, readonly fixable = false) { super(reason); }
}

const typeNames: Record<string, string> = { string: '字串', number: '數字', integer: '整數', boolean: 'true 或 false', array: '陣列', object: '物件', null: 'null' };
const sized = (issue: { type: string }) => issue.type === 'string' ? ' 字元' : issue.type === 'array' ? ' 項' : '';
function expectedBy(issue: ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type': return typeNames[issue.expected] ?? issue.expected;
    case 'too_big': return `最多 ${issue.maximum}${sized(issue)}`;
    case 'too_small': return `至少 ${issue.minimum}${sized(issue)}`;
    case 'unrecognized_keys': return '省略未定義的欄位';
    case 'invalid_enum_value': return issue.options.join('、') + ' 其中之一';
    case 'invalid_string': return '符合格式的字串';
    default: return issue.message;
  }
}
/** schema 檢查的第一個問題轉成欄位診斷：路徑寫成 `a.b[0].c`，「收到」取回覆在該路徑的值。`note` 接在預期之後。 */
export function zodFieldError(error: ZodError, candidate: unknown, note = ''): DecisionFieldError {
  const issue = error.issues[0];
  const field = issue.path.reduce<string>((text, key) => typeof key === 'number' ? `${text}[${key}]` : text ? `${text}.${key}` : key, '') || '$';
  const received = issue.path.reduce<unknown>((value, key) => value && typeof value === 'object' ? (value as Record<string | number, unknown>)[key] : undefined, candidate);
  return new DecisionFieldError(field, issue.code === 'unrecognized_keys' ? issue.keys : received, expectedBy(issue) + note);
}

/**
 * 製作工作共用的判定（#418）：大小上限 → 解析 JSON → `read` 驗證。
 * `read` 以 `DecisionFieldError` 或 `ZodError` 回報「哪個欄位、收到什麼、預期什麼」，判定回報的 `reason` 就是那一句欄位診斷
 * （以 `key` 遮罩），可以直接回送給模型。`read` 拋出的其他錯誤原樣交給模型任務 module 拋出（錯誤類別保留）。
 * `hideReceived`：回覆不落地的工作（人物卡判讀）只報欄位與預期，不帶收到的值。
 */
export const judgeReply = <T>(options: { limit?: number; bytes?: boolean; key?: string; hideReceived?: boolean }, read: (candidate: unknown) => T) => (reply: string): ReplyVerdict<T> => {
  const refuse = (step: SetupReplyError['step'], reason: string, fixable: boolean): ReplyVerdict<T> => ({ valid: false, reason, final: !fixable, error: new SetupReplyError(step, reason, fixable) });
  const secrets = [options.key ?? ''];
  const diagnose = (issue: DecisionFieldError) => options.hideReceived ? redactDiagnosticText(`欄位 ${issue.field}：預期 ${issue.expected}。`, secrets) : issue.diagnostic(secrets);
  const size = new TextEncoder().encode(reply).length;
  if (options.limit !== undefined && (options.bytes ? size : reply.length) > options.limit) return refuse('解析', '回覆超過大小上限。', false);
  let candidate: unknown;
  try { candidate = JSON.parse(reply); }
  catch { return refuse('解析', diagnose(new DecisionFieldError('$', `無法解析的文字（${size} bytes）`, '有效的 JSON 物件')), true); }
  try { return { valid: true, value: read(candidate) }; }
  catch (error) {
    const issue = error instanceof ZodError ? zodFieldError(error, candidate) : error;
    if (issue instanceof DecisionFieldError) return refuse('驗證', diagnose(issue), true);
    // 其餘錯誤不可修正；例外是補寫後初始記憶超量（#418 決定 C：歸第 2 類，錯誤類別照舊）。
    return error instanceof Error ? { valid: false, reason: error.message, final: !(error instanceof CharacterTemplateValidationError), error } : { valid: false, reason: String(error), final: true };
  }
};

const setupRepairInstruction = (reason: string) => JSON.stringify({ validationFailed: true, validationError: reason, instruction: '你上一份回覆沒有通過檢查，尚未被採用，設定沒有任何改變。validationError 是檢查訊息。請維持原本的內容，只修正 validationError 指出的問題，依同一份契約重新回傳完整的 JSON。' });
/**
 * 製作工作的格式修正（#419）：替任務內容加上 `repair`。回送給模型的原回覆上限 = 該工作的輸出 token 上限 × 4 字元（#411），
 * 由這裡計算，各工作不另外寫數字；修正說明是製作工作共用的一份。要不要重問由模型任務 module 決定（建置開啟格式修正、判定沒有標成 `final`、還沒重問過）。
 */
export const repairable = <T>(content: ModelTaskContent<T> & { maxOutputTokens: number }): ModelTaskContent<T> => ({ ...content, repair: { echoLimit: content.maxOutputTokens * 4, instruct: setupRepairInstruction } });

/** 不經模型任務 module、直接呼叫模型傳輸的舊入口共用；只剩量測腳本使用（#411 第 5 段收尾）。 */
export async function askDirectly<T>(task: ModelTaskContent<T>, service: ModelService, options: Parameters<typeof requestModel>[3]): Promise<T> {
  const verdict = await task.judge(await requestModel(service, task.messages, task.contract, { ...options, maxOutputTokens: task.maxOutputTokens }));
  if (verdict.valid) return verdict.value;
  // 舊入口只問一次；製作工作的判定不會要求續答。
  throw 'reason' in verdict ? verdict.error ?? Error(verdict.reason) : Error('舊入口不支援續答。');
}
