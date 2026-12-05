'use client';
import { useEffect,useRef,useState } from 'react';
import { Button } from '@/components/ui/button';
import { cardAttributeLabels,cardAttributeNames,validCardAllocation,cardAppearanceKeys,type CardAppearance,type CardValues } from '@/lib/character-cards';
import { characterAssets } from '@/lib/character-assets';
import type { CharacterDraft } from '@/lib/character-drafts';
import { missingCharacterText } from '@/lib/character-drafts';
import { modelRoleReady,type ModelSettingsView } from '@/lib/model-settings';
import { accountScopeMismatch } from '@/lib/account-scope';
import { roundClientMs } from '@/lib/round-time-policy';
type Reply={draft?:CharacterDraft;error?:string;modelSettingsRequired?:boolean};
type RerollRequest={action:'reroll';id:string;version:number;operationId:string;operationScope:string};
class SaveFailure extends Error {constructor(message:string,readonly status:number){super(message);}}
export default function CharacterFormationControls({draft,onPrepare,onSaved,onBusy,onModels,disabled=false,onCompleted,completeLabel}:{disabled?:boolean;draft:CharacterDraft;onPrepare:()=>Promise<CharacterDraft|undefined>;onSaved:(draft:CharacterDraft)=>void;onBusy:(busy:boolean)=>void;onModels:(resume?:()=>Promise<void>)=>void;onCompleted?:(draft:CharacterDraft)=>Promise<void>;completeLabel?:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[allocation,setAllocation]=useState<CardValues>();
 const [selectedLook,setSelectedLook]=useState<CardAppearance|null>();
 const appearanceKey=draft.completedCard||selectedLook===undefined?draft.appearanceKey:selectedLook??undefined;
 const [confirmReroll,setConfirmReroll]=useState(false),[rerollPending,setRerollPending]=useState<RerollRequest>();
 const confirmHeading=useRef<HTMLParagraphElement>(null),resultHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(confirmReroll)confirmHeading.current?.focus();},[confirmReroll]);
 const pendingReroll=useRef<RerollRequest>(undefined),rerollRunning=useRef(false);
 const rerollStorage='quiet-hours:character-reroll:'+draft.accountScope+':'+draft.id;
 useEffect(()=>{
  try{
   const text=sessionStorage.getItem(rerollStorage);if(!text)return;
   const saved=JSON.parse(text) as RerollRequest;
   if(saved.action!=='reroll'||saved.id!==draft.id||saved.operationScope!==draft.accountScope||!Number.isSafeInteger(saved.version)||typeof saved.operationId!=='string')return;
   if(draft.lastReroll?.operationId===saved.operationId){sessionStorage.removeItem(rerollStorage);pendingReroll.current=undefined;setRerollPending(undefined);setError('');setNotice('已讀回原重骰保存結果，沒有另開重骰。');return;}
   pendingReroll.current=saved;setRerollPending(saved);
  }catch{/* A new operation must persist its recovery identity before dispatch. */}
 },[draft.id,draft.accountScope,draft.lastReroll?.operationId,rerollStorage]);
 function clearReroll(){pendingReroll.current=undefined;setRerollPending(undefined);try{sessionStorage.removeItem(rerollStorage);}catch{/* The stored identity is recognized on reload. */}}
 async function reroll(){
  if(busy||disabled||rerollRunning.current||!draft.accountScope)return;
  rerollRunning.current=true;setError('');setNotice('');
  let input=pendingReroll.current;
  if(!input){
   input={action:'reroll',id:draft.id,version:draft.version,operationId:Date.now()+':'+crypto.randomUUID(),operationScope:draft.accountScope};
   try{sessionStorage.setItem(rerollStorage,JSON.stringify(input));}catch{setError('無法保存重骰恢復資訊；請允許本分頁儲存後再試，尚未重骰。');rerollRunning.current=false;return;}
   pendingReroll.current=input;setRerollPending(input);
  }
  setConfirmReroll(false);working(true);
  try{
   const result=await post('/api/character-drafts/form',input);
   if(result.draft?.lastReroll?.operationId!==input.operationId)throw Error('重骰結果尚未確認。');
   clearReroll();resultHeading.current?.focus();setNotice('重骰結果已保存；請依本次總分重新確認配點。文字與背景判讀保留，沒有再次呼叫模型。');
  }catch(cause){
   const restored=await recover(false);
   if(restored?.lastReroll?.operationId===input.operationId){onSaved(restored);clearReroll();resultHeading.current?.focus();setNotice('已讀回原重骰保存結果，沒有另開重骰。');}
   else if(cause instanceof SaveFailure&&[400,409].includes(cause.status)&&restored){clearReroll();if(restored.version!==input.version)onSaved(restored);setError(cause.message);}
   else setError((cause instanceof Error?cause.message:'重骰回覆尚未確認。')+' 原數值仍顯示；請恢復原重骰操作，重試會沿用已保存結果。');
  }finally{rerollRunning.current=false;working(false);}
 }
 const key=JSON.stringify(draft.formation?.values);
 useEffect(()=>{queueMicrotask(()=>setAllocation(key?JSON.parse(key):undefined));},[key,draft.id,draft.lastReroll?.operationId]);
 function working(value:boolean){setBusy(value);onBusy(value);}
 async function post(path:string,input:object){const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(roundClientMs)});const body=await response.json() as Reply;if(body.draft&&response.status!==409){if(body.draft.accountScope!==draft.accountScope)throw new SaveFailure(accountScopeMismatch.error,409);onSaved(body.draft);}if(body.modelSettingsRequired)onModels();if(!response.ok)throw new SaveFailure(body.error||'保存結果尚未確認，請恢復原操作。',response.status);return body;}
 async function recover(apply=true){try{const response=await fetch('/api/character-drafts?accountScope='+encodeURIComponent(draft.accountScope??''));const data=await response.json() as {accountScope?:string;drafts?:CharacterDraft[]};const saved=data.drafts?.find(value=>value.id===draft.id);if(response.ok&&saved&&data.accountScope===draft.accountScope&&saved.accountScope===draft.accountScope){if(apply)onSaved(saved);return saved;}}catch{/* Original inputs remain visible; recovery never dispatches a model. */}}
 async function form(){if(busy)return;working(true);setError('');setNotice('');try{
   const current=await onPrepare();if(!current)return;
   let payload:object;
   if(current.pendingFormation)payload={id:current.id,version:current.pendingFormation.inputVersion,operationId:current.pendingFormation.operationId,operationScope:current.pendingFormation.operationScope,worldContext:current.pendingFormation.worldContext};
   else{
    const availability=await fetch('/api/model-settings?accountScope='+encodeURIComponent(current.accountScope??''));const config=await availability.json() as ModelSettingsView;
    if(!availability.ok||config.accountScope!==current.accountScope)throw Error('暫時無法讀取模型設定，文字已保留。');if(!modelRoleReady(config,'adjudication')){onModels(form);return;}
    const response=await fetch('/api/world?workspace=account&operationScope='+encodeURIComponent(current.accountScope??''));const context=await response.json() as {operationScope?:string;world?:{contextId?:string};error?:string};if(!response.ok||!context.operationScope||!context.world)throw Error(context.error||'暫時無法讀取形成操作設定。');
    if(current.accountScope&&current.accountScope!==context.operationScope)throw new SaveFailure('原帳號已變更，請回原帳號確認這份人物。',409);
    payload={id:current.id,version:current.version,operationId:Date.now()+':'+crypto.randomUUID(),operationScope:context.operationScope,worldContext:context.world.contextId};
   }
   await post('/api/character-drafts/form',payload);setNotice('數值已形成並保存；全部文字已鎖定。尚未保存為完成人物卡。');
  }catch(cause){setError(cause instanceof SaveFailure?cause.message:'形成回覆尚未確認，原輸入已保留；正在查詢原結果。');if(!(cause instanceof SaveFailure&&cause.status===409)){const restored=await recover();if(restored?.formation){setError('');setNotice('已恢復原先保存的形成結果，沒有重新取骰。');}}}finally{working(false);}}
 async function allocate(current:CharacterDraft){
  const values=allocation??current.formation?.values;
  if(!current.formation||!validCardAllocation(values,current.formation))throw Error('配點總分或界線不合法。');
  if(JSON.stringify(values)===JSON.stringify(current.formation.values)&&appearanceKey===current.appearanceKey)return current;
  const body=await post('/api/character-drafts/form',{action:'allocate',id:current.id,version:current.version,operationScope:current.accountScope,values,
   ...(appearanceKey!==current.appearanceKey?{appearanceKey:appearanceKey??null}:{})});
  if(!body.draft)throw Error('配點與人物圖的保存結果尚未確認。');
  return body.draft;
 }
 async function save(complete:boolean){if(busy)return;working(true);setError('');setNotice('');try{const allocated=await allocate(draft);if(complete){const completed=await post('/api/character-cards',{id:allocated.id,version:allocated.version,operationScope:allocated.accountScope});if(completed.draft)await onCompleted?.(completed.draft);setNotice('完成人物卡已保存，可供新世界選用。');}else setNotice('配點與人物圖已保存，總分與容量保持原形成結果。');}catch(cause){setError(cause instanceof SaveFailure?cause.message:'保存回覆尚未確認，本頁配點已保留；正在查詢原結果。');if(!(cause instanceof SaveFailure&&cause.status===409)){const restored=await recover(false);if(restored?.completedCard&&complete){onSaved(restored);setError('');setNotice('已恢復原先保存的完成人物卡，沒有另建或重骰。');}else if(restored?.formation&&restored.appearanceKey===appearanceKey&&JSON.stringify(restored.formation.values)===JSON.stringify(allocation)){onSaved(restored);if(!complete){setError('');setNotice('已恢復原先保存的配點。');}}}}finally{working(false);}}
 const formed=draft.formation,values=allocation??formed?.values;
 return <section aria-label="人物數值形成與配點" className="space-y-3">
  {!formed?<><p>形成前可編輯文字。按「確認設定並產生數值」後，姓名、錯字與全部人物文字都會鎖定。保存完成人物卡前可明示重骰；重載或返回草稿不會自行重抽。</p><Button type="button" disabled={disabled||busy||!!draft.pendingGeneration||(!draft.pendingFormation&&missingCharacterText(draft.fields).length>0)} onClick={()=>void form()}>{busy?'正在恢復或形成人物…':draft.pendingFormation?'恢復原形成操作':'確認設定並產生數值'}</Button></>:<>
   <h3 ref={resultHeading} tabIndex={-1}>{draft.completedCard?'完成人物卡':'已形成，等待完成卡確認'}</h3><p>人物數值版本 2 · 文字已鎖定</p>
   <fieldset className="card-appearance-picker" disabled={disabled||busy||!!draft.completedCard||!!rerollPending||confirmReroll}>
    <legend>人物圖</legend>
    <div>
     <label><input type="radio" name={'look-'+draft.id} checked={!appearanceKey} onChange={()=>setSelectedLook(null)}/>
      <span className="card-look-initial" aria-hidden="true">{draft.fields.name?.slice(0,1)||'人'}</span>通用人形</label>
     {cardAppearanceKeys.map(look=>{
      const asset=characterAssets[look];
      return <label key={look}>
       <input type="radio" name={'look-'+draft.id} checked={appearanceKey===look} onChange={()=>setSelectedLook(look)}/>
       <img src={asset.avatar ?? asset.pixel} className={asset.avatar ? undefined : 'standing-thumbnail'} alt=""/>
       {asset.displayName}
      </label>;
     })}
    </div>
   </fieldset>
   <div className="grid gap-3 md:grid-cols-5">{cardAttributeNames.map(name=><label key={name}>{cardAttributeLabels[name]}<input aria-label={'配點'+cardAttributeLabels[name]} type="number" min={formed.minimums[name]} max={18} step={1} disabled={disabled||busy||!!draft.completedCard||!!rerollPending||confirmReroll} value={values?.[name]??''} onChange={event=>setAllocation(previous=>({...previous??formed.values,[name]:Number(event.target.value)}))}/><span className="hint">可調範圍 {formed.minimums[name]}–18</span></label>)}</div>
   <p role="status">五項配點：{values?cardAttributeNames.reduce((sum,name)=>sum+values[name],0):0}／{formed.initialTotal}（本次總分固定）</p>
   <p>精神容量：{formed.capacity}（本次固定，不參與配點） · 需求特性：飢餓 {formed.needTraits.hunger}、口渴 {formed.needTraits.thirst}、睡意 {formed.needTraits.sleep}</p><p className="hint">外觀保存及展示，不參與行動或感知檢定。這些是穩定人物資料；位置、目前需求及精神電量在每份世界另行安排。</p>
   {!draft.completedCard&&<div className="journey-note" aria-label="人物重骰">
    <strong>對這組數值不滿意？</strong><p>可重新隨機產生五項能力、精神容量及需求特性，會取代本次數值與配點。人物文字和背景判讀保留，不需再次呼叫模型。</p>
    {draft.lastReroll&&<p>已重骰 {draft.lastReroll.count} 次</p>}
    {rerollPending&&<p role="status">這次重骰尚未確認；目前顯示上次已保存的數值，請先恢復原操作。</p>}
    {confirmReroll?<div><p ref={confirmHeading} tabIndex={-1}>確認後立即保存新結果，原配點不會保留。</p><Button disabled={disabled||busy} onClick={()=>void reroll()}>確認重骰</Button><Button variant="ghost" disabled={busy} onClick={()=>setConfirmReroll(false)}>取消重骰</Button></div>:<Button variant="outline" disabled={disabled||busy} onClick={()=>rerollPending?void reroll():setConfirmReroll(true)}>{busy&&rerollPending?'正在確認重骰…':rerollPending?'恢復原重骰操作':'重骰整組數值'}</Button>}
   </div>}
   {!draft.completedCard?<><Button type="button" variant="outline" disabled={disabled||busy||!!rerollPending||confirmReroll||!values||!validCardAllocation(values,formed)} onClick={()=>void save(false)}>保存配點</Button><Button type="button" disabled={disabled||busy||!!rerollPending||confirmReroll||!values||!validCardAllocation(values,formed)} onClick={()=>void save(true)}>{completeLabel??'保存為完成人物卡'}</Button></>:<p role="status">完成人物卡已保存，數值已固定；可供新世界選用。</p>}
  </>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
 </section>;
}
