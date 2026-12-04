/* eslint-disable @typescript-eslint/no-require-imports -- #382：私有決策實錄超過單筆上限時分層省略；經 route、替身資料庫與腳本模型。 */
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=name=>require(path.join(process.env.QUIET_HOURS_TEST_BUILD,`${name}.cjs`));
const {scenario,approval,proposal}=require('./routine-program-fixture.cjs');
const {fixturePursuitDecision}=require('./pursuit-fixture.cjs');
const origin='https://test.invalid',usage={inputTokens:30,outputTokens:10},limit=1024*1024;
// 不合契約：日常耗時須由整組規則確認，候選自己填了 completionMinutes。
const invalidApproval=()=>({...approval(),completionMinutes:15});
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
// 不給 NPC 看的物件狀態：只出現在每次派送的世界快照與回合結束的世界快照，不在請求本文裡。
const hidden=size=>w=>{w.objects[0].state.diagnostic='量'.repeat(size);w.objects[0].stateExposure={diagnostic:'hidden'};};

// 一位會提出「泡茶」行動的人物；NPC 自主決策固定回覆泡茶提案，世界裁定由 judge 依第幾次裁定回覆。
async function round({modify,judge=()=>approval()}){
 const {scriptedModel}=load('scripted-model'),{GET,POST}=load('route');
 const s=await scenario({modify}),first=await(await GET(new Request(origin+'/api/world'))).json();
 let judged=0;
 const scripted=scriptedModel(dispatch=>({reply:dispatch.task==='npc'?fixturePursuitDecision(JSON.parse(dispatch.messages[1].content),proposal):judge(++judged),usage}));
 const id=Date.now()+':'+crypto.randomUUID();
 globalThis.__FORMAT_REPAIR__='1';
 let response;
 try{
  response=await POST(new Request(origin+'/api/world',{method:'POST',headers:{origin,'X-World-Time-Policy':'round-v2'},body:JSON.stringify({operationScope:first.operationScope,worldContext:first.world.contextId,mode:'openai',model:'gpt-6-luna',operation:'advance',minutes:15,operationId:id})}),{modelTransport:scripted});
 }finally{delete globalThis.__FORMAT_REPAIR__;}
 const body=await response.json();
 // 帶操作身分讀取時另附該操作的私有決策實錄。
 const saved=await(await GET(new Request(origin+'/api/world?operationScope='+encodeURIComponent(first.operationScope)+'&operationId='+encodeURIComponent(id)))).json();
 return {status:response.status,body,trace:saved.decisionTrace,restore:()=>s.restore()};
}
const omission=()=>load('decision-trace-omission');
const layers=trace=>(trace.gaps||[]).filter(gap=>omission().traceOmissionLayers.some(layer=>layer.gap===gap));
const adjudications=trace=>trace.dispatches.filter(dispatch=>dispatch.task==='adjudication');

test('回滾回合超過單筆上限時只省略世界快照：失敗原因、格式修正、請求本文、模型回覆與部署版本都保留，分析頁說明省略了什麼',async()=>{
 const r=await round({modify:hidden(120000),judge:()=>invalidApproval()});
 try{
  assert.equal(r.status,502,JSON.stringify(r.body));
  const t=r.trace;
  assert.equal(t.outcome,'rolled-back');
  assert.equal(t.gap,undefined,'只省略一層時不是骨架');
  assert.deepEqual(layers(t),['world-snapshots-omitted']);
  assert.ok(t.omittedOriginalBytes>limit);assert.ok(bytes(t)<=limit);
  assert.equal(t.deployment.name,'local');
  // 失敗原因與失敗發生在哪一步。
  const failure=t.steps.find(step=>step.kind==='round-failure');
  assert.equal(failure.data.validation.reason,'candidate_format');
  assert.equal(failure.data.message,'日常耗時須由整組規則確認。');
  // 格式修正的次數與每次不合格的原因。
  assert.deepEqual(t.steps.filter(step=>step.kind==='adjudication-format-retry').map(step=>step.data),[{message:'日常耗時須由整組規則確認。'}]);
  // 哪一位人物、哪一種任務的派送不合格，以及每筆派送的模型回覆。
  assert.deepEqual(adjudications(t).map(dispatch=>dispatch.actorId),['owner','owner']);
  for(const dispatch of t.dispatches){
   assert.equal(dispatch.worldSnapshot,undefined);
   assert.ok(dispatch.requestBody,'只省略世界快照時，請求本文仍在');
   assert.ok(dispatch.responseBody);assert.ok(dispatch.rawCandidate);
  }
  assert.equal(JSON.parse(adjudications(t)[1].rawCandidate).completionMinutes,15);
  const {traceOmissionNotice,omittedByLimit}=omission();
  assert.equal(omittedByLimit(t,'worldSnapshot'),true);assert.equal(omittedByLimit(t,'requestBody'),false);
  const notice=traceOmissionNotice(t);
  assert.match(notice,new RegExp(t.omittedOriginalBytes.toLocaleString()));assert.match(notice,new RegExp(limit.toLocaleString()));
  assert.match(notice,/每次派送的世界快照/);assert.doesNotMatch(notice,/請求本文、|請求本文。/);
  assert.match(notice,/模型回覆、失敗原因與格式修正都保留/);
  assert.equal(omission().traceGapLabel('world-snapshots-omitted'),'因單筆上限省略：每次派送的世界快照');assert.equal(omission().traceGapLabel('checkpoint-write-failed'),'checkpoint-write-failed');
 }finally{r.restore();}
});

test('有兩次世界裁定的提交回合超過單筆上限時，仍查得到兩次裁定的候選原文、綁定後的候選與部署版本',async()=>{
 const r=await round({modify:hidden(120000),judge:call=>call===1?invalidApproval():approval()});
 try{
  assert.equal(r.status,200,JSON.stringify(r.body));
  const t=r.trace;
  assert.equal(t.outcome,'committed');
  assert.deepEqual(layers(t),['world-snapshots-omitted']);
  const [one,two]=adjudications(t);
  assert.equal(JSON.parse(one.rawCandidate).completionMinutes,15);
  assert.equal(JSON.parse(two.rawCandidate).completionMinutes,null);
  assert.ok(t.steps.some(step=>step.kind==='bound-candidate'&&step.data.candidate));
  assert.ok(t.result,'只省略世界快照時，回合結束的世界仍在');
  assert.equal(t.deployment.name,'local');
 }finally{r.restore();}
});

test('省略世界快照與請求本文後仍超限時，再省略回合結束的世界與人物的記憶、觀察、短期經歷，人物的活動與安排保留',async()=>{
 const r=await round({modify:hidden(340000)});
 try{
  assert.equal(r.status,200,JSON.stringify(r.body));
  const t=r.trace;
  assert.equal(t.gap,undefined);
  assert.deepEqual(layers(t),['world-snapshots-omitted','request-bodies-omitted','result-and-actor-history-omitted']);
  assert.ok(bytes(t)<=limit);
  assert.equal(t.result,undefined);
  for(const dispatch of t.dispatches){assert.equal(dispatch.requestBody,undefined);assert.ok(dispatch.responseBody);assert.ok(dispatch.rawCandidate);}
  const feedback=t.steps.find(step=>step.kind==='npc-feedback');
  for(const key of ['memories','observations','shortTerm'])assert.equal(feedback.data[key],undefined,key);
  // 人物回饋的其餘內容（位置、需求、意圖等）保留。
  assert.equal(feedback.data.id,'owner');assert.ok(feedback.data.location);assert.ok(feedback.data.needs);assert.ok(Array.isArray(feedback.data.intents));
  assert.ok(t.steps.some(step=>step.kind==='bound-candidate'&&step.data.candidate));
  const {traceOmissionNotice,omittedByLimit}=omission();
  assert.equal(omittedByLimit(t,'requestBody'),true);
  assert.match(traceOmissionNotice(t),/每次派送的世界快照、送給模型的請求本文、回合結束時的世界快照/);
 }finally{r.restore();}
});

test('前三層都省略仍超限時退回骨架，骨架仍有所有步驟的種類、失敗原因的分類與部署版本，不附失敗訊息原文',async()=>{
 const r=await round({judge:()=>'x'.repeat(1100000)});
 try{
  assert.equal(r.status,502,JSON.stringify(r.body).slice(0,500));
  const t=r.trace;
  assert.equal(t.gap,'single-record-limit');
  assert.ok(bytes(t)<=limit);
  assert.equal(t.deployment.name,'local');
  const kinds=t.steps.map(step=>step.kind);
  for(const kind of ['time-policy','npc-parsed','adjudication-format-retry','round-failure'])assert.ok(kinds.includes(kind),kind);
  const failure=t.steps.find(step=>step.kind==='round-failure');
  assert.equal(typeof failure.data.name,'string');
  assert.equal(failure.data.reason,'candidate_format');
  assert.equal(failure.data.message,undefined,'骨架只留分類，不附訊息原文');
  for(const step of t.steps.filter(step=>step.kind==='adjudication-format-retry'))assert.equal(step.data.message,undefined);
  for(const dispatch of t.dispatches)assert.equal(dispatch.responseBody,undefined);
  assert.match(omission().traceOmissionNotice(t),/只剩骨架/);
  assert.equal(t.gaps.filter(gap=>gap==='single-record-limit').length,1,'骨架的缺口不重複');
  assert.deepEqual(Object.keys(t.deployment).sort(),['builtAt','builtAtLabel','caption','commit','label','name']);
  assert.equal(omission().traceGapLabel('single-record-limit'),'因單筆上限只剩骨架');
 }finally{r.restore();}
});

test('未超過單筆上限的私有決策實錄維持完整，分析頁沒有因上限省略的說明',async()=>{
 const r=await round({});
 try{
  assert.equal(r.status,200,JSON.stringify(r.body));
  const t=r.trace;
  assert.deepEqual(layers(t),[]);assert.equal(t.gap,undefined);assert.equal(t.omittedOriginalBytes,undefined);
  for(const dispatch of t.dispatches){assert.ok(dispatch.worldSnapshot);assert.ok(dispatch.requestBody);assert.ok(dispatch.responseBody);}
  assert.ok(t.result);assert.ok(t.steps.find(step=>step.kind==='npc-feedback').data.memories);
  const {traceOmissionNotice,omittedByLimit}=omission();
  assert.equal(traceOmissionNotice(t),undefined);assert.equal(omittedByLimit(t,'worldSnapshot'),false);
 }finally{r.restore();}
});
