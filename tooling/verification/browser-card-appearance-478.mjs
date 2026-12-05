import assert from 'node:assert/strict';
import { startApp } from './real-route-runtime.mjs';
import { launchBrowser } from './browser-runtime.mjs';
import { completeCharacterFields, confirmOpening } from './opening-journey.mjs';

const oldLooks = [
  { key: 'cass', label: 'Cass' }, { key: 'vera', label: 'Vera', name: '陳澄' },
  { key: 'kris', label: 'Kris' }, { key: 'owner', label: '店主' },
];
const standingLooks = [
  { key: 'curly-blouson', label: '捲髮短外套', name: '許庭' },
  { key: 'topknot-flared-skirt', label: '髮髻傘裙', name: '林春' },
  { key: 'silver-longcoat', label: '銀髮長大衣', name: '王秋' },
  { key: 'buzzcut-wide-cuffs', label: '短髮反摺寬褲', name: '周冬' },
];
const looks = [...oldLooks, ...standingLooks];
// 具名測試角色從自訂卡選圖，其餘三人沿用既有範例卡的來源身分。
const customLooks = looks.filter(look => look.name);
const art = (look, file) => '/characters/' + look.key + '/' + file;

async function checkImage(image, src, standing = false) {
  await image.waitFor();
  assert.equal(await image.getAttribute('src'), src);
  const shape = await image.evaluate(async img => {
    await img.decode();
    const { width, height } = img.getBoundingClientRect();
    return { width, height, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit };
  });
  assert.ok(shape.width > 0 && shape.height > 0, src + ' 應可見');
  if (standing) {
    assert.deepEqual([shape.naturalWidth, shape.naturalHeight], [48, 96], src);
    assert.ok(['contain', 'scale-down'].includes(shape.fit) || Math.abs(shape.width / shape.height - .5) < .01,
      src + ' 應等比顯示完整人物：' + JSON.stringify(shape));
  }
}

const app = await startApp({ diceFaces: Array(20 * customLooks.length).fill(4), modelResponder: call => {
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
  const page = await context.newPage();
  const picker = page.getByRole('group', { name: '人物圖', exact: true });
  const option = label => picker.getByRole('radio', { name: label, exact: true });
  const waitForSave = path => page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'POST' && r.ok());

  for (const look of customLooks) {
    const id = crypto.randomUUID();
    const { body: { draft } } = await request('/api/character-drafts', { id, version: 0, accountScope, concept: '修理鐘錶', fields: completeCharacterFields(look.name) });
    const { body: { draft: formed } } = await request('/api/character-drafts/form', {
      id, version: draft.version, operationScope: scope.operationScope, worldContext: scope.world.contextId, operationId: Date.now() + ':' + crypto.randomUUID(),
    });
    await page.goto(app.url + '/character-templates?owner=' + owner + '&characterDraft=' + id);
    await picker.waitFor();
    assert.ok(await option('通用人形').isChecked());
    if (look === customLooks[0]) {
      assert.equal(await picker.getByRole('radio').count(), 9);
      for (const choice of looks) {
        const label = picker.locator('label').filter({ has: page.getByRole('radio', { name: choice.label, exact: true }) });
        const standingOnly = standingLooks.includes(choice);
        await checkImage(label.locator('img'), art(choice, standingOnly ? 'idle.png' : 'avatar.webp'), standingOnly);
      }
    }
    await option(look.label).check();
    await Promise.all([waitForSave('/api/character-drafts/form'), page.getByRole('button', { name: '保存配點', exact: true }).click()]);
    await page.reload();
    await picker.waitFor();
    assert.ok(await option(look.label).isChecked());
    await Promise.all([waitForSave('/api/character-cards'), page.getByRole('button', { name: '保存為完成人物卡', exact: true }).click()]);
    const { body: { cards } } = await request('/api/character-cards');
    const card = cards.find(item => item.fields.name === look.name);
    assert.equal(card.appearanceKey, look.key);
    assert.deepEqual(card.values, formed.formation.values);
  }

  const { body: { cards } } = await request('/api/character-cards');
  const people = looks.map(look => {
    const card = look.name ? cards.find(c => c.fields.name === look.name) : cards.find(c => c.shared && c.fields.name === look.label);
    assert.ok(card, look.label);
    return { look, card, name: card.fields.name, standingOnly: standingLooks.includes(look) };
  });
  await page.goto(app.url + '/new?owner=' + owner);
  for (const { look, name, standingOnly } of people) {
    await checkImage(page.getByRole('img', { name: name + ' 的人物圖', exact: true }),
      art(look, standingOnly ? 'idle.png' : 'avatar.webp'), standingOnly);
  }
  const { body: { templates } } = await request('/api/scene-templates');
  const scene = templates.find(item => item.name === '街角咖啡館');
  const city = { places: [{ id: 'shop', templateId: scene.id, version: scene.version, name: '時鐘店' }],
    characters: people.map(({ card }) => ({ templateId: card.id, version: card.version, placeId: 'shop', roomId: scene.rooms[0].id })) };
  const { input, saved } = await confirmOpening(request, { name: '外觀驗證', city });
  assert.doesNotMatch(JSON.stringify(saved.world), /appearanceKey/);
  await page.goto(app.url + '/observe?owner=' + owner + '&save=' + input.id);
  const actor = name => page.locator('[data-place-map] [data-character-id]').filter({ hasText: name });
  for (const { look, name } of people) await checkImage(actor(name).locator('img'), art(look, 'idle.png'), true);
  await actor(people[0].name).click();
  await page.getByRole('button', { name: '人物檔案', exact: true }).click();
  const profile = page.getByRole('region', { name: '人物檔案', exact: true });
  const analysis = page.getByRole('region', { name: '人物分析', exact: true });
  for (const { look, name, standingOnly } of people) {
    if (name !== people[0].name) {
      await analysis.getByLabel('正在分析的人物').selectOption({ label: name });
      await analysis.getByRole('heading', { name, exact: true }).waitFor();
      await analysis.getByRole('button', { name: '人物檔案', exact: true }).click();
    }
    await profile.getByRole('heading', { name, exact: true }).waitFor();
    if (standingOnly) {
      const initial = profile.getByRole('img', { name: name + ' 的人物圖暫不可用', exact: true });
      assert.equal(await initial.innerText(), name[0]);
    } else {
      await checkImage(profile.getByRole('img', { name: name + ' 的人物圖', exact: true }), art(look, 'portrait.webp'));
    }
    await profile.getByRole('button', { name: '查看角色分析', exact: true }).click();
    await analysis.getByRole('heading', { name, exact: true }).waitFor();
    if (standingOnly) {
      await analysis.getByText(name[0], { exact: true }).waitFor();
      assert.equal(await analysis.getByRole('img', { name: name + ' 的頭像', exact: true }).count(), 0);
    } else {
      await checkImage(analysis.getByRole('img', { name: name + ' 的頭像', exact: true }), art(look, 'avatar.webp'));
    }
  }
  assert.equal(app.modelRequests.length, customLooks.length);
  console.log('通用人形預設，八款選圖可見。四款新站姿與自選 Vera 經選圖、保存重讀、完成卡與開局，八人在場所、檔案與分析的圖像或首字符合登記。');
} finally { await browser?.close(); await app.close(); }
