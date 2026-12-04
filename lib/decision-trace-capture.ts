import type { World, Character } from './world';
import { providerTokenUsage, isCandidateFailureReason, type ModelObserver, type ModelObservation } from './model-adapter';
import type { StreamTiming } from './model-stream';
import { decisionTraceLimits, omitDecisionTraceContent, skeletonStep, type DecisionTrace } from './decision-traces';
import { actorHistoryKeys, traceOmissionLayers, traceSkeletonGap } from './decision-trace-omission';
import { redactDiagnosticText, sensitiveDiagnosticKey } from './diagnostic-redaction';
import type { DispatchKind } from './costs';

export function traceActorSnapshot(actor:Character) {
  return structuredClone({id:actor.id,location:actor.location,region:actor.region,physical:actor.physical,activity:actor.activity,plan:actor.plan,
    mentalEnergy:actor.mentalEnergy,arrangements:actor.arrangements,observationSequence:actor.observationSequence,needs:actor.needs,preferences:actor.preferences,habits:actor.habits,habitEvidence:actor.habitEvidence,habitEvidenceDropped:actor.habitEvidenceDropped,
    focusIntentId:actor.focusIntentId,pursuitArchived:actor.pursuitArchived,pursuitArchivedDropped:actor.pursuitArchivedDropped,pursuitTrace:actor.pursuitTrace,pursuitTraceDropped:actor.pursuitTraceDropped,eventHabits:actor.eventHabits,pausedActivity:actor.pausedActivity,intents:actor.intents});
}

// Observer-only snapshots never become World fields or prompt inputs. Each is
// frozen at the dispatch boundary, including relevant facts that did not change.
export function traceWorldSnapshot(world: World) {
  return structuredClone({minute:world.minute,turn:world.turn,phones:world.phones,objects:world.objects||[],supplies:world.supplies||[],
    scene:world.scene,environment:world.scene?.external||{},naturalChanges:world.naturalChanges||[],routineRules:world.routineRules||[],
    actors:world.characters.map(traceActorSnapshot)});
}
// Arrival times of the streamed pieces, kept so the first-response and idle limits can be tuned
// from real calls. The saved responseBody is the reply assembled from those pieces.
function streamEvidence(stream:StreamTiming){
  return {responseAssembledFromStream:stream.assembled,...(stream.headersAt?{headersReceivedAt:stream.headersAt}:{}),firstChunkAt:stream.firstChunkAt,firstContentAt:stream.firstContentAt,lastChunkAt:stream.lastChunkAt,streamChunks:stream.chunks};
}
export function createDecisionTrace(context: Pick<DecisionTrace,'operationId'|'requestId'|'operation'|'baseVersion'|'contextId'|'outcome'> & {deployment?:unknown;timePolicy?:{version:string;leaseCreatedAt:number;workDeadline:number;leaseDeadline:number;clientMs:number};accounting?:{windowStartedAt:number}}, checkpoint?: (trace:DecisionTrace)=>Promise<void>) {
  const secrets=new Set<string>();let unknownCredentials=false,omittedOriginalBytes=0;
  // 超過單筆上限時已省略到第幾層（#382）：1 世界快照、2 請求本文、3 回合結束的世界與人物記憶、4 只剩骨架。只增不減。
  let omissionLayer=0;
  const omitContent=()=>unknownCredentials||omissionLayer>=4;
  const trace:DecisionTrace={...context,schemaVersion:1,acceptedAt:Date.now(),lastKnownStage:'accepted',dispatches:[],steps:[],gaps:[],redacted:false};
  const steps=trace.steps as {kind:string;actorId?:string;source:string;data:unknown;at:number}[];
  const scrub=(value:unknown,depth=0):unknown=>{
    if(depth>48){(trace.gaps as string[]).push('redaction-depth-limit');return '<OMITTED>';}
    if(typeof value==='string'){
      let clean=redactDiagnosticText(value,secrets);
      // A provider body contains JSON encoded messages and candidate strings.
      // Retain the original byte string whenever recursively masking it changes nothing.
      try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object'){
        const masked=scrub(parsed,depth+1);if(JSON.stringify(parsed)!==JSON.stringify(masked))clean=JSON.stringify(masked);
      }}catch{/* A malformed body is still useful evidence, except secrets. */}
      if(clean!==value)trace.redacted=true;
      return clean;
    }
    if(Array.isArray(value))return value.map(item=>scrub(item,depth+1));
    if(value&&typeof value==='object'){
      const item=value as Record<string,unknown>;
      return Object.fromEntries(Object.entries(item).map(([key,entry])=>{
        const secret=sensitiveDiagnosticKey.test(key)||((key==='value'||key==='from')&&typeof item.key==='string'&&sensitiveDiagnosticKey.test(item.key));
        if(secret)trace.redacted=true;
        return [redactDiagnosticText(key,secrets),secret?'<REDACTED>':scrub(entry,depth+1)];
      }));
    }
    return value;
  };
  // 只有真的少存了東西才標出那一層，沒有派送的操作不會被標「省略了派送的世界快照」。
  const markOmitted=(layer:1|2|3)=>{const gaps=trace.gaps as string[],gap=traceOmissionLayers[layer-1].gap;if(!gaps.includes(gap))gaps.push(gap);};
  const withoutActorHistory=(data:unknown)=>{
    if(!data||typeof data!=='object')return data;const item=data as Record<string,unknown>;
    if(actorHistoryKeys.some(key=>key in item)){for(const key of actorHistoryKeys)delete item[key];markOmitted(3);}
    return data;
  };
  const step=(kind:string,actorId:string|undefined,data:unknown,source='program')=>{
    const item={kind,actorId,source,data:unknownCredentials?{gap:'trace-content-omitted'}:structuredClone(data),at:Date.now()};
    if(!unknownCredentials&&omissionLayer>=4)item.data=skeletonStep(item)?.data;
    else if(omissionLayer>=3&&kind==='npc-feedback')withoutActorHistory(item.data);
    steps.push(item);trace.lastKnownStage=kind;
  };
  const observer=(task:DispatchKind,actor:Character|undefined,world:World,provider:string,model:string,key:string,legacy?:ModelObserver,retainContent=false):ModelObserver=>{
    // 沒有對象人物的派送預設只留收據；經模型任務 module 派送的製作工作明示保存送出內容與回覆（#413）。
    const keep=!!actor||retainContent;
    secrets.add(key);let active:Record<string,unknown>|undefined;
    return async(event:ModelObservation)=>{
      await legacy?.(event);
      if(event.kind==='prepared'){
        active={sequence:trace.dispatches.length+1,task,actorId:actor?.id,requestId:event.requestId,provider,model,startedAt:Date.now(),
          price:world.modelPrices?.find(p=>p.provider===provider&&p.model===model)??null,
          ...(omitContent()||!keep?{}:{...(omissionLayer>=2?(markOmitted(2),{}):{requestBody:event.requestBody}),...(!actor?{}:omissionLayer>=1?(markOmitted(1),{}):{worldSnapshot:traceWorldSnapshot(world)})}),stage:'dispatch-prepared',signal:event.timing??null};
        trace.dispatches.push(active);trace.lastKnownStage='dispatch-prepared';
      }else if(active&&event.kind==='fetch-start'){active.fetchStartedAt=event.at;return;}
      else if(active&&event.kind==='dispatch'){if(active.stage==='dispatch-prepared')active.stage='dispatched';trace.lastKnownStage=String(active.stage);}
      else if(active&&event.kind==='headers'){active.httpStatus=event.httpStatus;active.headersReceivedAt=Date.now();active.stage='response-headers';trace.lastKnownStage='response-headers';}
      else if(active&&(event.kind==='response'||event.kind==='late-response')){if(keep&&!omitContent())active.responseBody=event.responseBody;active.httpStatus=event.httpStatus;active.receivedAt=event.at??Date.now();if(event.kind==='response'&&event.usage){active.usage=event.usage;active.usageKnownAt=event.at??Date.now();}if(event.stream)Object.assign(active,streamEvidence(event.stream));active.stage=event.kind==='late-response'?'late-discarded':'received';trace.lastKnownStage=String(active.stage);if(event.kind==='late-response'){
        active.discarded=true;
        try{const usage=providerTokenUsage(provider,JSON.parse(event.responseBody));if(usage)active.lateUsage=usage;}catch{/* Malformed late bodies remain raw evidence. */}
      }}
      else if(active&&event.kind==='usage'){active.usage=event.usage;active.usageKnownAt=event.at??Date.now();}
      else if(active&&event.kind==='candidate'){if(keep&&!omitContent())active.rawCandidate=event.raw;active.stage='candidate-received';trace.lastKnownStage='candidate-received';}
      else if(active&&event.kind==='failure'){if(event.stream)Object.assign(active,streamEvidence(event.stream));active.failure={kind:event.failure,stage:event.stage,...(event.detail&&!omitContent()?{detail:scrub(event.detail)}:{}),...(isCandidateFailureReason(event.reason)?{reason:event.reason}:{})};active.stage=event.failure;trace.lastKnownStage=event.failure;}
      await persist();
    };
  };
  let writes=Promise.resolve();
  // 依序省略下一層；第四層改成骨架，之後不再量測（避免每個保存點都序列化整份內容）。
  const omitNextLayer=()=>{
    omissionLayer++;
    const dispatches=trace.dispatches as Record<string,unknown>[];
    const drop=(key:string,layer:1|2)=>{for(const dispatch of dispatches)if(key in dispatch){delete dispatch[key];markOmitted(layer);}};
    if(omissionLayer===1)drop('worldSnapshot',1);
    else if(omissionLayer===2)drop('requestBody',2);
    else if(omissionLayer===3){if('result' in trace){delete trace.result;markOmitted(3);}for(const item of steps)if(item.kind==='npc-feedback')withoutActorHistory(item.data);}
    else{
      for(const dispatch of dispatches)for(const key of ['requestBody','responseBody','rawCandidate','worldSnapshot','parsedCandidate','validation'])delete dispatch[key];
      for(const item of steps)item.data=skeletonStep(item)?.data;
      delete trace.result;
    }
  };
  const snapshot=()=>{
    if(!omitContent()){
      let measured=new TextEncoder().encode(JSON.stringify(trace)).byteLength;
      if(measured>decisionTraceLimits.recordBytes&&!omittedOriginalBytes){omittedOriginalBytes=measured;trace.omittedOriginalBytes=measured;}
      while(measured>decisionTraceLimits.recordBytes&&omissionLayer<4){
        omitNextLayer();
        if(omissionLayer<4)measured=new TextEncoder().encode(JSON.stringify(trace)).byteLength;
      }
    }
    const value=unknownCredentials?omitDecisionTraceContent(trace,'credential-redaction-unavailable',true):omissionLayer>=4?omitDecisionTraceContent(trace,traceSkeletonGap,false,omittedOriginalBytes):trace;
    const cleaned=scrub(value) as DecisionTrace;cleaned.redacted=trace.redacted||unknownCredentials;return cleaned;
  };
  const checkpoints:{sequence:number;startedAt:number;completedAt?:number}[]=[];trace.checkpoints=checkpoints;
  const persist=async()=>{if(checkpoint){
    const point={sequence:checkpoints.length+1,startedAt:Date.now()} as {sequence:number;startedAt:number;completedAt?:number};
    if(checkpoints.length<256)checkpoints.push(point);
    const copy=snapshot();writes=writes.then(async()=>{await checkpoint(copy);point.completedAt=Date.now();});await writes;
  }};
  const finish=(outcome:DecisionTrace['outcome'],world?:World,resultVersion?:number)=>{
    trace.outcome=outcome;trace.resultVersion=resultVersion;
    if(world&&!omitContent()){if(omissionLayer<3)trace.result=traceWorldSnapshot(world);else markOmitted(3);}
    return snapshot();
  };
  const discard=(kind:string)=>{const active=trace.dispatches.at(-1) as Record<string,unknown>|undefined;if(active){active.discarded=true;active.failure={kind,stage:active.stage};active.stage='discarded';}};
  const gap=(reason:string)=>{const gaps=trace.gaps as string[];if(!gaps.includes(reason))gaps.push(reason);};
  return {observer,step,finish,persist,gap,discard,omitUnsafeContent:()=>{unknownCredentials=true;gap('credential-redaction-unavailable');},registerSecret:(key:string)=>{secrets.add(key);}};
}
