/* eslint-disable @typescript-eslint/no-require-imports -- #418：製作工作的檢查分三類、失敗訊息講明步驟與原因；經 route、替身資料庫與腳本模型。 */
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=name=>require(path.join(process.env.QUIET_HOURS_TEST_BUILD,`${name}.cjs`));
const origin='https://test.invalid',owner='test-owner',workspace='/api/world?workspace=account',modelKey='controlled-authoring-key';
const operationId=()=>Date.now()+':'+crypto.randomUUID();
const usage={inputTokens:20,outputTokens:10};
const fields={name:'柳生',appearance:'深色外套',personality:'安靜',abilities:'沒有特殊設定',background:'在河畔跟長輩學修鐘',initialMemories:'雨停了',beliefs:'重視承諾',preferences:'沒有特殊設定',directions:'找到老鐘',startLocation:''};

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
const calls=async a=>(await a.read()).accountPlayer.usage.calls;

const generation=id=>({operation:'generate-character-template',operationId:id,characterGeneration:{description:'她在河邊長大。',fields:{...fields,background:'',directions:''}}});
// 人物欄位補寫的回覆不合契約：回應的訊息、只派送一次、已付用量保留、同一操作身分重送回放原結果。
async function refusedGeneration(reply){
 const {scriptedModel}=load('scripted-model');
 const a=await account(),before=await calls(a),id=operationId();
 const model=scriptedModel(()=>({reply,usage}));
 const result=await a.operate(generation(id),{modelTransport:model});
 assert.equal(result.status,502,JSON.stringify(result.body));
 assert.equal(result.body.generatedCharacter,undefined);
 assert.equal(model.dispatches.length,1);
 assert.equal(await calls(a),before+1,'已付用量保留');
 const again=await a.operate(generation(id),{modelTransport:model});
 assert.equal(again.status,502);
 assert.equal(again.body.error,result.body.error);
 assert.equal(model.dispatches.length,1,'重送回放原結果，不再派送');
 return result.body.error;
}

test('回覆不是有效 JSON 時訊息指出步驟：人物欄位補寫的回覆解析失敗，原草稿保留，已付用量保留',async()=>{
 assert.equal(await refusedGeneration('這不是 JSON'),'人物欄位補寫的回覆解析失敗：欄位 $：收到 "無法解析的文字（14 bytes）"，預期 有效的 JSON 物件。原設定已保留。');
});

test('人物欄位補寫的回覆欄位不合契約時，訊息指出欄位、收到什麼、預期什麼',async()=>{
 assert.equal(await refusedGeneration({background:42,directions:'修鐘'}),'人物欄位補寫的回覆驗證失敗：欄位 background：收到 42，預期 字串。原設定已保留。');
});

test('失敗訊息裡的秘密仍遮罩：回覆帶著模型 Key 時，訊息不含 Key',async()=>{
 const error=await refusedGeneration({background:'河邊',directions:'修鐘',note:modelKey});
 assert.equal(error,'人物欄位補寫的回覆驗證失敗：欄位 $["note"]：收到 "<REDACTED>"，預期 省略人物範本以外的欄位。原設定已保留。');
});

test('回覆超過大小上限時訊息指出步驟，不帶回覆內容',async()=>{
 assert.equal(await refusedGeneration('{"background":"'+'河'.repeat(32000)+'"}'),'人物欄位補寫的回覆解析失敗：回覆超過大小上限。原設定已保留。');
});

// 人物卡判讀：形成 route 第一次在受理前失敗，再以同一操作身分經 world route 帶腳本模型送出。
async function assessCard(a,reply={bonuses:[]}){
 const {scriptedModel}=load('scripted-model');
 const draft=(await a.ok('/api/character-drafts',{id:crypto.randomUUID(),version:0,concept:'修鐘的人',fields,accountScope:a.scope.operationScope})).draft;
 const input={id:draft.id,version:draft.version,operationId:operationId(),operationScope:a.scope.operationScope,worldContext:a.scope.world.contextId};
 await a.leavePending('/api/character-drafts/form',input);
 const model=scriptedModel(()=>({reply,usage}));
 const sent=await a.operate({operation:'assess-character-card',operationId:input.operationId,target:draft.id},{modelTransport:model});
 return {input,model,sent,draft};
}

test('人物卡判讀的回覆不合契約時，訊息只指出欄位與預期，回覆內容不進回應與私有決策實錄',async()=>{
 const a=await account(),before=await calls(a);
 const {input,model,sent,draft}=await assessCard(a,{bonuses:[{target:'luck',source:'background',quote:'判讀時引用的句子',substantive:false}]});
 assert.equal(sent.status,502,JSON.stringify(sent.body));
 assert.equal(sent.body.error,'人物卡判讀的回覆驗證失敗：欄位 bonuses[0].target：預期 strength、endurance、dexterity、perception、appearance、capacity 其中之一。尚未形成數值，原文字已保留。');
 assert.equal(model.dispatches.length,1);
 assert.equal(await calls(a),before+1);
 const after=await a.read(input.operationId);
 for(const leaked of ['luck','判讀時引用的句子'])assert.ok(!JSON.stringify([sent.body,after.decisionTrace]).includes(leaked),leaked);
 // 形成 route 回放失敗結果：尚未形成，原文字保留。
 const replayed=await a.request('/api/character-drafts/form',input);
 assert.equal(replayed.status,502);
 assert.equal(replayed.body.error,sent.body.error);
 assert.equal(replayed.body.draft.formation,undefined);
 assert.deepEqual(replayed.body.draft.fields,draft.fields);
 assert.equal(model.dispatches.length,1);
});

// 一份選了一位人物、數個場所的開局草稿。
async function openingDraft(a,places=[{id:'home'}],extra={},character={placeId:'home',roomId:'front'}){
 const {sent,input}=await assessCard(a);
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 const formed=(await a.ok('/api/character-drafts/form',input)).draft;
 const card=(await a.ok('/api/character-cards',{id:formed.id,version:formed.version,operationScope:a.scope.operationScope})).card;
 const scene=async objects=>(await a.ok('/api/scene-templates',{accountScope:a.scope.operationScope,id:crypto.randomUUID(),version:0,name:'工房',note:'',rooms:[{id:'front',name:'工作間'}],objects,connections:[]})).template;
 const plain=await scene([]);
 const city={places:[],characters:[{templateId:card.id,version:card.version,...character}],...extra};
 for(const place of places){const source=place.objects?await scene(place.objects):plain;city.places.push({id:place.id,templateId:source.id,version:source.version,name:place.id});}
 return (await a.ok('/api/opening-drafts',{operationScope:owner,id:crypto.randomUUID(),version:0,body:{name:'AI配置世界',step:3,description:'在工房生活，增加一張桌子',city}})).draft;
}
// 開局整理：整理 route 第一次在受理前失敗，再以同一操作身分經 world route 帶腳本模型送出，最後由整理 route 回放並結算。
async function arrange(a,draft,work,script){
 const {scriptedModel}=load('scripted-model');
 const input={operationScope:owner,id:draft.id,version:draft.version,operationId:operationId(),worldContext:a.scope.world.contextId,...work};
 await a.leavePending('/api/opening-drafts/arrange',input);
 const before=await calls(a),model=scriptedModel(task=>({reply:script(task.input),usage}));
 const send=()=>a.operate({operation:'arrange-opening',operationId:input.operationId,target:draft.id},{modelTransport:model});
 const sent=await send();
 return {input,before,model,sent,send,settle:()=>a.request('/api/opening-drafts/arrange',input)};
}
const proposal=(input,spaces=[{placeId:'home',rooms:[],objects:[],connections:[]}])=>({characters:input.city.characters.map(actor=>({templateId:actor.templateId,placeId:'home',roomId:'front',homeId:'home',homeRoomId:null,workplaceIds:[],ownedPlaceIds:[]})),backgroundPeople:[],relationships:[],accessGrants:[],finalization:{spaces,walks:[]}});
// 回覆不合契約的整理：只派送一次、已付用量保留、重送回放、整理 route 把紀錄結為失敗而草稿不變。
async function refusedArrangement(a,draft,run,error){
 assert.equal(run.sent.status,502,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,error);
 assert.equal(run.model.dispatches.length,1);
 assert.equal(await calls(a),run.before+1,'已付用量保留');
 const again=await run.send();
 assert.equal(again.status,502);
 assert.equal(again.body.error,error);
 assert.equal(run.model.dispatches.length,1,'重送回放原結果，不再派送');
 const settled=await run.settle();
 assert.equal(settled.body.arrangement.state,'failed');
 assert.equal(settled.body.arrangement.error,error);
 assert.equal(settled.body.arrangement.city,undefined);
 assert.deepEqual(settled.body.draft.body,draft.body);
 assert.equal(settled.body.draft.version,draft.version);
}

test('回覆違反契約規則時訊息指出原因：AI 開局整理新增未選場所，回應說明回覆驗證失敗並指出欄位，原開局草稿保留，模型只被派送一次',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},task=>proposal(task,[{placeId:'home',rooms:[],objects:[],connections:[]},{placeId:'harbor',rooms:[],objects:[],connections:[]}]));
 await refusedArrangement(a,draft,run,'AI 開局整理的回覆驗證失敗：欄位 finalization.spaces[1].placeId：收到 "harbor"，預期 已選場所的 ID（不能新增未選場所）。原設定已保留。');
});

test('AI 開局整理的回覆不符回覆格式時，訊息指出第一個不合的欄位',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},task=>({...proposal(task),relationships:'沒有'}));
 await refusedArrangement(a,draft,run,'AI 開局整理的回覆驗證失敗：欄位 relationships：收到 "沒有"，預期 陣列。原設定已保留。');
});

test('AI 開局整理遇到不可修正的失敗時，訊息仍是固定的一句，並寫對工作名稱',async()=>{
 const a=await account(),draft=await openingDraft(a);
 const run=await arrange(a,draft,{},()=>{throw Error('provider unavailable');});
 assert.equal(run.sent.status,502,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,'AI 開局整理未能完成，原設定已保留。');
});

test('補路建議的回覆不合契約時，訊息指出是補路建議的回覆驗證失敗',async()=>{
 const a=await account();
 const draft=await openingDraft(a,[{id:'home'},{id:'kris'},{id:'cafe'}],{finalization:{spaces:[],walks:[{places:['home','kris'],minutes:6}]}});
 const first=await arrange(a,draft,{recommendRoads:true},task=>proposal(task));
 assert.equal(first.sent.status,200,JSON.stringify(first.sent.body));
 const reviewed=(await first.settle()).body.arrangement;
 const run=await arrange(a,draft,{repairOf:{operationId:reviewed.operationId,version:reviewed.version}},()=>({walks:[{places:['kris','cafe'],minutes:999}]}));
 await refusedArrangement(a,draft,run,'補路建議的回覆驗證失敗：欄位 walks[0].minutes：收到 999，預期 最多 180。原設定已保留。');
});

const heavy=Array.from({length:80},(_,index)=>({id:'item-'+index,name:'物'.repeat(80),roomId:'front',state:{}}));

test('開局整理的選取內容過長時不派送：受理前回應說明輸入過長，沒有用量，整理紀錄結為失敗',async()=>{
 const a=await account();
 const draft=await openingDraft(a,['home','b','c','d','e','f'].map(id=>({id,objects:heavy})));
 const run=await arrange(a,draft,{},task=>proposal(task));
 assert.equal(run.sent.status,400,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,'開局整理輸入過長，請減少選取內容後另行明示操作。');
 assert.equal(run.model.dispatches.length,0);
 assert.equal(await calls(a),run.before);
 const settled=await run.settle();
 assert.equal(settled.status,400);
 assert.equal(settled.body.arrangement.state,'failed');
 assert.equal(settled.body.arrangement.error,run.sent.body.error);
 assert.deepEqual(settled.body.draft.body,draft.body);
});

test('補路依據的原建議已變更時不派送：受理前回應說明補路依據已變更',async()=>{
 const a=await account();
 const draft=await openingDraft(a,[{id:'home'},{id:'kris'},{id:'cafe'}],{finalization:{spaces:[],walks:[{places:['home','kris'],minutes:6}]}});
 const first=await arrange(a,draft,{recommendRoads:true},task=>proposal(task));
 const reviewed=(await first.settle()).body.arrangement;
 const {scriptedModel}=load('scripted-model');
 const input={operationScope:owner,id:draft.id,version:draft.version,operationId:operationId(),worldContext:a.scope.world.contextId,repairOf:{operationId:reviewed.operationId,version:reviewed.version}};
 await a.leavePending('/api/opening-drafts/arrange',input);
 // 補路操作等待恢復期間，原建議的版本變了。整理 route 會擋下對舊建議的修改，所以直接改替身資料庫。
 await a.store.database().prepare('UPDATE opening_arrangements SET revision=revision+1 WHERE owner=? AND draft_id=? AND operation_id=?').bind(owner,draft.id,reviewed.operationId).run();
 const before=await calls(a),model=scriptedModel(()=>({reply:{walks:[]},usage}));
 const sent=await a.operate({operation:'arrange-opening',operationId:input.operationId,target:draft.id},{modelTransport:model});
 assert.equal(sent.status,409,JSON.stringify(sent.body));
 assert.equal(sent.body.error,'補路依據已變更。');
 assert.equal(sent.body.operationSettled,true);
 assert.equal(model.dispatches.length,0);
 assert.equal(await calls(a),before);
 const settled=await a.request('/api/opening-drafts/arrange',input);
 assert.equal(settled.body.arrangement.state,'failed');
 assert.equal(settled.body.arrangement.error,'補路依據已變更。');
});

test('整理流程的開局備料在草稿組不出候選世界時不派送：受理前回應說明要先完成起點與物資配置',async()=>{
 const a=await account();
 const draft=await openingDraft(a,[{id:'home'}],{},{placeId:'home',roomId:'front',homeId:'elsewhere'});
 const run=await arrange(a,draft,{purpose:'resources',resourceRequest:'飲水'},()=>({supplies:[],furnishingGrants:[],unavailable:[]}));
 assert.equal(run.sent.status,409,JSON.stringify(run.sent.body));
 assert.equal(run.sent.body.error,'請先完成起點與物資配置。');
 assert.equal(run.sent.body.operationSettled,true);
 assert.equal(run.model.dispatches.length,0);
 assert.equal(await calls(a),run.before);
});

// 以真正的開局 API 建立一個尚在第 0 回合的世界。
async function openingWorld(objects=[]){
 const {POST,GET}=load('route'),store=load('store');store.install(load('world').seedWorld());
 const sceneResponse=await load('scene-templates-route').POST(new Request(origin+'/api/scene-templates',{method:'POST',headers:{origin},body:JSON.stringify({accountScope:'account-operations:test-owner',id:crypto.randomUUID(),version:0,name:'住宅',note:'住戶日常起居',rooms:[{id:'front',name:'客廳'}],connections:[],objects})}));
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
 const prepare=async(services,resourceRequest='飲水和簡餐')=>post({operation:'prepare-opening-resources',resourceRequest,expectedVersion:(await read()).version,operationId:operationId()},services);
 return {read,post,prepare,store};
}
// 沒有派送：模型沒被呼叫、帳號累計用量不變、世界沒有新增物資。
async function notDispatched(world,act){
 const {scriptedModel}=load('scripted-model');
 const before=await world.read(),model=scriptedModel(()=>({reply:{supplies:[],furnishingGrants:[],unavailable:[]},usage}));
 const result=await act({modelTransport:model});
 assert.equal(model.dispatches.length,0);
 const after=await world.read();
 assert.deepEqual(after.accountPlayer.usage,before.accountPlayer.usage);
 assert.equal(after.world.supplies?.length??0,before.world.supplies?.length??0);
 assert.equal(after.world.openingResources,undefined);
 return result;
}

test('使用者輸入不合規定時不派送：開局物資需求超過字數上限，回應說明輸入超過上限，沒有派送模型',async()=>{
 const world=await openingWorld();
 const result=await notDispatched(world,services=>world.prepare(services,'水'.repeat(1601)));
 assert.equal(result.status,409,JSON.stringify(result.body));
 assert.equal(result.body.error,'請以 1600 字以內描述開局物資需求。');
});

test('世界前提不成立時不派送：已經推進過回合的世界，回應說明開局物資只能在第 0 回合準備，沒有派送模型',async()=>{
 const world=await openingWorld();
 const advanced=await world.post({operation:'advance',minutes:5,timeContract:'five-minute-v1',operationId:operationId()});
 assert.equal(advanced.status,200,JSON.stringify(advanced.body));
 assert.ok((await world.read()).world.turn>0);
 const result=await notDispatched(world,services=>world.prepare(services));
 assert.equal(result.status,409,JSON.stringify(result.body));
 assert.equal(result.body.error,'日常物資只能在自訂世界第 0 回合準備。');
});

test('開局物資的依據超出容量時不派送：受理前回應說明依據超出容量',async()=>{
 const world=await openingWorld(heavy.map(item=>({...item,state:Object.fromEntries(Array.from({length:4},(_,index)=>['k'+index,'值'.repeat(80)]))})));
 const result=await notDispatched(world,services=>world.prepare(services));
 assert.equal(result.status,400,JSON.stringify(result.body));
 assert.equal(result.body.error,'開局物資依據超出容量，未進行裁定。');
});

test('開局備料的回覆無法套用到世界時，訊息指出是套用失敗與原因，世界沒有新增物資',async()=>{
 const {scriptedModel}=load('scripted-model');
 const world=await openingWorld(),before=await world.read();
 const model=scriptedModel(task=>({reply:{supplies:[{region:'nowhere',kind:'water',label:'瓶裝水',portions:4,responsible:task.input.actors[0].id,allowedTo:[task.input.actors[0].id],reason:'住戶備妥的日常物資'}],furnishingGrants:[],unavailable:[]},usage}));
 const result=await world.prepare({modelTransport:model});
 assert.equal(result.status,502,JSON.stringify(result.body));
 assert.equal(result.body.error,'開局備料的回覆套用失敗：物資必須放在使用者可通行且可見的房間。尚未新增物資；原世界與回合已保留。');
 assert.equal(model.dispatches.length,1);
 const after=await world.read();
 assert.equal(after.accountPlayer.usage.calls,before.accountPlayer.usage.calls+1);
 assert.equal(after.world.supplies?.length??0,0);
});
