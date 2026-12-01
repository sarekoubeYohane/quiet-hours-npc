import { meaningfulText } from './text-equivalence';
import { requestModel, type ModelService } from './model-adapter';
import type { ModelTaskContent } from './model-task';
import { DecisionFieldError } from './decision-field-error';
import { askDirectly, judgeReply, repairable } from './model-task-replies';
import { characterDraftFieldNames, missingCharacterText, type CharacterDraft } from './character-drafts';
import { cardAttributeNames, type CardAttribute, type CardFormation, type CardValues } from './character-cards';
export type BonusCandidate={target:CardAttribute|'capacity';source:string;quote:string;substantive:boolean};
export type CardAssessment={bonuses:BonusCandidate[]};
const targets=[...cardAttributeNames,'capacity'];
const sources=['concept',...characterDraftFieldNames];
export function characterFormationIssue(draft:CharacterDraft):string|undefined {
 const missing=missingCharacterText(draft.fields);
 if(missing.length)return '形成前請完成：'+missing.join('、')+'。適用時可明示沒有特殊設定。';
 const text=[draft.concept,...characterDraftFieldNames.map(field=>draft.fields[field])].join('\n').normalize('NFKC');
 // Recognize assignment/range syntax and comparison families. Do not scan an
 // arbitrary prose gap from a statistic name to the next background number.
 const statistic=String.raw`力量|耐力|靈巧|敏捷|感知(?:能力)?|外觀|(?:精神(?:電量)?)?容量|strength|endurance|dexterity|perception|appearance|mental[ _-]*capacity`;
 const comparison=String.raw`[高低大小多少強弱長短][於于過过]|(?:超|越|逾)(?:[過过出越])?|[a-z]+er[\s-]+than|(?:more|less)[\s-]+than|exceeds?|surpasses?`;
 const connector=String.raw`\s|[:：=<>≤≥≠!]|${comparison}|至少|至多|不低於|不高於|介於|範圍|數值|設定為|設定成|設為|固定為|等於|應為|應是|希望|想要|必須|達到|不得|不能|不可|不|未|約|為|是|要|比|值|in|is|at|least|most|must|be|between|should|shall|set|to|from|over|under|above|below|beyond|no|not|less|more|than|of|minimum|maximum|equals?`;
 const number=String.raw`[+−-]?[\d一二三四五六七八九十百千萬億零〇兩]+(?:[點点.][\d一二三四五六七八九十百千萬億零〇兩]+)?`;
 const numeric=new RegExp(String.raw`(?:${statistic})(?:${connector}){0,16}(${number})(?=([^\n，。；,;.]{0,40}))`,'giu');
 for(const match of text.matchAll(numeric)) {
   // Age, height, physical measurements and durations remain background facts.
   if(/^\s*(?:\p{Dash_Punctuation}\s*)?(?:歲|岁|年|月|天|小時|分鐘|分鍾|公分|厘米|cm\b|公斤|kg\b|公里|毫升|公升|升|ml\b|mah\b|years?\b|months?\b|次|週|周)/iu.test(match[2]))continue;
   // A single Chinese numeral embedded in an ordinary word is prose,
   // e.g. 一般／一如往常／十分普通, rather than an assigned statistic.
   const after=match[2].trimStart();
   const unsigned=match[1].replace(/^[+−-]/u,'');
   if(!/\d/u.test(unsigned)&&unsigned.length===1&&/^\p{L}/u.test(after)&&! /^(?:至|到|分之|[點点分](?:$|[\s，。；,;.]|至|到))/u.test(after))continue;
   return '人物文字不能直接指定遊戲屬性或精神容量的數字／範圍；年齡、身高等背景數字可以保留。';
 }
}
/** 「人物卡判讀」這項模型任務的內容：訊息、回覆契約、輸出上限與對回覆的判定。 */
export function cardAssessmentTask(draft:CharacterDraft,key=''):ModelTaskContent<CardAssessment> {
 const schema={type:'object',properties:{bonuses:{type:'array',maxItems:18,items:{type:'object',properties:{target:{type:'string',enum:targets},source:{type:'string',enum:sources},quote:{type:'string',maxLength:2400},substantive:{type:'boolean'}},required:['target','source','quote','substantive'],additionalProperties:false}}},required:['bonuses'],additionalProperties:false};
 return repairable({messages:[
  {role:'system',content:'你只判讀人物已確認文字的有界背景候選。不得決定骰式、骰點、數值、配點或新增規則。可提出 strength/endurance/dexterity/perception/appearance/capacity 的正向背景候選，每項至多一項；沒有充分依據就留空。每項必須引用一個 source 的原文 quote。使用者概念也是使用者來源。AI 自行補入、未知來源的原文不因採納而獲得獎勵；AI／未知原文只有使用者實質新增或改變該項意義，且引文承接實際新增意義才可標 substantive=true。只改標點、格式、同義字、錯字、名字或無關背景數字不算實質修改。不要從AI未改片段取得候選，也不要因其他欄位有修改就替未改內容加權。容量指穩定心理餘裕，與當前心情／需求分開。不提出負向或需求特性獎勵。只回JSON。'},
  {role:'user',content:JSON.stringify({task:'character-card-assessment-v1',concept:draft.concept,fields:draft.fields,provenance:draft.provenance})},
 // 判讀的回覆不落地：欄位診斷只報欄位與預期，不帶收到的值，欄位路徑也不取自回覆的鍵。
 ],contract:schema,maxOutputTokens:2048,judge:judgeReply({limit:24000,key,hideReceived:true},parsed=>{
 const fail=(field:string,expected:string):never=>{throw new DecisionFieldError(field,undefined,expected);};
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).join(',')!=='bonuses')fail('$','只含 bonuses 的物件');
 const listed=(parsed as CardAssessment).bonuses;
 if(!Array.isArray(listed))fail('bonuses','陣列');
 if(listed.length>18)fail('bonuses','最多 18 筆候選');
 const bonuses:BonusCandidate[]=[];
 for(const [index,value] of listed.entries()){
  const at='bonuses['+index+']';
  if(!value||typeof value!=='object'||Object.keys(value).sort().join(',')!=='quote,source,substantive,target')fail(at,'只含 target、source、quote、substantive 的物件');
  if(!targets.includes(value.target))fail(at+'.target',targets.join('、')+' 其中之一');
  if(!sources.includes(value.source))fail(at+'.source',sources.join('、')+' 其中之一');
  if(typeof value.quote!=='string'||!value.quote.trim()||value.quote.length>2400)fail(at+'.quote','非空字串，最多 2400 字元');
  if(typeof value.substantive!=='boolean')fail(at+'.substantive','true 或 false');
  const text=value.source==='concept'?draft.concept:draft.fields[value.source as keyof typeof draft.fields];
  if(!text.includes(value.quote))continue;
  if(value.source!=='concept'){
   const origin=draft.provenance[value.source];
   if(!origin||origin.kind==='empty')continue;
   if(origin.kind!=='user'){
    const originals=[origin.aiText,...origin.aiHistory??[],origin.sourceText].filter((item):item is string=>typeof item==='string');
    if(!origin.materiallyEdited||!value.substantive||!originals.length||originals.some(original=>meaningfulText(text)===meaningfulText(original)||meaningfulText(original).includes(meaningfulText(value.quote))))continue;
   }
  }
  if(!bonuses.some(item=>item.target===value.target))bonuses.push({...value});
 }
 return {bonuses};
 })});
}
/** 不經模型任務 module、直接呼叫模型傳輸的舊入口；只剩量測腳本使用（#411 第 5 段收尾）。 */
export const assessCharacterCard=(draft:CharacterDraft,service:ModelService,options:Parameters<typeof requestModel>[3])=>askDirectly(cardAssessmentTask(draft),service,options);
function die():number {const sample=Math.random();if(!Number.isFinite(sample)||sample<0||sample>=1)throw Error('人物骰源無效。');return Math.floor(sample*6)+1;}
export function formCardValues(assessment:CardAssessment):CardFormation {
 const bonus=new Set(assessment.bonuses.map(value=>value.target));
 const values={} as CardValues,minimums={} as CardValues,rolls={} as NonNullable<CardFormation['private']>['rolls'];
 for(const name of cardAttributeNames){rolls[name]=Array.from({length:bonus.has(name)?2:3},()=>die());values[name]=rolls[name].reduce((a,b)=>a+b,bonus.has(name)?6:0);minimums[name]=bonus.has(name)?8:3;}
 rolls.capacity=Array.from({length:bonus.has('capacity')?1:2},()=>die());
 const capacity=(rolls.capacity.reduce((a,b)=>a+b,bonus.has('capacity')?12:6))*5;
 const traits=[.8,1,1.2];const needTraits={hunger:traits[Math.floor((die()-1)/2)],thirst:traits[Math.floor((die()-1)/2)],sleep:traits[Math.floor((die()-1)/2)]};
 return {version:'character-card-v1',attributeVersion:2,values,initialTotal:cardAttributeNames.reduce((sum,name)=>sum+values[name],0),minimums,capacity,needTraits,private:{rolls,initialValues:{...values},bonuses:[...bonus]}};
}
