export const entryRules = ['public', 'residents', 'workers', 'private'] as const;
export type EntryRule = typeof entryRules[number];
export const entryRuleLabels: Record<EntryRule, string> = {
  public: '公開', residents: '本場所住戶', workers: '本場所員工', private: '僅個別授權',
};

export type EntryGrant = { placeId: string; roomId?: string; characterTemplateId: string };
export type EffectiveEntryRule = { rule: EntryRule; allowedActorIds: string[]; roomOverride?:true };
export type EntryPreview = {
  placeId: string; roomId?: string; rule: EntryRule; inherited?: boolean;
  allowed: { characterTemplateId: string; name: string }[];
};

export const maxEntryGrants = 96;

/** 開局草稿的場所可以改掉範本給的建築進入限制預設（#444）；填了不認得的值時回這句。 */
export const placeEntryRuleError = '場所的進入限制只能是' + entryRules.map(rule => entryRuleLabels[rule]).join('、') + '，請重新選擇。';
export function unknownPlaceEntryRule(input: unknown) {
  const places = (input as { body?: { city?: { places?: unknown } } } | null)?.body?.city?.places;
  return Array.isArray(places) && places.some(place => !!place && typeof place === 'object' && 'entryRule' in place &&
    !(entryRules as readonly unknown[]).includes((place as { entryRule: unknown }).entryRule));
}
