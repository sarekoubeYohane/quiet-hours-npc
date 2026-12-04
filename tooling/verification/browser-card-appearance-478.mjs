import assert from 'node:assert/strict';
import { startApp } from './real-route-runtime.mjs';
import { launchBrowser } from './browser-runtime.mjs';
import { completeCharacterFields, confirmOpening } from './opening-journey.mjs';

const app = await startApp({ diceFaces: Array(20).fill(4), modelResponder: call => {
  assert.equal(JSON.parse(call.messages.at(-1).content).task, 'character-card-assessment-v1');
  return { bonuses: [] };
} });
let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext();
  const owner = 'appearance-author', accountScope = 'account-operations:' + owner;
  await context.addCookies([{ name: 'qh_local_owner', value: owner, url: app.url }]);
  const request = async (path, body) => {
    const response = await context.request.fetch(app.url + path, {
      method: body === undefined ? 'GET' : 'POST', data: body,
      headers: { Origin: app.url, 'X-World-Time-Policy': 'round-v2' },
    });
    const value = await response.json();
    assert.ok(response.ok(), JSON.stringify(value));
    return { status: response.status(), body: value };
  };
  const { body: scope } = await request('/api/world?workspace=account&accountScope=' + accountScope);
  await request('/api/model-settings', { accountScope, version: 0, mode: 'custom', models: {
    npc: { provider: 'openai', model: 'gpt-6-luna' }, adjudication: { provider: 'openai', model: 'gpt-6.1-sol' },
  } });
  await request('/api/world?workspace=account', { operation: 'set-model-key', mode: 'openai', key: 'fixture-only', operationScope: scope.operationScope });
  const name = '許庭', id = crypto.randomUUID();
  const { body: { draft } } = await request('/api/character-drafts', { id, version: 0, accountScope, concept: '修理鐘錶', fields: completeCharacterFields(name) });
  const { body: { draft: formed } } = await request('/api/character-drafts/form', {
    id, version: draft.version, operationScope: scope.operationScope, worldContext: scope.world.contextId, operationId: Date.now() + ':' + crypto.randomUUID(),
  });
  const page = await context.newPage();
  await page.goto(app.url + '/character-templates?owner=' + owner + '&characterDraft=' + id);
  const picker = page.getByRole('group', { name: '人物圖', exact: true });
  const option = label => picker.getByRole('radio', { name: label, exact: true });
  await picker.waitFor();
  assert.equal(await picker.getByRole('radio').count(), 5);
  assert.ok(await option('通用人形').isChecked());
  await option('Vera').check();
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/character-drafts/form') && r.request().method() === 'POST'),
    page.getByRole('button', { name: '保存配點', exact: true }).click()]);
  await page.reload();
  await picker.waitFor();
  assert.ok(await option('Vera').isChecked());
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/character-cards') && r.request().method() === 'POST'),
    page.getByRole('button', { name: '保存為完成人物卡', exact: true }).click()]);
  const { body: { cards } } = await request('/api/character-cards');
  const card = cards.find(item => item.fields.name === name);
  assert.equal(card.appearanceKey, 'vera');
  assert.deepEqual(card.values, formed.formation.values);
  await page.goto(app.url + '/new?owner=' + owner);
  const avatar = page.getByRole('img', { name: name + ' 的人物圖', exact: true });
  await avatar.waitFor();
  assert.equal(await avatar.getAttribute('src'), '/characters/vera/avatar.webp');
  const { body: { templates } } = await request('/api/scene-templates');
  const scene = templates.find(item => item.name === '街角咖啡館');
  const city = { places: [{ id: 'shop', templateId: scene.id, version: scene.version, name: '時鐘店' }],
    characters: [{ templateId: card.id, version: card.version, placeId: 'shop', roomId: scene.rooms[0].id }] };
  const { input, saved } = await confirmOpening(request, { name: '外觀驗證', city });
  assert.doesNotMatch(JSON.stringify(saved.world), /appearanceKey/);
  await page.goto(app.url + '/observe?owner=' + owner + '&save=' + input.id);
  const actor = page.locator('[data-place-map] [data-character-id]').filter({ hasText: name });
  await actor.waitFor();
  const sprite = actor.locator('img');
  assert.equal(await sprite.getAttribute('src'), '/characters/vera/idle.png');
  await sprite.evaluate(img => img.decode());
  await actor.click();
  await page.getByRole('button', { name: '人物檔案', exact: true }).click();
  const portrait = page.getByRole('region', { name: '人物檔案' }).getByRole('img', { name: name + ' 的人物圖' });
  await portrait.waitFor();
  assert.equal(await portrait.getAttribute('src'), '/characters/vera/portrait.webp');
  await page.getByRole('region', { name: '人物檔案' }).getByRole('button', { name: '查看角色分析' }).click();
  const analysisAvatar = page.getByRole('region', { name: '人物分析' }).getByRole('img', { name: name + ' 的頭像' });
  await analysisAvatar.waitFor();
  assert.equal(await analysisAvatar.getAttribute('src'), '/characters/vera/avatar.webp');
  assert.equal(app.modelRequests.length, 1);
  console.log('人物庫通用預設、四種選圖、保存與重讀、完成卡、開局頭像、場所人物與人物檔案均通過。');
} finally { await browser?.close(); await app.close(); }
