import {protectOpeningStart} from './opening-starts';
import {z} from 'zod';
import {requestModel,type ModelService} from './model-adapter';
import type {ModelTaskContent} from './model-task';
import {DecisionFieldError} from './decision-field-error';
import {askDirectly,judgeReply,repairable,zodFieldError} from './model-task-replies';
import {cityDraftSchema} from './city-creation';
import {pairKey} from './city-finalization';
import type {OpeningDraft} from './opening-drafts';
import type {CityDraft} from './city-draft';
import {reviewRoomItems} from './opening-room-items';
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),label=z.string().trim().min(1).max(80);
const character=z.object({templateId:id,placeId:id,roomId:id,homeId:id.nullable(),homeRoomId:id.nullable(),workplaceIds:z.array(id).max(8),ownedPlaceIds:z.array(id).max(8)}).strict();
const connection=z.object({id,name:label,rooms:z.tuple([id,id]),state:z.enum(['open','closed','blocked'])}).strict();
const replySchema=z.object({characters:z.array(character).max(8),backgroundPeople:z.array(z.object({id,name:label}).strict()).max(8),relationships:z.array(z.object({from:id,to:id,targetType:z.enum(['character','background']),description:z.string().trim().min(1).max(256)}).strict()).max(32),accessGrants:z.array(z.object({placeId:id,roomId:id.nullable(),characterTemplateId:id}).strict()).max(128),finalization:z.object({spaces:z.array(z.object({placeId:id,rooms:z.array(z.object({id,name:label,privateFor:id.nullable()}).strict()).max(20),objects:z.array(z.object({id,roomId:id,name:label,state:z.array(z.object({key:z.string().min(1).max(80),value:z.string().min(1).max(256)}).strict()).max(16),hidden:z.boolean()}).strict()).max(80),connections:z.array(connection).max(40)}).strict()).max(8),walks:z.array(z.object({places:z.tuple([id,id]),minutes:z.number().int().min(1).max(180).nullable()}).strict()).max(28)}).strict()}).strict();
const checkedRoom=z.object({placeId:id,roomId:id}).strict();
const roomReplySchema=replySchema.extend({checkedRooms:z.array(checkedRoom).max(320).optional()});
const text={type:'string'},array=(items:unknown,maxItems:number)=>({type:'array',items,maxItems}),object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false}),nullableText={type:['string','null']};
const schema=object({characters:array(object({templateId:text,placeId:text,roomId:text,homeId:nullableText,homeRoomId:nullableText,workplaceIds:array(text,8),ownedPlaceIds:array(text,8)}),8),backgroundPeople:array(object({id:text,name:text}),8),relationships:array(object({from:text,to:text,targetType:{type:'string',enum:['character','background']},description:text}),32),accessGrants:array(object({placeId:text,roomId:nullableText,characterTemplateId:text}),128),finalization:object({spaces:array(object({placeId:text,rooms:array(object({id:text,name:text,privateFor:nullableText}),20),objects:array(object({id:text,roomId:text,name:text,state:array(object({key:text,value:text}),16),hidden:{type:'boolean'}}),80),connections:array(object({id:text,name:text,rooms:array(text,2),state:{type:'string',enum:['open','closed','blocked']}}),40)}),8),walks:array(object({places:array(text,2),minutes:{type:['integer','null']}}),28)})});
function preserve<T>(existing:T[],suggested:T[],key:(value:T)=>string){const values=new Map(existing.map(value=>[key(value),value]));for(const value of suggested)if(!values.has(key(value)))values.set(key(value),value);return [...values.values()];}
/** Fill blanks and add suggestions; the model cannot replace selected assets or explicit arrangements. 違反契約規則時以欄位診斷回報（#418）。 */
export function mergeOpeningSuggestion(draft:OpeningDraft,value:z.infer<typeof replySchema>):CityDraft {
 const original=draft.body.city;
 if(value.characters.length!==original.characters.length||new Set(value.characters.map(actor=>actor.templateId)).size!==value.characters.length||value.characters.some(actor=>!original.characters.some(old=>old.templateId===actor.templateId)))throw new DecisionFieldError('characters',value.characters.map(actor=>actor.templateId),'與已選人物卡一一對應、不重複的人物（AI 建議的人物必須與已選人物卡一致）');
 const characters=original.characters.map(actor=>{const next=value.characters.find(item=>item.templateId===actor.templateId)!;return {...actor,...protectOpeningStart(actor,next),...(actor.homeId?{}:next.homeId?{homeId:next.homeId}:{}),...(actor.homeRoomId?{}:next.homeRoomId?{homeRoomId:next.homeRoomId}:{}),workplaceIds:actor.workplaceIds?.length?[...actor.workplaceIds]:next.workplaceIds,ownedPlaceIds:actor.ownedPlaceIds?.length?[...actor.ownedPlaceIds]:next.ownedPlaceIds};});
 const spaces=(original.finalization?.spaces??[]).map(space=>structuredClone(space));
 for(const [index,proposed] of value.finalization.spaces.entries()){const at=`finalization.spaces[${index}]`,selection=original.places.find(place=>place.id===proposed.placeId);if(!selection)throw new DecisionFieldError(at+'.placeId',proposed.placeId,'已選場所的 ID（不能新增未選場所）');const source=draft.sources.scenes.find(scene=>scene.id===selection.templateId&&scene.version===selection.version);if(!source)throw Error('找不到已凍結的場所來源。');let old=spaces.find(space=>space.placeId===proposed.placeId);if(!old){old={placeId:proposed.placeId,rooms:[],objects:[],connections:[]};spaces.push(old);}
  old.rooms=preserve(old.rooms,proposed.rooms.filter(room=>!source.rooms.some(base=>base.id===room.id)).map(({privateFor,...room})=>({...room,...(privateFor?{privateFor}:{})})),room=>room.id);
  old.objects=preserve(old.objects,proposed.objects.filter(item=>!source.objects.some(base=>base.id===item.id)).map(item=>{const state=Object.fromEntries(item.state.map(row=>[row.key,row.value]));if(Object.keys(state).length!==item.state.length)throw new DecisionFieldError(`${at}.objects[${proposed.objects.indexOf(item)}].state`,item.state,'key 不重複的狀態');return {...item,state};}),item=>item.id);
  old.connections=preserve(old.connections,proposed.connections.filter(item=>!source.connections.some(base=>base.id===item.id)),item=>item.id);
 }
 const city={...original,characters,backgroundPeople:preserve(original.backgroundPeople??[],value.backgroundPeople,item=>item.id),relationships:preserve(original.relationships??[],value.relationships,item=>JSON.stringify([item.from,item.to,item.targetType])),accessGrants:preserve(original.accessGrants??[],value.accessGrants.map(({roomId,...grant})=>({...grant,...(roomId?{roomId}:{})})),item=>JSON.stringify([item.placeId,item.roomId,item.characterTemplateId])),finalization:{spaces,walks:preserve(original.finalization?.walks??[],value.finalization.walks,item=>pairKey(item.places))}};
 const parsed=cityDraftSchema.safeParse(city);if(!parsed.success)throw zodFieldError(parsed.error,city,'（與既有設定合併後超出開局的合法格式或容量）');return parsed.data;
}
type ArrangementWork={supplyRooms?:boolean;recommendRoads?:boolean};
type ArrangementProposal={city:CityDraft;roomItems?:ReturnType<typeof reviewRoomItems>};
const arrangementMessages=(draft:OpeningDraft,work:ArrangementWork)=>{
 const input={task:'opening-arrangement-v1',supplyRooms:work.supplyRooms,recommendRoads:work.recommendRoads,description:draft.body.description,city:draft.body.city,cards:draft.sources.cards,scenes:draft.sources.scenes};
 const messages=[{role:'system',content:'為使用者本次開局整理可查看修改的配置建議。只用提供的已選人物卡與場所實例；同源場所各自獨立，同住共用同一實例。起點的 placeOrigin、roomOrigin 標為 system 時可以提出替代。保留玩家選擇及來源不明的已填起點；手選場所只能建議該處房間，手選房間要保留所屬場所實例。保留住處、工作、所有權、關係、道路、許可、需求與精神電量；只補留白或新增不衝突建議。不可重建人物、改數值或來源範本。住處/工作/關係可不安排。若 recommendRoads 為 true，開局描述留白也要建議可步行路段，讓未明示隔離的各場所可分段互達；保留玩家既有道路與隔離。為 false 時不要新增道路。不得替玩家指定隔離。人物知情由程式按起點/角色/隱私決定，許可不代表物理通行、熟悉或同意。只回受限JSON，物件state為key/value陣列，新增房間/物件/門只放finalization；未指定可用空陣列/null，不輸出世界/骰/Key或程式。'},{role:'user',content:JSON.stringify(input)}];
 if(work.supplyRooms)messages[0].content+=' 本次已選逐房配置物品，即使開局描述留白，也要依每間房的名稱、用途及其現有物品補齊缺少的配置。將核對過的房間都列入 checkedRooms，包括已齊備而毋須新增的房間。只把該房缺少的物品列入 finalization.spaces[].objects。';
 else if(work.supplyRooms===false)messages[0].content+=' 本次未選逐房配置物品，請保持各房既有物件。';
 return messages;
};
/** 使用者選取的內容組成的輸入過長時回傳原因；受理前先檢查，不合規定就不派送（#418）。 */
export const openingArrangementInputIssue=(draft:OpeningDraft,work:ArrangementWork={},messages=arrangementMessages(draft,work))=>
 new TextEncoder().encode(JSON.stringify(messages)).length>88*1024?'開局整理輸入過長，請減少選取內容後另行明示操作。':undefined;
/** 「AI 開局整理」（含逐房配物與道路建議）這項模型任務的內容：訊息、回覆契約、輸出上限與對回覆的判定。輸入過長時拋錯。 */
export function openingArrangementTask(draft:OpeningDraft,work:ArrangementWork={},key=''):ModelTaskContent<ArrangementProposal> {
 const messages=arrangementMessages(draft,work),issue=openingArrangementInputIssue(draft,work,messages);
 if(issue)throw Error(issue);
 const outputSchema=work.supplyRooms?object({...schema.properties,checkedRooms:array(object({placeId:text,roomId:text}),320)}):schema;
 return repairable({messages,contract:outputSchema,maxOutputTokens:8192,judge:judgeReply({limit:100000,key},(candidate):ArrangementProposal=>{
 const suggestion=roomReplySchema.parse(candidate);
 if(work.supplyRooms===false)for(const space of suggestion.finalization.spaces)space.objects=[];
 if(work.recommendRoads===false)suggestion.finalization.walks=[];
 const city=mergeOpeningSuggestion(draft,suggestion);
 if(!work.supplyRooms)return {city};
 const roomItems=reviewRoomItems(draft,city,(suggestion.checkedRooms??[]));
 return {city,roomItems};
 })});
}
/** 不經模型任務 module、直接呼叫模型傳輸的舊入口；只剩量測腳本使用（#411 第 5 段收尾）。 */
export const arrangeOpening=(draft:OpeningDraft,service:ModelService,options:Parameters<typeof requestModel>[3],work:ArrangementWork={})=>askDirectly(openingArrangementTask(draft,work),service,options);
