/* eslint-disable @typescript-eslint/no-require-imports -- #419：製作工作的格式修正；經 route、替身資料庫與腳本模型。 */
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=name=>require(path.join(process.env.QUIET_HOURS_TEST_BUILD,`${name}.cjs`));
const origin='https://test.invalid',owner='test-owner',workspace='/api/world?workspace=account',modelKey='controlled-authoring-key';
const operationId=()=>Date.now()+':'+crypto.randomUUID();
const usage={inputTokens:20,outputTokens:10};
const fields={name:'柳生',appearance:'深色外套',personality:'安靜',abilities:'沒有特殊設定',background:'在河畔跟長輩學修鐘',initialMemories:'雨停了',beliefs:'重視承諾',preferences:'沒有特殊設定',directions:'找到老鐘',startLocation:''};

// 開啟格式修正的建置（目前只有測試站）：比照 tests/model-task-adjudication-api.test.cjs。
const repairing=async act=>{globalThis.__FORMAT_REPAIR__='1';try{return await act();}finally{delete globalThis.__FORMAT_REPAIR__;}};
// 腳本模型：依第幾次派送回覆；`first` 是第一次派送看到的輸入（重問時最後一則 user 訊息是修正說明）。
const scripted=(...replies)=>{
 const {scriptedModel}=load('scripted-model');
 const model=scriptedModel(()=>{const reply=replies[Math.min(model.dispatches.length,replies.length)-1];return {reply:typeof reply==='function'?reply(model.dispatches[0].input):reply,usage};});
 return model;
};
// 重問那次送出的內容：原訊息後面接上模型自己的原回覆與修正說明。
const repairTurns=model=>{
 const [first,second]=model.dispatches;
 assert.deepEqual(second.messages.slice(0,-2),first.messages,'重問時原訊息原樣保留');
 const [echo,instruction]=second.messages.slice(-2);
 assert.equal(echo.role,'assistant');
 assert.equal(instruction.role,'user');
 assert.equal(second.maxOutputTokens,first.maxOutputTokens);
 assert.deepEqual(second.contract,first.contract);
 assert.equal(second.attempt,2);
 return {echo:echo.content,instruction:JSON.parse(instruction.content)};
};

// 帳號製作操作空間：已保存 Key 與裁定模型。回傳經各 route 讀寫的工具。
async function account(){
 const routes={'/api/world':load('route'),'/api/character-drafts':load('character-drafts-route'),'/api/character-drafts/form':load('character-form-route'),'/api/character-cards':load('character-cards-route'),'/api/opening-drafts':load('opening-drafts-route'),'/api/opening-drafts/arrange':load('opening-arrange-route'),'/api/scene-templates':load('scene-templates-route')};
 const store=load('store');store.install(load('world').seedWorld());
 const request=async(target,payload,services)=>{
  const route=routes[target.split('?')[0]];
  const response=payload===undefined?await route.GET(new Request(origin+target)):await route.POST(new Request(origin+target,{method:'POST',headers:{origin,'Content-Type':'application/json','X-World-Time-Policy':'round-v2'},body:JSON.stringify(payload)}),services);
  return {status:response.status,body:await response.json()};
 };
 const ok=async(target,payload,services)=>{const result=await request(target,payload,services);assert.ok(result.status>=200&&result.status<300,JSON.stringify(result));return result.body;};
 const scope=await ok(workspace);
 await ok(workspace,{operationScope:scope.operationScope,operation:'set-model-key',mode:'openai',key:modelKey});
 const operate=(body,services)=>request(workspace,{operationScope:scope.operationScope,worldContext:scope.world.contextId,mode:'demo',...body},services);
 assert.equal((await operate({operation:'set-adjudication',operationId:operationId(),adjudication:{provider:'openai',model:'gpt-6.1-sol'}})).status,200);
 // 帶操作身分讀取時，回應另附該操作的私有決策實錄；operationScope 用 GET 回應裡的那一個。
 const read=async id=>ok(workspace+(id?'&operationId='+encodeURIComponent(id)+'&operationScope='+encodeURIComponent(scope.operationScope):''));
 // 草稿 route 建立待恢復紀錄後立刻自己派送；讓它在受理前讀取失敗，紀錄留著、操作尚未受理。
 const leavePending=async(target,payload)=>{store.failNextOperationRead();const result=await request(target,payload);assert.equal(result.status,502,JSON.stringify(result));return result.body;};
 return {store,scope,request,ok,operate,read,leavePending};
}
const spent=async a=>(await a.read()).accountPlayer.usage;
// 這項操作在帳號累計用量與私有決策實錄留下的派送：每次派送各自計次、計費、留實錄。
async function dispatched(a,before,id,task,count){
 const after=await a.read(id);
 assert.equal(after.accountPlayer.usage.calls,before.calls+count);
 assert.equal(after.accountPlayer.usage.inputTokens,before.inputTokens+usage.inputTokens*count);
 assert.equal(after.accountPlayer.usage.outputTokens,before.outputTokens+usage.outputTokens*count);
 assert.deepEqual(after.decisionTrace.dispatches.map(dispatch=>dispatch.requestId),[id+':'+task,id+':'+task+':2'].slice(0,count));
 for(const dispatch of after.decisionTrace.dispatches){assert.equal(dispatch.task,'adjudication');assert.deepEqual(dispatch.usage,usage);}
 return after.decisionTrace.dispatches;
}

const generation=(id,blank={background:'',directions:''})=>({operation:'generate-character-template',operationId:id,characterGeneration:{description:'她在河邊長大。',fields:{...fields,...blank}}});
const generate=async(a,model,id=operationId(),blank)=>({id,result:await repairing(()=>a.operate(generation(id,blank),{modelTransport:model}))});

// 人物卡判讀：形成 route 第一次在受理前失敗，再以同一操作身分經 world route 帶腳本模型送出。
async function assessCard(a,model=scripted({bonuses:[]})){
 const draft=(await a.ok('/api/character-drafts',{id:crypto.randomUUID(),version:0,concept:'修鐘的人',fields,accountScope:a.scope.operationScope})).draft;
 const input={id:draft.id,version:draft.version,operationId:operationId(),operationScope:a.scope.operationScope,worldContext:a.scope.world.contextId};
 await a.leavePending('/api/character-drafts/form',input);
 const before=await spent(a);
 const sent=await repairing(()=>a.operate({operation:'assess-character-card',operationId:input.operationId,target:draft.id},{modelTransport:model}));
 return {input,model,sent,draft,before};
}
// 一份選了一位人物、數個場所的開局草稿。
async function openingDraft(a,places=['home'],extra={}){
 const {sent,input}=await assessCard(a);
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 const formed=(await a.ok('/api/character-drafts/form',input)).draft;
 const card=(await a.ok('/api/character-cards',{id:formed.id,version:formed.version,operationScope:a.scope.operationScope})).card;
 const scene=(await a.ok('/api/scene-templates',{accountScope:a.scope.operationScope,id:crypto.randomUUID(),version:0,name:'工房',note:'',rooms:[{id:'front',name:'工作間'}],objects:[],connections:[]})).template;
 const city={places:places.map(id=>({id,templateId:scene.id,version:scene.version,name:id})),characters:[{templateId:card.id,version:card.version,placeId:'home',roomId:'front'}],...extra};
 return (await a.ok('/api/opening-drafts',{operationScope:owner,id:crypto.randomUUID(),version:0,body:{name:'AI配置世界',step:3,description:'在工房生活，增加一張桌子',city}})).draft;
}
// 開局整理：整理 route 第一次在受理前失敗，再以同一操作身分經 world route 帶腳本模型送出，最後由整理 route 回放並結算。
async function arrange(a,draft,work,model,{repair=true}={}){
 const input={operationScope:owner,id:draft.id,version:draft.version,operationId:operationId(),worldContext:a.scope.world.contextId,...work};
 await a.leavePending('/api/opening-drafts/arrange',input);
 const before=await spent(a);
 const send=()=>a.operate({operation:'arrange-opening',operationId:input.operationId,target:draft.id},{modelTransport:model});
 const sent=await (repair?repairing(send):send());
 return {input,before,model,sent,send:()=>repairing(send),settle:()=>a.request('/api/opening-drafts/arrange',input)};
}
const home={placeId:'home',rooms:[],objects:[],connections:[]};
const proposal=(input,spaces=[home])=>({characters:input.city.characters.map(actor=>({templateId:actor.templateId,placeId:'home',roomId:'front',homeId:'home',homeRoomId:null,workplaceIds:[],ownedPlaceIds:[]})),backgroundPeople:[],relationships:[],accessGrants:[],finalization:{spaces,walks:[]}});
const withHarbor=input=>proposal(input,[home,{placeId:'harbor',rooms:[],objects:[],connections:[]}]);
const withTable=input=>proposal(input,[{...home,objects:[{id:'table',roomId:'front',name:'木桌',state:[],hidden:false}]}]);

test('回覆不合契約時修正一次：AI 開局整理新增未選場所，模型收到原回覆與原因後重新回覆，合乎契約的建議保存為待採納的建議，兩次派送都計入用量並留在私有決策實錄',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},scripted(withHarbor,withTable));
 assert.equal(run.sent.status,200,JSON.stringify(run.sent.body));
 assert.equal(run.model.dispatches.length,2);
 const {echo,instruction}=repairTurns(run.model);
 assert.deepEqual(JSON.parse(echo),withHarbor(run.model.dispatches[0].input));
 assert.equal(instruction.validationFailed,true);
 assert.equal(instruction.validationError,'欄位 finalization.spaces[1].placeId：收到 "harbor"，預期 已選場所的 ID（不能新增未選場所）。');
 assert.equal(typeof instruction.instruction,'string');
 // 同一操作身分重送回放原結果，不再派送。
 assert.equal((await run.send()).status,200);
 assert.equal(run.model.dispatches.length,2);
 const {arrangement}=(await run.settle()).body;
 assert.equal(arrangement.state,'complete');
 assert.deepEqual(arrangement.city.finalization.spaces[0].objects.map(item=>item.name),['木桌']);
 const [failed,corrected]=await dispatched(a,run.before,run.input.operationId,'opening-arrangement',2);
 assert.deepEqual(JSON.parse(failed.rawCandidate).finalization.spaces.map(space=>space.placeId),['home','harbor']);
 assert.equal(JSON.parse(corrected.requestBody).messages.length,run.model.dispatches[0].messages.length+2);
 assert.deepEqual(JSON.parse(corrected.rawCandidate).finalization.spaces.map(space=>space.placeId),['home']);
});

test('修正後仍不合契約：回應說明是 AI 開局整理的回覆驗證失敗並指出最後一份回覆的欄位與原因，原開局草稿保留，兩次派送都計入用量，同一操作身分重送回放原結果',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},scripted(withHarbor,input=>({...proposal(input),relationships:'沒有'})));
 const error='AI 開局整理的回覆驗證失敗：欄位 relationships：收到 "沒有"，預期 陣列。原設定已保留。';
 assert.equal(run.sent.status,502,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,error);
 assert.equal(run.model.dispatches.length,2);
 await dispatched(a,run.before,run.input.operationId,'opening-arrangement',2);
 const again=await run.send();
 assert.equal(again.status,502);
 assert.equal(again.body.error,error);
 assert.equal(run.model.dispatches.length,2,'重送回放原結果，不再派送');
 const settled=await run.settle();
 assert.equal(settled.body.arrangement.state,'failed');
 assert.equal(settled.body.arrangement.error,error);
 assert.equal(settled.body.arrangement.city,undefined);
 assert.deepEqual(settled.body.draft.body,draft.body);
 assert.equal(settled.body.draft.version,draft.version);
 assert.deepEqual((await spent(a)).calls,run.before.calls+2);
});

test('回覆超過大小上限時不修正：人物欄位補寫的回覆超過大小上限，模型只被派送一次，操作失敗且原設定保留',async()=>{
 const a=await account(),before=await spent(a),model=scripted('{"background":"'+'河'.repeat(32000)+'"}',{background:'河邊',directions:'修鐘'});
 const {id,result}=await generate(a,model);
 assert.equal(result.status,502,JSON.stringify(result.body));
 assert.equal(result.body.error,'人物欄位補寫的回覆解析失敗：回覆超過大小上限。原設定已保留。');
 assert.equal(result.body.generatedCharacter,undefined);
 assert.equal(model.dispatches.length,1);
 await dispatched(a,before,id,'character-generation',1);
});

test('修正前預算已用完：第一份回覆不合契約、玩家預算在第一次派送後達到上限，沒有第二次派送，回應說明預算已達上限',async()=>{
 const a=await account(),before=await spent(a);
 assert.equal((await a.operate({operation:'set-budget',operationId:operationId(),limits:{calls:before.calls+1,tokens:10000000}})).status,200);
 const model=scripted('這不是 JSON',{background:'河邊',directions:'修鐘'});
 const {id,result}=await generate(a,model);
 assert.equal(result.status,429,JSON.stringify(result.body));
 assert.match(result.body.error,/已達玩家 AI 用量上限/);
 assert.equal(result.body.limitReached,true);
 assert.equal(result.body.generatedCharacter,undefined);
 assert.equal(model.dispatches.length,1);
 await dispatched(a,before,id,'character-generation',1);
});

test('未開啟格式修正時只派送一次：AI 開局整理的回覆不合契約，操作失敗且已付用量保留',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},scripted(withHarbor,withTable),{repair:false});
 assert.equal(run.sent.status,502,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,'AI 開局整理的回覆驗證失敗：欄位 finalization.spaces[1].placeId：收到 "harbor"，預期 已選場所的 ID（不能新增未選場所）。原設定已保留。');
 assert.equal(run.model.dispatches.length,1);
 await dispatched(a,run.before,run.input.operationId,'opening-arrangement',1);
});

test('回送給模型的原回覆最多是該工作的輸出 token 上限 × 4 字元',async()=>{
 const a=await account(),before=await spent(a);
 // 合乎大小上限（32000 字元）但超過回送上限（4096 × 4）的回覆，欄位型別不合契約。
 const long=JSON.stringify({background:42,directions:'修'.repeat(20000)});
 const model=scripted(long,{background:'河邊',directions:'修鐘'});
 const {id,result}=await generate(a,model);
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.generatedCharacter.background,'河邊');
 const {echo,instruction}=repairTurns(model);
 assert.equal(model.dispatches[0].maxOutputTokens,4096);
 assert.equal(echo.length,model.dispatches[0].maxOutputTokens*4);
 assert.equal(echo,long.slice(0,echo.length));
 assert.equal(instruction.validationError,'欄位 background：收到 42，預期 字串。');
 await dispatched(a,before,id,'character-generation',2);
});

test('回送給模型的原因以 Key 遮罩：人物欄位補寫的回覆帶著模型 Key 時，修正說明不含 Key',async()=>{
 const a=await account(),model=scripted({background:'河邊',directions:'修鐘',note:modelKey},{background:'河邊',directions:'修鐘'});
 const {result}=await generate(a,model);
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(repairTurns(model).instruction.validationError,'欄位 $["note"]：收到 "<REDACTED>"，預期 省略人物範本以外的欄位。');
});

test('補寫後的初始記憶超過容量時修正一次；修正後仍超量時照舊顯示人物範本的驗證訊息',async()=>{
 const a=await account(),blank={initialMemories:''},heavy={initialMemories:'憶'.repeat(1400)};
 const fixed=scripted(heavy,{initialMemories:'雨停了'});
 const first=await generate(a,fixed,operationId(),blank);
 assert.equal(first.result.status,200,JSON.stringify(first.result.body));
 assert.equal(first.result.body.generatedCharacter.initialMemories,'雨停了');
 assert.match(repairTurns(fixed).instruction.validationError,/初始記憶/);
 const stuck=scripted(heavy,heavy);
 const second=await generate(a,stuck,operationId(),blank);
 assert.equal(second.result.status,502,JSON.stringify(second.result.body));
 assert.equal(second.result.body.error,repairTurns(stuck).instruction.validationError);
 assert.equal(stuck.dispatches.length,2);
});

test('人物卡判讀修正一次：模型看得到自己的原回覆，兩次派送的私有決策實錄都只留收據，回應不帶回覆內容',async()=>{
 const a=await account();
 const wrong={bonuses:[{target:'luck',source:'background',quote:'判讀時引用的句子',substantive:false}]};
 const {input,model,sent,before}=await assessCard(a,scripted(wrong,{bonuses:[{target:'strength',source:'background',quote:'在河畔跟長輩學修鐘',substantive:true}]}));
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 const {echo,instruction}=repairTurns(model);
 assert.deepEqual(JSON.parse(echo),wrong);
 assert.equal(instruction.validationError,'欄位 bonuses[0].target：預期 strength、endurance、dexterity、perception、appearance、capacity 其中之一。');
 const formed=(await a.ok('/api/character-drafts/form',input)).draft;
 assert.equal(formed.formation.minimums.strength,8);
 const traces=await dispatched(a,before,input.operationId,'card-assessment',2);
 for(const dispatch of traces){assert.equal(dispatch.requestBody,undefined);assert.equal(dispatch.rawCandidate,undefined);}
 const saved=await load('decision-traces').readDecisionTrace(a.store.database(),a.scope.operationScope,input.operationId);
 assert.equal(saved.dispatches.length,2);
 for(const leaked of ['luck','判讀時引用的句子','bonuses'])assert.ok(!JSON.stringify([sent.body,traces,saved,formed]).includes(leaked),leaked);
});

test('補路建議的回覆不合契約時修正一次',async()=>{
 const a=await account();
 const draft=await openingDraft(a,['home','kris','cafe'],{finalization:{spaces:[],walks:[{places:['home','kris'],minutes:6}]}});
 const first=await arrange(a,draft,{recommendRoads:true},scripted(input=>proposal(input)));
 assert.equal(first.sent.status,200,JSON.stringify(first.sent.body));
 const reviewed=(await first.settle()).body.arrangement;
 const run=await arrange(a,draft,{repairOf:{operationId:reviewed.operationId,version:reviewed.version}},scripted({walks:[{places:['kris','cafe'],minutes:999}]},{walks:[{places:['kris','cafe'],minutes:10}]}));
 assert.equal(run.sent.status,200,JSON.stringify(run.sent.body));
 const {instruction}=repairTurns(run.model);
 assert.equal(run.model.dispatches[0].maxOutputTokens,2048);
 assert.equal(instruction.validationError,'欄位 walks[0].minutes：收到 999，預期 最多 180。');
 assert.deepEqual((await run.settle()).body.arrangement.city.finalization.walks.at(-1),{places:['kris','cafe'],minutes:10});
 await dispatched(a,run.before,run.input.operationId,'opening-road-repair',2);
});

test('AI 開局整理的建議與既有設定合併後超出容量時修正一次：回送的原因註明是合併後的結果',async()=>{
 const a=await account(),people=count=>Array.from({length:count},(_,index)=>({id:'old-'+index,name:'舊識'+index}));
 const draft=await openingDraft(a,['home'],{backgroundPeople:people(6)});
 const adding=count=>input=>({...proposal(input),backgroundPeople:Array.from({length:count},(_,index)=>({id:'new-'+index,name:'新識'+index}))});
 const run=await arrange(a,draft,{},scripted(adding(3),adding(2)));
 assert.equal(run.sent.status,200,JSON.stringify(run.sent.body));
 assert.match(repairTurns(run.model).instruction.validationError,/^欄位 backgroundPeople：收到 .+，預期 最多 8 項（與既有設定合併後超出開局的合法格式或容量）。$/);
 assert.equal((await run.settle()).body.arrangement.city.backgroundPeople.length,8);
});

test('AI 開局整理遇到不可修正的失敗（供應商錯誤）時不重問',async()=>{
 const {scriptedModel}=load('scripted-model');
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},scriptedModel(()=>{throw Error('provider unavailable');}));
 assert.equal(run.sent.status,502,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,'AI 開局整理未能完成，原設定已保留。');
 assert.equal(run.model.dispatches.length,1);
});

// 以真正的開局 API 建立一個尚在第 0 回合的世界。
async function openingWorld(){
 const {POST,GET}=load('route'),store=load('store');store.install(load('world').seedWorld());
 const sceneResponse=await load('scene-templates-route').POST(new Request(origin+'/api/scene-templates',{method:'POST',headers:{origin},body:JSON.stringify({accountScope:'account-operations:test-owner',id:crypto.randomUUID(),version:0,name:'住宅',note:'住戶日常起居',rooms:[{id:'front',name:'客廳'}],connections:[],objects:[]})}));
 assert.equal(sceneResponse.status,201);
 const save=await require('./create-world-via-opening.cjs')({load,name:'備料測試',scene:(await sceneResponse.json()).template,characterPlacement:{homeId:'home'}});
 const url=origin+'/api/world?save='+save.input.id+'&owner=test-owner';
 const read=async()=>(await GET(new Request(url))).json();
 const post=async(body,services)=>{
  const current=await read();
  const response=await POST(new Request(url,{method:'POST',headers:{origin,'X-World-Time-Policy':'round-v2'},body:JSON.stringify({operationScope:current.operationScope,worldContext:current.world.contextId,mode:'demo',...body})}),services);
  return {status:response.status,body:await response.json()};
 };
 assert.equal((await post({operation:'set-adjudication',operationId:operationId(),adjudication:{provider:'openai',model:'gpt-6.1-sol'}})).status,200);
 const prepare=async model=>repairing(async()=>post({operation:'prepare-opening-resources',resourceRequest:'飲水和簡餐',expectedVersion:(await read()).version,operationId:operationId()},{modelTransport:model}));
 return {read,prepare};
}
const supplies=(input,change={})=>{
 const actor=input.actors[0];
 return {supplies:[{region:actor.region,kind:'water',label:'可直接飲用的瓶裝水',portions:4,responsible:actor.id,allowedTo:[actor.id],reason:'住戶備妥並允許取用的日常物資',...change}],furnishingGrants:[],unavailable:[]};
};

test('開局備料的回覆不合契約時修正一次：修正後的物資新增到世界，世界內用量與帳號累計用量都是兩次',async()=>{
 const world=await openingWorld(),before=await world.read();
 const model=scripted(input=>supplies(input,{portions:'很多'}),input=>supplies(input));
 const result=await world.prepare(model);
 assert.equal(result.status,200,JSON.stringify(result.body));
 const {instruction}=repairTurns(model);
 assert.equal(model.dispatches[0].maxOutputTokens,6000);
 assert.equal(instruction.validationError,'欄位 supplies[0].portions：收到 "很多"，預期 數字。');
 const after=await world.read();
 assert.deepEqual(after.world.supplies.map(item=>item.label),['可直接飲用的瓶裝水']);
 assert.equal(after.world.aiUsage.calls,before.world.aiUsage.calls+2);
 assert.equal(after.accountPlayer.usage.calls,before.accountPlayer.usage.calls+2);
});

test('開局備料的回覆無法套用到世界時不重問：模型只被派送一次，世界沒有新增物資',async()=>{
 const world=await openingWorld(),before=await world.read();
 const model=scripted(input=>supplies(input,{region:'nowhere'}),input=>supplies(input));
 const result=await world.prepare(model);
 assert.equal(result.status,502,JSON.stringify(result.body));
 assert.equal(result.body.error,'開局備料的回覆套用失敗：物資必須放在使用者可通行且可見的房間。尚未新增物資；原世界與回合已保留。');
 assert.equal(model.dispatches.length,1);
 const after=await world.read();
 assert.equal(after.accountPlayer.usage.calls,before.accountPlayer.usage.calls+1);
 assert.equal(after.world.supplies?.length??0,0);
});
