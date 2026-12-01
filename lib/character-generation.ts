import { CharacterTemplateValidationError, initialMemoryCapacityError, characterDescriptionMaxLength, characterTemplateFieldNames, characterTemplateFields, readCharacterTemplateFields } from './character-templates';
import { requestModel, type ModelService } from './model-adapter';
import type { ModelTaskContent } from './model-task';
import { DecisionFieldError } from './decision-field-error';
import { askDirectly, judgeReply, repairable } from './model-task-replies';

export function readCharacterGeneration(value: unknown) {
  if (!value || typeof value !== 'object' || !('description' in value) || !('fields' in value)) return;
  const { description } = value;
  const fields = readCharacterTemplateFields(value.fields);
  if (!fields || typeof description !== 'string' || description.length > characterDescriptionMaxLength) return;
  if (!description.trim() && !characterTemplateFieldNames.some(field => fields[field].trim())) return;
  if (!characterTemplateFieldNames.some(field => fields[field] === '')) return;
  const purpose = 'purpose' in value && value.purpose === 'character-card' ? 'character-card' as const : undefined;
  return { description, fields, purpose };
}

type Generation = NonNullable<ReturnType<typeof readCharacterGeneration>>;

/** 「人物欄位補寫」這項模型任務的內容：訊息、回覆契約、輸出上限與對回覆的判定。 */
export function characterGenerationTask(input: Generation, key = ''): ModelTaskContent<Generation['fields']> {
  const fieldNames = input.purpose === 'character-card' ? characterTemplateFieldNames.filter(field => field !== 'startLocation') : characterTemplateFieldNames;
  const blank = fieldNames.filter(field => input.fields[field] === '');
  const filled = Object.fromEntries(fieldNames.filter(field => input.fields[field] !== '').map(field => [field, input.fields[field]]));
  const properties = Object.fromEntries(blank.map(field => [field, { type: 'string', description: characterTemplateFields[field].label }]));
  return repairable({ messages: [
    { role: 'system', content: '你協助玩家準備可編輯的人物範本。依描述及已填設定，只提議可填欄位。已填設定優先，即使很短或是「沒有」也不得重寫、擴寫或否定。保留描述中明示的事實；僅在沒有指定時補充相容內容。請回傳 JSON 物件，每個鍵對應一個可填欄位；明確寫無可用「沒有」，若仍應留空則回傳空字串。' },
    { role: 'user', content: JSON.stringify({ description: input.description, filled, blank }) },
  ], contract: { type: 'object', properties, required: blank, additionalProperties: false }, maxOutputTokens: 4096, judge: judgeReply({ limit: 32000, key }, parsed => {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new DecisionFieldError('$', parsed, '人物欄位的 JSON 物件');
  const candidate = parsed as Record<string, unknown>;
  const unknown = Object.keys(candidate).find(name => !Object.hasOwn(characterTemplateFields, name));
  if (unknown !== undefined) throw new DecisionFieldError(`$[${JSON.stringify(unknown)}]`, candidate[unknown], '省略人物範本以外的欄位');
  const result = { ...input.fields };
  for (const field of blank) {
    if (!Object.hasOwn(candidate, field)) continue;
    const value = candidate[field], { maxLength } = characterTemplateFields[field];
    if (typeof value !== 'string') throw new DecisionFieldError(field, value, '字串');
    if (value.length > maxLength) throw new DecisionFieldError(field, value, `最多 ${maxLength} 字元的字串`);
    result[field] = value;
  }
  // 已填的初始記憶在受理前就檢查過；走到這裡是補寫的內容太長。錯誤類別與訊息照舊顯示給使用者。
  const memoryError = initialMemoryCapacityError(result.initialMemories);
  if (memoryError) throw new CharacterTemplateValidationError(memoryError);
  return result;
  }) });
}

/** 不經模型任務 module、直接呼叫模型傳輸的舊入口；只剩量測腳本使用（#411 第 5 段收尾）。 */
export const generateCharacterFields = (input: Generation, service: ModelService, options: Parameters<typeof requestModel>[3]) => askDirectly(characterGenerationTask(input), service, options);
