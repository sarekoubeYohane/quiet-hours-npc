import { getGitHubUser } from '@/lib/auth';
import { characterDraftForClient } from '@/lib/character-drafts';
import { loadCharacterDraft, writeCharacterDraft } from '@/lib/character-draft-store';
import { characterFormationIssue, formCardValues } from '@/lib/character-formation';
import { readCardAssessment } from '@/lib/character-card-store';
import { isCardAppearance, validCardAllocation } from '@/lib/character-cards';
import { acceptHostOperation } from '@/lib/host-operations';
import { accountWorkspaceBinding } from '@/lib/world-saves';
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:Request){
 const origin=new URL(request.url).origin;if(request.headers.get('origin')!==origin)return reply({error:'請從人物頁操作。'},403);
 try{
  const user=await getGitHubUser();if(!user)return reply({error:'請先登入。'},401);
  const raw=await request.text();if(raw.length>3000)return reply({error:'形成操作內容過長。'},400);
  let parsed:unknown;try{parsed=JSON.parse(raw);}catch{return reply({error:'請提供有效的形成操作。'},400);}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return reply({error:'形成操作格式無效。'},400);
  const input=parsed as {id?:string;version?:number;action?:string;values?:unknown;appearanceKey?:unknown;operationId?:string;operationScope?:string;worldContext?:string};
  if(typeof input.id!=='string'||!Number.isSafeInteger(input.version)||input.version!<0)return reply({error:'草稿身分或版本無效。'},400);
  if(input.operationScope!=='account-operations:'+user.userId)return reply({error:'原帳號已變更，原輸入未同步。',scopeMismatch:true},409);
  let draft=await loadCharacterDraft(user.userId,input.id);if(!draft)return reply({error:'找不到本帳號的建角草稿。'},404);
  if(input.action==='reroll'){
   if(Object.keys(input).sort().join(',')!=='action,id,operationId,operationScope,version'||typeof input.operationId!=='string'||!/^\d{13}:[0-9a-f-]{36}$/.test(input.operationId))return reply({error:'重骰操作身分無效。'},400);
   if(draft.lastReroll?.operationId===input.operationId){
    if(draft.lastReroll.inputVersion!==input.version)return reply({error:'重骰操作版本不符，請核對原操作。'},409);
    return reply({draft:characterDraftForClient(draft,user.userId)});
   }
   if(draft.completedCard)return reply({error:'完成人物卡已固定，不能重骰；既有世界不會變更。'},409);
   if(!draft.formation||draft.pendingFormation||draft.pendingGeneration)return reply({error:'請先完成原人物形成操作，再決定是否重骰。'},409);
   if(draft.version!==input.version)return reply({error:'另一頁已修改人物，請重新核對；尚未重骰。'},409);
   const assessment=draft.formation.operationId&&await readCardAssessment(user.userId,draft.id,draft.formation.operationId);
   if(!assessment)return reply({error:'原背景判讀暫時無法取得；原數值保留，尚未重骰。'},409);
   const formation={...formCardValues(assessment),operationId:draft.formation.operationId,inputVersion:draft.formation.inputVersion};
   const saved=await writeCharacterDraft(user.userId,{...draft,formation,lastReroll:{operationId:input.operationId,inputVersion:input.version!,count:(draft.lastReroll?.count??0)+1}});
   if(saved)return reply({draft:characterDraftForClient(saved,user.userId)});
   const current=await loadCharacterDraft(user.userId,draft.id);
   if(current?.lastReroll?.operationId===input.operationId&&current.lastReroll.inputVersion===input.version)return reply({draft:characterDraftForClient(current,user.userId)});
   return reply({error:'重骰版本衝突，原資料未覆寫；請重新核對。'},409);
  }
  if(input.action==='allocate'){
   if(input.operationScope!=='account-operations:'+user.userId)return reply({error:'原帳號已變更，請回原帳號恢復配點。'},409);
   if(Object.keys(input).some(key=>!['action','id','operationScope','values','version','appearanceKey'].includes(key))||!draft.formation||!validCardAllocation(input.values,draft.formation))return reply({error:'五項總分必須保持本次已保存總分，且各項在合法上下限內；容量不可交換。'},400);
   if(input.appearanceKey!=null&&!isCardAppearance(input.appearanceKey))return reply({error:'請選擇圖庫中的人物圖。'},400);
   // 舊客戶端不帶此欄位時沿用既有選擇；明示 null 才選回通用人形。
   const appearanceKey=input.appearanceKey===undefined?draft.appearanceKey:input.appearanceKey??undefined;
   if(draft.completedCard)return reply({error:'完成人物卡不可修改，請另建人物。'},409);
   if((draft.version===input.version||draft.version===input.version!+1)&&draft.appearanceKey===appearanceKey&&JSON.stringify(draft.formation.values)===JSON.stringify(input.values))return reply({draft:characterDraftForClient(draft,user.userId)});
   if(draft.version!==input.version)return reply({error:'另一頁已修改配點，原輸入已保留，請重新核對。'},409);
   const saved=await writeCharacterDraft(user.userId,{...draft,appearanceKey,formation:{...draft.formation,values:input.values}});
   return saved?reply({draft:characterDraftForClient(saved,user.userId)}):reply({error:'配點版本衝突，原輸入已保留。'},409);
  }
  if(input.operationScope!=='account-operations:'+user.userId)return reply({error:'原帳號已變更，請先回原帳號恢復形成。'},409);
  if(draft.formation)return reply({draft:characterDraftForClient(draft,user.userId)});
  if(input.action!==undefined||Object.keys(input).some(key=>!['id','version','operationId','operationScope','worldContext'].includes(key))||typeof input.operationId!=='string'||!/^\d{13}:[0-9a-f-]{36}$/.test(input.operationId)||typeof input.operationScope!=='string'||input.worldContext!==undefined&&typeof input.worldContext!=='string')return reply({error:'形成操作身分無效。'},400);
  if(draft.pendingGeneration)return reply({error:'請先恢復原文字補完操作，再確認形成。'},409);
  if(!draft.pendingFormation){
   if(draft.version!==input.version)return reply({error:'另一頁已修改文字，形成前請重新核對。'},409);
   const issue=characterFormationIssue(draft);if(issue)return reply({error:issue},400);
   const claimed=await writeCharacterDraft(user.userId,{...draft,pendingFormation:{operationId:input.operationId,operationScope:input.operationScope,worldContext:input.worldContext,inputVersion:draft.version}});
   if(!claimed)return reply({error:'另一頁已先開始操作，請恢復原形成結果。'},409);draft=claimed;
  }
  const pending=draft.pendingFormation!;
  if(pending.operationId!==input.operationId||pending.inputVersion!==input.version)return reply({error:'已有形成操作，請先恢復原操作。',draft:characterDraftForClient(draft,user.userId)},409);
  const response=await acceptHostOperation({accountId:user.userId,binding:accountWorkspaceBinding(user.userId),body:{operation:'assess-character-card',mode:'demo',operationId:pending.operationId,operationScope:pending.operationScope,worldContext:pending.worldContext,target:draft.id}});
  const result=response.body as {error?:string;retryable?:boolean;operationUncertain?:boolean;operationSettled?:boolean;modelSettingsRequired?:boolean;scopeMismatch?:boolean;contextMismatch?:boolean};
  if(response.status<200||response.status>299){
   if(!result.retryable&&!result.operationUncertain&&(result.operationSettled||result.scopeMismatch||result.contextMismatch||[400,401,403,404,422].includes(response.status))){const next={...draft};delete next.pendingFormation;const cleared=await writeCharacterDraft(user.userId,next);return reply({...result,error:result.error||'尚未形成，原文字已保留。',...(cleared?{draft:characterDraftForClient(cleared,user.userId)}:{})},response.status);}
   return reply({...result,error:result.error||'形成結果尚未確認，請恢復原操作。',draft:characterDraftForClient(draft,user.userId)},response.status);
  }
  const assessment=await readCardAssessment(user.userId,draft.id,pending.operationId);if(!assessment)return reply({error:'已受理的判讀結果尚無法讀取，請恢復原操作；不會重新派送。',draft:characterDraftForClient(draft,user.userId)},503);
  const formed=await writeCharacterDraft(user.userId,{...draft,pendingFormation:undefined,formation:{...formCardValues(assessment),operationId:pending.operationId,inputVersion:pending.inputVersion}});
  if(formed)return reply({draft:characterDraftForClient(formed,user.userId)});
  const current=await loadCharacterDraft(user.userId,draft.id);if(current?.formation)return reply({draft:characterDraftForClient(current,user.userId)});
  return reply({error:'形成提交版本衝突，原結果未覆寫；請恢復原操作。'},409);
 }catch{return reply({error:'形成保存結果尚未確認，原輸入已保留；請恢復原操作，勿另建請求。',operationUncertain:true},503);}
}
