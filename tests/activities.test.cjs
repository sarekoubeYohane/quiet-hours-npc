/* eslint-disable @typescript-eslint/no-require-imports -- Tests load a temporary transpiled build. */
const { originalWorldInput } = require('./original-scope-fixture.cjs');

const {fixtureDecision}=require('./pursuit-fixture.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fromBuild = name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, `${name}.cjs`));
const { seedWorld, record, resolve } = fromBuild('world');
const { advanceActivities, currentUsage, canContinue, BudgetExceeded } = fromBuild('activities');
const { aiDecision } = require('../tooling/verification/direct-model-entries.cjs')(fromBuild);
const { learnHabit, habitViews, habitsForDecision, habitStrength } = fromBuild('habits');
const { POST } = fromBuild('route');
const store = fromBuild('store');
const options = (decide, extras = {}) => ({ minutes: 15, mode: 'openai', modelKey: 'openai:test', limits: { calls: 120, tokens: 500000 }, decide, ...extras });
// #417：decide 不再收到用量回報的 callback；計次與用量回報由 callback 本身（正式路徑是模型任務 module）負責。
const restful = async () => ({ action: { type: 'rest' }, durationMinutes: 90 });
// 模擬模型任務 module 在請求送出時的計次。
const counted = world => { const usage = world.aiUsage; usage.calls++; usage.totalCalls++; usage.unknownCalls++; usage.totalUnknownCalls++; };

const worldWithAdjudication = require('./fixtures/ai-world.cjs')(seedWorld);
const learnStartedHabit = (world, character, action, from) => { resolve(world, character, action); learnHabit(world, character, action, from); };


test('90-minute activities reuse five later rounds without calls or duplicate memories', async () => {
  const world = worldWithAdjudication(); let calls = 0;
  const opts = options(async (...args) => { calls++; return restful(...args); });
  await advanceActivities(world, opts);
  const memories = world.characters.map(c => c.memories.length);
  for (let i = 0; i < 5; i++) await advanceActivities(world, opts);
  assert.equal(calls, 4); assert.equal(world.turn, 6);
  assert.equal(world.aiUsage.savedDecisions, 20);
  assert.deepEqual(world.characters.map(c => c.memories.length), memories);
  await advanceActivities(world, opts); assert.equal(calls, 8);
});

test('an intervention interrupts only its recipient and is consumed by the next action', async () => {
  const world = worldWithAdjudication(); const called = [];
  const opts = options(async (w, c, u) => { called.push(c.id); return restful(w, c, u); });
  await advanceActivities(world, opts); called.length = 0;
  record(world, 'observer', '先休息吧', 'intervention', ['vera']);
  await advanceActivities(world, opts);
  assert.deepEqual(called, ['vera']); called.length = 0;
  await advanceActivities(world, opts); assert.deepEqual(called, []);
});

test('private thoughts stay private while actually noticed generic phone sound offers recipient reevaluation', async () => {
  const world = worldWithAdjudication(); await advanceActivities(world, options(restful));
  const vera = world.characters.find(c => c.id === 'vera');
  const cass = world.characters.find(c => c.id === 'cass');
  record(world, 'kris', '私密想法', 'reflect', ['kris']);
  assert.equal(canContinue(world, cass, 'openai:test'), true);
  assert.equal(canContinue(world, vera, 'openai:test'), true);
  const priorRandom=Math.random;Math.random=()=>0.8;
  try{resolve(world, cass, { type: 'message', target: 'vera', content: '晚安' });}finally{Math.random=priorRandom;}
  assert.equal(canContinue(world, vera, 'openai:test'), false);
  assert.equal(canContinue(world, world.characters.find(c => c.id === 'kris'), 'openai:test'), true);
});

test('a watched departure interrupts an activity and changing models invalidates plans', async () => {
  const world = worldWithAdjudication(); await advanceActivities(world, options(restful));
  const kris = world.characters.find(c => c.id === 'kris');
  kris.attentionConditions = [{ kind: 'person', source: 'cass', region: '' }];
  resolve(world, world.characters.find(c => c.id === 'cass'), { type: 'move', target: 'cafe' });
  assert.equal(canContinue(world, kris, 'openai:test'), false);
  assert.equal(canContinue(world, world.characters.find(c => c.id === 'vera'), 'openai:other'), false);
});

test('budget prevents new requests, survives a reload, and resets its hourly window', async () => {
  const world = worldWithAdjudication(); const now = Date.now(); let calls = 0;
  const opts = options(async (...args) => { calls++; counted(args[0]); return restful(...args); }, { now, limits: { calls: 4, tokens: 30000 } });
  await advanceActivities(world, opts);
  const reloaded = JSON.parse(JSON.stringify(world));
  await assert.rejects(advanceActivities(reloaded, opts), BudgetExceeded);
  assert.equal(calls, 4); assert.equal(reloaded.turn, 1);
  const fresh = currentUsage(reloaded, now + 3600001);
  assert.equal(fresh.calls, 0); assert.equal(fresh.totalCalls, 4);
});

test('API failure rolls back a partial round but persists attempts and reported tokens', async () => {
  const world = worldWithAdjudication(); store.install(world); const originalFetch = global.fetch; let calls = 0;
  global.fetch = async (_fixtureUrl,_fixtureInit) => ++calls === 1 ? Response.json({ usage: { prompt_tokens: 100, completion_tokens: 20 }, choices: [{ message: { content: JSON.stringify(fixtureDecision(JSON.parse(JSON.parse(_fixtureInit.body).messages[1].content),{ type: 'rest', target: '', content: '', mood: '平靜', durationMinutes: 90, intents: [] })) } }] }) : new Response('', { status: 429 });
  try {
    await POST(new Request('https://test.invalid/api/world', { method: 'POST', headers: { origin: 'https://test.invalid', 'X-World-Time-Policy':'round-v2' }, body: JSON.stringify(originalWorldInput({ operationId: `${Date.now()}:${crypto.randomUUID()}`, operation: 'set-model-key', mode: 'openai', key: 'unit-test-key' }, 'test-owner')) }));
    const response = await POST(new Request('https://test.invalid/api/world', { method: 'POST', headers: { origin: 'https://test.invalid', 'X-World-Time-Policy':'round-v2' }, body: JSON.stringify(originalWorldInput({ operationId: `${Date.now()}:${crypto.randomUUID()}`, operation: 'advance', minutes: 15, mode: 'openai', model: 'gpt-6-luna' }, 'test-owner')) }));
    assert.equal(response.status, 502);
    const saved = store.snapshot();
    assert.equal(saved.minute, world.minute); assert.equal(saved.turn, 0);
    assert.deepEqual(saved.characters, world.characters); assert.deepEqual(saved.events, world.events);
    assert.equal(saved.aiUsage.calls, 2); assert.equal(saved.aiUsage.unknownCalls, 1);
    assert.equal(saved.aiUsage.inputTokens, 100); assert.equal(saved.aiUsage.outputTokens, 20);
    assert.equal(JSON.stringify(saved).includes('unit-test-key'), false);
  } finally { global.fetch = originalFetch; }
});

test('API persists a completed round and rejects origin mismatch before requesting AI', async () => {
  store.install(worldWithAdjudication()); const originalFetch = global.fetch; let calls = 0;
  global.fetch = async (_fixtureUrl,_fixtureInit) => { calls++; return Response.json({ usage: { prompt_tokens: 10, completion_tokens: 5 }, choices: [{ message: { content: JSON.stringify(fixtureDecision(JSON.parse(JSON.parse(_fixtureInit.body).messages[1].content),{ type: 'rest', target: '', content: '', mood: '', durationMinutes: 90, intents: [] })) } }] }); };
  const request = origin => new Request('https://test.invalid/api/world', { method: 'POST', headers: { origin, 'X-World-Time-Policy':'round-v2' }, body: JSON.stringify(originalWorldInput({ operationId: `${Date.now()}:${crypto.randomUUID()}`, operation: 'advance', minutes: 15, mode: 'openai', model: 'gpt-6-luna', limits: { calls: 4, tokens: 30000 } }, 'test-owner')) });
  try {
    await POST(new Request('https://test.invalid/api/world', { method: 'POST', headers: { origin: 'https://test.invalid', 'X-World-Time-Policy':'round-v2' }, body: JSON.stringify(originalWorldInput({ operationId: `${Date.now()}:${crypto.randomUUID()}`, operation: 'set-model-key', mode: 'openai', key: 'unit-test-key' }, 'test-owner')) }));
    await POST(new Request('https://test.invalid/api/world', { method: 'POST', headers: { origin: 'https://test.invalid', 'X-World-Time-Policy':'round-v2' }, body: JSON.stringify(originalWorldInput({ operationId: `${Date.now()}:${crypto.randomUUID()}`, operation: 'set-budget', mode: 'openai', limits: { calls: 4, tokens: 30000 } }, 'test-owner')) }));
    assert.equal((await POST(request('https://other.invalid'))).status, 403); assert.equal(calls, 0);
    const first = await POST(request('https://test.invalid')); assert.equal(first.status, 200);
    assert.equal((await first.json()).limitReached, true); assert.equal(store.snapshot().turn, 1);
    const second = await POST(request('https://test.invalid')); assert.equal(second.status, 429);
    assert.equal(calls, 4); assert.equal(store.snapshot().turn, 1);
  } finally { global.fetch = originalFetch; }
});

test('model payload includes only recent memories and reports usage even with invalid JSON', async () => {
  const world = worldWithAdjudication(); const character = world.characters[0];
  character.memories = Array.from({ length: 80 }, (_, i) => ({ time: i, text: `memory-${i}` }));
  let payload, tokens;
  const fakeFetch = async (url, init) => { payload = JSON.parse(init.body); return Response.json({ usage: { prompt_tokens: 42, completion_tokens: 8 }, choices: [{ message: { content: 'invalid JSON' } }] }); };
  await assert.rejects(aiDecision(world, character, 'unit-test-key', 'gpt-6-luna', 'openai', fakeFetch, usage => tokens = usage));
  assert.equal(JSON.parse(payload.messages[1].content).self.memories.length, 12);
  assert.equal(payload.response_format.json_schema.strict, true);
  assert.deepEqual(tokens, { inputTokens: 42, outputTokens: 8 });
});

test('a habit needs three different world days, not repeated actions in one day', () => {
  const world = worldWithAdjudication(), character = world.characters[0];
  for (let i = 0; i < 10; i++) learnStartedHabit(world, character, { type: 'work', target: 'tidy' }, character.location);
  assert.equal(habitViews(world, character)[0].days, 1);
  assert.equal(habitsForDecision(world, character).length, 0);
  world.minute += 1440; learnStartedHabit(world, character, { type: 'work', target: 'tidy' }, character.location);
  assert.equal(habitViews(world, character)[0].established, false);
  world.minute += 1440; learnStartedHabit(world, character, { type: 'work', target: 'tidy' }, character.location);
  assert.equal(habitViews(world, character)[0].established, true);
  assert.equal(habitsForDecision(world, character)[0].observedDays, 3);
  assert.equal(JSON.parse(JSON.stringify(character)).habits[0].observedDays.length, 3);
});

test('habit relevance respects time and place, and unused habits weaken', () => {
  const world = worldWithAdjudication(), character = world.characters[0];
  for (let i = 0; i < 3; i++) { world.minute = 1260 + i * 1440; learnStartedHabit(world, character, { type: 'rest' }, character.location); }
  const strength = habitStrength(character.habits[0], world.minute);
  assert.equal(habitsForDecision(world, character).length, 1);
  character.location = 'cafe'; assert.equal(habitsForDecision(world, character).length, 0);
  character.location = 'kris-home';
  world.minute += 360; assert.equal(habitsForDecision(world, character).length, 0);
  world.minute = 4140 + 7 * 1440;
  assert.equal(habitViews(world, character)[0].fading, true);
  assert.ok(Math.abs(habitStrength(character.habits[0], world.minute) - strength / 2) < 0.00001);
  world.minute += 7 * 1440; assert.equal(habitsForDecision(world, character).length, 0);
});

test('continuation, demo mode, invalid actions and observer requests do not create habit evidence', async () => {
  const demo = worldWithAdjudication(); await advanceActivities(demo, options(restful, { mode: 'demo', modelKey: 'demo' }));
  assert.ok(demo.characters.every(c => !c.habits));
  const invalid = worldWithAdjudication(); await advanceActivities(invalid, options(async () => ({ action: { type: 'work', target: 'invalid-task' }, durationMinutes: 60 })));
  assert.ok(invalid.characters.every(c => !c.habits));
  const world = worldWithAdjudication(); record(world, 'observer', '請休息', 'intervention', ['cass']);
  await advanceActivities(world, options(restful));
  assert.equal(world.characters[0].habits, undefined);
  const prior = JSON.stringify(world.characters[1].habits);
  await advanceActivities(world, options(restful));
  assert.equal(JSON.stringify(world.characters[1].habits), prior);
});

test('model receives only its own established habits, without raw statistics or other private patterns', async () => {
  const world = worldWithAdjudication(), cass = world.characters[0], vera = world.characters[1];
  for (let i = 0; i < 3; i++) {
    world.minute = 1260 + i * 1440;
    learnStartedHabit(world, cass, { type: 'work', target: 'tidy' }, cass.location);
    learnStartedHabit(world, vera, { type: 'work', target: 'craft' }, vera.location);
  }
  let payload;
  const fakeFetch = async (url, init) => { payload = JSON.parse(init.body); return Response.json({ choices: [{ message: { content: JSON.stringify(fixtureDecision(JSON.parse(JSON.parse(init.body).messages[1].content),{ type: 'rest', target: '', content: '', mood: '', durationMinutes: 60, intents: [] })) } }] }); };
  await aiDecision(world, cass, 'unit-test-key', 'gpt-6-luna', 'openai', fakeFetch);
  const data = JSON.parse(payload.messages[1].content);
  assert.equal(data.learnedHabits.length, 1);
  assert.equal(data.self.habits, undefined);
  assert.match(data.learnedHabits[0].tendency, /整理/);
  assert.equal(data.learnedHabits.some(h => h.tendency.includes('畫髮飾')), false);
  assert.equal(JSON.stringify(data.learnedHabits).includes('lastSeen'), false);
});

