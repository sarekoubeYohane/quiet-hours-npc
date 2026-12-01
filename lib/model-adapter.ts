import { type ModelProvider } from './model-providers';
import { directModels } from './direct-models';
import { chatEndpoint, providerHeaders } from './provider-api';
import { awaitSignal, signalTiming, signalExpired, checkSignal, roundTimePolicy } from './round-time-policy';
import { receiveModelReply, ModelResponseTimeout, ModelStreamFailure, type StreamTiming, type WaitLimits } from './model-stream';
export { ModelResponseTimeout } from './model-stream';
import type { TokenUsage } from './activities';
export const candidateFailureReasons = ['json-parse', 'memory-selection-reference', 'field-format', 'memory-constraint'] as const;
export type CandidateFailureReason = typeof candidateFailureReasons[number];
export function isCandidateFailureReason(value: unknown): value is CandidateFailureReason {
  return candidateFailureReasons.includes(value as CandidateFailureReason);
}
export type ModelFailureKind = 'candidate-format' | 'candidate-validation' | 'transport' | 'timeout' | 'response-body' | 'provider-body' | 'http' | 'request-mismatch' | 'refusal' | 'output-limit' | 'sensitive-response';
export type ModelObservation = {kind:'prepared'|'dispatch';requestId?:string;requestBody?:string;timing?:unknown}|{kind:'fetch-start';at:number}|{kind:'headers';httpStatus:number}|{kind:'response'|'late-response';responseBody:string;httpStatus:number;at?:number;usage?:TokenUsage;stream?:StreamTiming}|{kind:'failure';failure:ModelFailureKind;stage:string;reason?:CandidateFailureReason;detail?:string;stream?:StreamTiming}|{kind:'usage';usage:TokenUsage;at?:number}|{kind:'candidate';raw:string};
export type ModelObserver = (event:ModelObservation)=>void|Promise<void>;
export type ModelService = { key: string; model: string; provider: ModelProvider };
export type ModelMessage = { role: string; content: string };
type ProviderBody={usage?:{prompt_tokens?:number;completion_tokens?:number;prompt_tokens_details?:{cached_tokens?:number}};choices?:{message?:{content?:string;refusal?:string};finish_reason?:string}[]};
type CompletionBody = ProviderBody & {
  usage?: ProviderBody['usage'] & { input_tokens?:number; output_tokens?:number; cache_read_input_tokens?:number; cache_creation_input_tokens?:number; prompt_cache_hit_tokens?:number };
  content?: {type:string; text?:string}[]; stop_reason?:string;
};
export function providerTokenUsage(provider: string, body: CompletionBody | null): TokenUsage | undefined {
  const u = body?.usage;
  if (!u) return;
  const native = provider === 'anthropic';
  const cached = native ? u.cache_read_input_tokens : u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens;
  if (native && [u.cache_read_input_tokens, u.cache_creation_input_tokens].some(n => n !== undefined && (!Number.isFinite(n) || n < 0))) return;
  const input = native && typeof u.input_tokens === 'number' ? u.input_tokens + (cached ?? 0) + (u.cache_creation_input_tokens ?? 0) : u.prompt_tokens;
  const output = native ? u.output_tokens : u.completion_tokens;
  if (typeof input !== 'number' || typeof output !== 'number' || !Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) return;
  return {inputTokens: input, outputTokens: output, ...(cached === undefined ? {} : {cachedInputTokens: cached})};
}
function providerFailure(status:number){
  return status<200||status>=300?Object.assign(Error(status===401?'API Key 無效，請確認它屬於所選服務。':status===402?'模型服務額度不足，請先儲值。':status===429?'模型服務暫時限流或 API 額度不足，請檢查帳號額度後再試。':status===404?'帳號無法使用此模型，請更換模型再試。':`模型服務回應 ${status}，本回合沒有儲存。`), { code: status === 429 || status === 402 ? 'provider_limit' : 'technical_failure' }):undefined;
}
// Injected by the Vite config at build time, like the test-site NPC prompt: 'low', 'high' or 'max'
// enables DeepSeek thinking at that reasoning effort. Absent or any other value keeps it disabled.
// A build-time constant keeps this module free of Worker-only imports; the client bundle reaches it.
declare const __DEEPSEEK_THINKING__: string | undefined;
function deepseekReasoningEffort(): 'low' | 'high' | 'max' | undefined {
  const value = typeof __DEEPSEEK_THINKING__ === 'string' ? __DEEPSEEK_THINKING__ : undefined;
  return value === 'low' || value === 'high' || value === 'max' ? value : undefined;
}
const deepseekReasoningTokens = 4096;
// Also injected at build time. '1' lets a candidate that fails format validation get one repair
// turn (NPC decision, world adjudication and setup work); absent or any other value keeps the original
// contract: an invalid candidate fails the round after a single dispatch.
declare const __FORMAT_REPAIR__: string | undefined;
export function formatRepairEnabled(): boolean {
  return typeof __FORMAT_REPAIR__ === 'string' && __FORMAT_REPAIR__ === '1';
}
// Transport sees only the already filtered transcript and task schema, never World.
export function modelRequestBody(service:Pick<ModelService,'model'|'provider'>,messages:ModelMessage[],schema:object,options:{maxOutputTokens?:number;allowRecall?:boolean;allowThinking?:boolean}={}){
 const {model,provider}=service;
 // Every reply is streamed; OpenAI-compatible services report usage only when asked, in the last chunk.
 const stream={stream:true,stream_options:{include_usage:true}};
 // OpenRouter always ends with a usage chunk; its stream_options is deprecated and has no effect.
 if (provider === 'openrouter') return JSON.stringify({model,messages,temperature:.8,max_tokens:options.maxOutputTokens??2048,stream:true});
 if (provider === 'openai') {
   return JSON.stringify({model,messages,store:false,max_completion_tokens:options.maxOutputTokens??(model==='gpt-6-luna'?2048:4096),
     ...(directModels.includes(model) ? {reasoning_effort:model==='gpt-6-luna'?'none':'low'} : {}),
     response_format:options.allowRecall?{type:'json_object'}:{type:'json_schema',json_schema:{name:'npc_action',strict:true,schema}},...stream});
 }
 const instructions = options.allowRecall ? '僅回傳 JSON 物件。' : '僅回傳符合以下 JSON Schema 的物件：' + JSON.stringify(schema);
 const system = [...messages.filter(message => message.role === 'system').map(message => message.content), instructions].join('\n');
 const conversation = messages.filter(message => message.role !== 'system');
 const limit = options.maxOutputTokens ?? 4096;
 if (provider === 'anthropic') return JSON.stringify({model,system,messages:conversation,max_tokens:limit,stream:true});
 // DeepSeek does not document whether max_tokens covers reasoning tokens, so an opted-in
 // request reserves separate room for them; the decision itself keeps its usual limit.
 // Only callers that opt in think. Measured on the test site (2026-11-25): an NPC decision with
 // thinking returned in about 8 seconds, while world adjudication exceeded the 25-second model
 // deadline twice, so adjudication and authoring tasks keep thinking disabled.
 const effort = provider === 'deepseek' && options.allowThinking ? deepseekReasoningEffort() : undefined;
 return JSON.stringify({model, messages:[{role:'system',content:system}, ...conversation], response_format:{type:'json_object'},
   max_tokens:effort ? limit + deepseekReasoningTokens : limit,
   ...(provider === 'deepseek' ? effort ? {thinking:{type:'enabled'},reasoning_effort:effort} : {thinking:{type:'disabled'}} : {}),...stream});
}
export type ModelRequestOptions = { signal: AbortSignal; observer?: ModelObserver; maxOutputTokens?: number; allowRecall?: boolean; allowThinking?: boolean; onUsage?: (tokens: TokenUsage) => void | Promise<void>; fetcher?: typeof fetch; requestId?: string; /** Who or what this call serves, shown in timeout messages (e.g. 白芷的 NPC 決策). */ label?: string; waitLimits?: WaitLimits } & { onSettled?: () => Promise<void>; beforeDispatch?: (requestId:string|undefined,signal:AbortSignal)=>Promise<void> };
export async function requestModel(service: ModelService, messages: ModelMessage[], schema: object, options: ModelRequestOptions): Promise<string> {
  try { return await executeRequestModel(service,messages,schema,options); } finally { await options.onSettled?.(); }
}
async function executeRequestModel(service: ModelService, messages: ModelMessage[], schema: object, options: ModelRequestOptions): Promise<string> {
const {key, provider} = service;
const fetcher = options.fetcher || fetch;
let r:Response;
const requestSignal = options.signal;
const observe=async(event:ModelObservation)=>{try{await options.observer?.(event);}catch{/* Evidence errors do not change model behavior. */}};
const checkpoint=(event:ModelObservation)=>awaitSignal(observe(event),requestSignal);
const fail=async(kind:ModelFailureKind,stage:string)=>{try{await awaitSignal(observe({kind:'failure',failure:kind,stage}),requestSignal);}catch{if(!requestSignal.aborted)throw Error('實錄保存失敗。');}};
const requestBody=modelRequestBody(service,messages,schema,options);
// Persist the actual bytes before crossing the provider boundary. A crash here
// means dispatch is unknown, not absent. No header or service key is observed.
checkSignal(requestSignal);
await checkpoint({kind:'prepared',requestId:options.requestId,requestBody,timing:signalTiming(requestSignal)});
if(options.beforeDispatch)await awaitSignal(options.beforeDispatch(options.requestId,requestSignal),requestSignal);
checkSignal(requestSignal);
let receivedHeaders:Response|undefined;
let knownUsage:TokenUsage|undefined,bodyReceivedAt:number|undefined,streamTiming:StreamTiming|undefined;
let parsedBody:CompletionBody|undefined,bodyParseFailed=false;
const label=options.label||'模型呼叫';
const mask=(text:string)=>key?text.split(key).join('<REDACTED>'):text;
const work=(async()=>{
  // The event is synchronous up to the observer's first await; this is the
  // actual invocation boundary, distinct from durable prepared.
  void observe({kind:'fetch-start',at:Date.now()});
  checkSignal(requestSignal);
  const reply=await receiveModelReply(provider,signal=>fetcher(chatEndpoint(provider),{
    method:'POST',redirect:'manual',headers:{...providerHeaders(provider,key),'Content-Type':'application/json',...(options.requestId?{'X-Decision-Request-Id':options.requestId}:{})},signal,body:requestBody}),
    {signal:requestSignal,label,limits:options.waitLimits??{firstByteMs:roundTimePolicy.modelFirstByteMs,idleMs:roundTimePolicy.modelIdleMs},
     onHeaders:async response=>{receivedHeaders=response;await observe({kind:'headers',httpStatus:response.status});},
     // Evidence only: a late reply never resumes parsing, accounting, dice or world effects.
     onLate:late=>{void observe({kind:'late-response',responseBody:late.body,httpStatus:late.response.status,at:Date.now(),stream:late.timing});}});
  const {response,body}=reply;
  streamTiming=reply.timing;
  // A provider ignoring abort may arrive after the round has stopped. Capture
  // evidence only; it never resumes parsing, accounting, dice or world effects.
  bodyReceivedAt=Date.now();
  if(!signalExpired(requestSignal)){
    try{parsedBody=JSON.parse(body);}catch{bodyParseFailed=true;}
    knownUsage=providerTokenUsage(provider, parsedBody ?? null);
  }
  const observed=observe({kind:signalExpired(requestSignal)?'late-response':'response',responseBody:body,httpStatus:response.status,at:bodyReceivedAt,usage:knownUsage,stream:streamTiming});
  // Received usage is accounting evidence even when the trace storage hangs.
  // Start settlement now; still await trace durability before surfacing a
  // settlement failure, so original-request recovery can read known evidence.
  const accounted=knownUsage?Promise.resolve(options.onUsage?.(knownUsage)):Promise.resolve();
  accounted.catch(()=>{});
  await observed;
  await accounted;
  return {response,body};
})();
const bounded=awaitSignal(work,requestSignal);
// Attach a rejection handler before awaiting the checkpoint, even if a local
// service rejects synchronously while SQLite is writing dispatch evidence.
bounded.catch(()=>{});
await checkpoint({kind:'dispatch',requestId:options.requestId,requestBody});
try { const received=await bounded;r=received.response; }
catch(e) {
  if(e instanceof Error&&['player_budget','account_budget_busy'].includes(String((e as Error&{code?:string}).code)))throw e;
  // The waits inside the stream are named; an expired round window is reported the same way.
  const streamError=e instanceof ModelResponseTimeout||e instanceof ModelStreamFailure?e:undefined;
  const timeout=streamError instanceof ModelResponseTimeout||signalExpired(requestSignal)||e instanceof Error&&e.name==='TimeoutError';
  const kind:ModelFailureKind=timeout?'timeout':streamError?.failure==='provider-error'||streamError?.failure==='format'?'provider-body':receivedHeaders?'response-body':'transport';
  const stream=streamError?.timing??streamTiming;
  try{await awaitSignal(observe({kind:'failure',failure:kind,stage:receivedHeaders?'response-body':'dispatch',...(streamError?{detail:mask(streamError.message)}:{}),...(stream?{stream}:{})}),requestSignal);}catch{if(!requestSignal.aborted)throw Error('實錄保存失敗。');}
  const knownFailure=receivedHeaders&&providerFailure(receivedHeaders.status);
  if(knownFailure)throw knownFailure;
  if(streamError instanceof ModelResponseTimeout){streamError.message=mask(streamError.message);throw streamError;}
  if(streamError)throw Error(mask(streamError.message));
  if(timeout)throw new ModelResponseTimeout('work-window',label,stream??{assembled:false,fetchStartedAt:Date.now(),chunks:0,contentChars:0,reasoningChars:0},0);
  throw Error('無法連線至模型服務，本回合沒有推進。');
}
const providerError=providerFailure(r.status);
if(bodyParseFailed){await fail(providerError?'http':'provider-body','provider-parse');if(providerError)throw providerError;throw Error('模型服務未回傳有效資料，本回合沒有推進。');}
if(!parsedBody||typeof parsedBody!=='object'){await fail('provider-body','provider-parse');if(providerError)throw providerError;throw Error('模型服務未回傳有效資料，本回合沒有推進。');}
const choice=provider === 'anthropic'
  ? {message:{content:Array.isArray(parsedBody.content) ? parsedBody.content.filter(block=>block?.type==='text').map(block=>block.text).join('') : '',refusal:parsedBody.stop_reason==='refusal'},finish_reason:parsedBody.stop_reason==='max_tokens'?'length':parsedBody.stop_reason}
  : parsedBody.choices?.[0];
if(knownUsage)await checkpoint({kind:'usage',usage:knownUsage,at:bodyReceivedAt});
if(typeof choice?.message?.content==='string')await checkpoint({kind:'candidate',raw:choice.message.content});
if(providerError){await fail('http','provider-response');throw providerError;}
const responseRequestId = r.headers.get('x-decision-request-id');
if(responseRequestId && responseRequestId !== options.requestId){await fail('request-mismatch','response-association');throw Error('模型回覆不屬於本次請求。');}
checkSignal(requestSignal);
if(choice?.message?.refusal){await fail('refusal','provider-response');throw Error('模型未接受這次場景請求，本回合沒有儲存。');}
if(choice?.finish_reason==='length'){await fail('output-limit','provider-response');throw Error('模型回覆超過長度限制，本回合沒有儲存。');}
const raw=choice?.message?.content||'';
if(typeof raw==='string'&&raw.includes(key)){await fail('sensitive-response','response-validation');throw Error('模型回覆包含敏感資料，本回合沒有推進。');}
return raw;
}
