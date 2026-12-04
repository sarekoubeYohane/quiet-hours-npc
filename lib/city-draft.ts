import type { OpeningKnowledge } from './opening-knowledge';
import type { CharacterTemplateFields } from './character-templates';
import type { EntryGrant, EntryPreview, EntryRule } from './entry-rules';

export const openingDescriptionMaxLength = 1600;
export const cityLimits = { places: 8, characters: 8, backgroundPeople: 8, relationships: 32 };
export type OpeningRelationship = { from: string; to: string; targetType: 'character' | 'background'; description: string };
export type FinalizedRoom = { id:string; name:string; privateFor?:string };
export type FinalizedObject = { id:string; roomId:string; name:string; state:Record<string,string>; hidden?:boolean };
export type FinalizedConnection = { id:string; name:string; rooms:[string,string]; state:'open'|'closed'|'blocked' };
export type CityWalk = { places:[string,string]; minutes:number|null };
export type CitySpace = { placeId:string; rooms:FinalizedRoom[]; objects:FinalizedObject[]; connections:FinalizedConnection[] };
export type CityFinalization = { spaces:CitySpace[]; walks:CityWalk[] };
export type CityDraft = {
  isolatedPlaceIds?: string[];
  /** entryRule：這次開局改掉範本給的建築進入限制預設（#444）；沒填就沿用範本。範本另設的個別房間不受影響。 */
  places: { id: string; templateId: string; version: number; name: string; entryRule?: EntryRule }[];
  characters: {
    templateId: string; version: number; placeId: string; roomId: string; homeId?: string; homeRoomId?: string;
    placeOrigin?: 'system' | 'player'; roomOrigin?: 'system' | 'player';
    openingNeeds?:import('./needs').NeedValues; openingFeelings?:Partial<Record<import('./needs').Need,number>>; mentalOpening?:import('./formal-mental-enablement').MentalOpeningInput; characterSetup?:import('./character-attributes').CharacterSetup; ownedPlaceIds?: string[]; workplaceIds?: string[]; homeDescription?: string; workDescription?: string;
  }[];
  backgroundPeople?: { id: string; name: string }[];
  relationships?: OpeningRelationship[];
  resourcePlan?:import('./opening-resources').ResourcePlan;
  finalization?: CityFinalization;
  accessGrants?: EntryGrant[];
};
export type CityPreview = {
  places: { id:string; name:string; templateName:string; rooms:FinalizedRoom[]; objects:(FinalizedObject & {room:string})[]; connections:FinalizedConnection[] }[];
  walks?: CityWalk[];
  characters: {
    templateId: string; name: string; place: string; room: string; home?: string; fields: CharacterTemplateFields;
    bedroom?: string; bedroomId?:string; openingKnowledge?:OpeningKnowledge; ownedPlaces?: string[]; workplaces?: string[];
  }[];
  backgroundPeople?: { id: string; name: string }[];
  relationships?: { from: string; to: string; description: string }[];
  access?: EntryPreview[];
  issues: string[];
  missingStarts?: number;
};
