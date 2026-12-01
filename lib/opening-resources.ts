import { z } from 'zod';
import { canSee } from './perception';
import { requestModel, type ModelService } from './model-adapter';
import type { ModelTask } from './model-task';
import { judgeReply, repairable, SetupReplyError } from './model-task-replies';
import { customRoutinePlaces, dailyRoomAccessible, placeRoles, placeResponsibilities } from './daily-place-context';
import { finiteSourceScope, routineFiniteScopeMatches } from './routine-materials';
import { worldRegions } from './world-configuration';
import type { SceneSupply } from './world-effects';
import type { World } from './world';

const identifier=z.string().min(1).max(120);
const explanation=z.string().trim().min(1).max(400);
const actors=z.array(identifier).min(1).max(12);
const provisionSchema=z.object({
  region:identifier,kind:z.enum(['water','food']),label:z.string().trim().min(1).max(80),
  portions:z.number().int().min(1).max(100),responsible:identifier,allowedTo:actors,reason:explanation,
}).strict();
export const resourcePlanSchema=z.object({
  supplies:z.array(provisionSchema).max(32),
  furnishingGrants:z.array(z.object({objectId:identifier,allowedTo:actors,reason:explanation}).strict()).max(32),
  unavailable:z.array(explanation).max(24),
}).strict();
export type OpeningResources={version:1;minute:number;supplies:{id:string;label:string;region:string;location:string;allowedTo:string[];responsible:string;reason:string}[];furnishingGrants:z.infer<typeof resourcePlanSchema>['furnishingGrants'];unavailable:string[]};
const string={type:'string'};
const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const array=(items:unknown)=>({type:'array',items});
const responseSchema=object({
  supplies:array(object({region:string,kind:{type:'string',enum:['water','food']},label:string,portions:{type:'integer'},responsible:string,allowedTo:array(string),reason:string})),
  furnishingGrants:array(object({objectId:string,allowedTo:array(string),reason:string})),unavailable:array(string),
});

export function validateOpeningResourceRequest(world:World,request:unknown):asserts request is string {
  if(!world.configuration||world.acceptance||world.turn!==0)throw Error('日常物資只能在自訂世界第 0 回合準備。');
  if(world.openingResources)throw Error('開局物資已確認；既有存量不會重複補貨。');
  if(typeof request!=='string'||request.length>1600)throw Error('請以 1600 字以內描述開局物資需求。');
}

function resourceInput(world:World,request:string){
  return {contractVersion:'opening-resources.v1',request,
    places:world.configuration!.locations.map(place=>({...place,
      responsibleActors:placeResponsibilities(world,place.id),
      rooms:worldRegions(world).filter(room=>room.location===place.id).map(room=>({...room,
        accessibleTo:world.characters.filter(actor=>dailyRoomAccessible(world,actor.id,room.id)).map(actor=>actor.id),
        privateFor:world.configuration!.privateRooms?.[room.id]??null,
      })),
    })),
    actors:world.characters.map(actor=>({id:actor.id,name:actor.name,location:actor.location,region:actor.region})),
    // Include exhausted, hidden and finite facts for authority; this is not NPC input.
    supplies:world.supplies||[],objects:world.objects||[],
  };
}

function category(item:{kind:string;consumable?:boolean}):'water'|'food'|undefined {
  if(item.kind==='drink')return 'water';
  if(item.kind==='food')return 'food';
}

function usableAtOpening(world:World,actorId:string,room:{id:string;location:string}):boolean {
  const actor=world.characters.find(actor=>actor.id===actorId);
  return !!actor&&dailyRoomAccessible(world,actorId,room.id)&&canSee(world,{...actor,region:room.id,location:room.location},room.id);
}

/** 回覆合乎契約但無法套用到世界：不可修正，留在 handler（#418 第 3 類），訊息講明是套用失敗。 */
export const unbound=(reason:string)=>new SetupReplyError('套用',reason);
// Bind the complete validated authoring result before changing any world facts.
function bindResources(world:World,reply:z.infer<typeof resourcePlanSchema>){
  const additions:SceneSupply[]=[],receipts:OpeningResources['supplies']=[],seen=new Set<string>();
  if((world.supplies?.length||0)+reply.supplies.length>128)throw unbound('開局供應超出容量。');
  for(const item of reply.supplies){
    const room=worldRegions(world).find(room=>room.id===item.region);
    if(!room||item.allowedTo.some(id=>!usableAtOpening(world,id,room)))throw unbound('物資必須放在使用者可通行且可見的房間。');
    if(item.responsible!=='world'&&!placeRoles(world,item.responsible,room.location).length)throw unbound('物資負責者必須是場所住戶、工作者、主人，或明示的背景管理者。');
    const key=JSON.stringify([item.region,item.kind]);
    const existing=[...world.supplies||[],...world.objects||[]];
    const subject=item.kind==='water'?'飲水':'即食食物';
    if(seen.has(key)||existing.some(source=>{
      const scope=finiteSourceScope(source);
      const sameCategory=category(source)===item.kind||routineFiniteScopeMatches(source,{sourceRole:'material',sourceSubject:subject,kind:null,background:null});
      return sameCategory&&(source.region===item.region||scope?.coverage==='location'&&worldRegions(world).find(region=>region.id===source.region)?.location===room.location);
    }))throw unbound('已有同類物資或明確有限來源，不能由開局準備替換或補回。');
    seen.add(key);
    const id='supply:'+crypto.randomUUID();
    additions.push({id,label:item.label,region:item.region,remaining:item.portions,owner:item.responsible,
      knownTo:[...new Set(item.allowedTo)],allowedTo:[...new Set(item.allowedTo)],
      kind:item.kind==='water'?'drink':'food',consumable:true,quantity:{amount:1,unit:'serving'},
      initialState:{ready:'yes',contents:item.kind==='water'?'drinking-water':'ready-to-eat',serving:'可直接取用及攝取，不需要另外的容器'},
      finiteScope:{version:1,coverage:'region',subject},
    });
    receipts.push({id,label:item.label,region:item.region,location:room.location,allowedTo:[...new Set(item.allowedTo)],responsible:item.responsible,reason:item.reason});
  }
  const granted=new Set<string>();
  for(const grant of reply.furnishingGrants){
    const item=world.objects?.find(object=>object.id===grant.objectId),room=worldRegions(world).find(room=>room.id===item?.region);
    if(!item||!room||item.kind!=='furnishing'||item.owner!=='world'||item.holder!==null||item.lifecycle!=='active'||item.hiddenAtOpening||granted.has(item.id)||
      grant.allowedTo.some(id=>!usableAtOpening(world,id,room)||!placeRoles(world,id,room.location).length))throw unbound('只能確認有場所身分者對可通行、可見、無人持有之公共陳設的日常使用權。');
    granted.add(item.id);
  }
  return {additions,receipts};
}

/** 送給模型的依據超出容量時回傳原因；受理前先檢查，不合規定就不派送（#418）。 */
export const openingResourcesInputIssue=(world:World,request:string,input=resourceInput(world,request))=>
  new TextEncoder().encode(JSON.stringify(input)).length>96000?'開局物資依據超出容量，未進行裁定。':undefined;

/** 「開局備料」這項模型任務的內容：訊息、回覆契約、輸出上限與對回覆的判定。世界前提不成立或依據超出容量時拋錯。 */
export function openingResourcesTask(world:World,request:string,key=''):Omit<ModelTask<ResourcePlan>,'name'> {
  validateOpeningResourceRequest(world,request);
  const input=resourceInput(world,request),issue=openingResourcesInputIssue(world,request,input);
  if(issue)throw Error(issue);
  return repairable({messages:[{role:'system',content:
    '你是開局天上意志，確認自訂場所為維持日常生活與工作已備妥的普通物資。這是第 0 回合的世界設定，不是 NPC 行動。依場所用途、住戶、工作者、主人、房間通行權和既有事實判斷；不要推進時間、分配行動或修改身體。只可新增真實的有限即食食物與可直接飲用的水，每處每類至多一個來源、1–100 份，總共至多 32 來源。水必須可直接飲用，不需要找杯子；食物必須即食且可直接取用。label 要清楚說明。allowedTo 是主人明確允許自行取用且知道位置的人；進得了商店不等於有權拿商品。可以確認店主提供的免費試吃或工作餐，不可假定未支援的購買流程。responsible 用場所實際負責者 id；無在場 NPC 主人時可用 world，reason 必須具體說明背景負責者及允許理由。不可新增任何已經有同類物資的房間，不可繞過缺貨、有限來源、隱藏或私人限制。冰箱、飲水機、桌面等陳設名字並非已有食物水的證據。furnishingGrants 只能確認住戶、工作者或主人對 world 擁有、非隱藏、無人持有的既有 furnishings 的使用權，例如自己的床與休息椅，不改物件或房間。supplies 與 grants 可以為空；無法配置的需求必須在 unavailable 列明原因。只輸出契約 JSON。'},
    {role:'user',content:JSON.stringify(input)}],contract:responseSchema,maxOutputTokens:6000,
    judge:judgeReply({limit:48000,bytes:true,key},candidate=>resourcePlanSchema.parse(candidate))});
}

/** 不經模型任務 module、直接呼叫模型傳輸的舊入口；只剩測試與量測腳本使用（#411 第 5 段收尾）。 */
export async function suggestOpeningResources(world:World,request:string,service:ModelService,options:Parameters<typeof requestModel>[3]){
  const task=openingResourcesTask(world,request);
  const verdict=await task.judge(await requestModel(service,task.messages,task.contract,{...options,maxOutputTokens:task.maxOutputTokens}));
  if(verdict.valid)return verdict.value;
  // 舊入口只問一次；這項任務的判定不會要求續答。
  throw Error('reason' in verdict?verdict.reason:'舊入口不支援續答。');
}

export type ResourcePlan=z.infer<typeof resourcePlanSchema>;

export function mapResourceActors(plan:ResourcePlan,resolve:(id:string)=>string):ResourcePlan {
  return {...plan,supplies:plan.supplies.map(item=>({...item,responsible:item.responsible==='world'?'world':resolve(item.responsible),allowedTo:item.allowedTo.map(resolve)})),
    furnishingGrants:plan.furnishingGrants.map(grant=>({...grant,allowedTo:grant.allowedTo.map(resolve)}))};
}

export function applyOpeningResources(world:World,reply:ResourcePlan){
  const {additions,receipts}=bindResources(world,reply);
  world.supplies=[...world.supplies||[],...additions];
  for(const grant of reply.furnishingGrants){const item=world.objects!.find(object=>object.id===grant.objectId)!;item.allowedTo=[...new Set([...item.allowedTo,...grant.allowedTo])];item.knownTo=[...new Set([...item.knownTo,...grant.allowedTo])];}
  world.routinePlaces=[...(world.routinePlaces||[]).filter(place=>place.purpose!=='custom'),...customRoutinePlaces(world).filter(place=>!world.routinePlaces?.some(existing=>existing.location===place.location&&existing.purpose!=='custom'))];
  world.openingResources={version:1,minute:world.minute,supplies:receipts,furnishingGrants:reply.furnishingGrants,unavailable:reply.unavailable};
}

export async function prepareOpeningResources(world:World,request:string,service:ModelService,options:Parameters<typeof requestModel>[3]) {
  applyOpeningResources(world,await suggestOpeningResources(world,request,service,options));
}
