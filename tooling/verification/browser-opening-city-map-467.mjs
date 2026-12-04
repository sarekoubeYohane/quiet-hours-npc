import assert from 'node:assert/strict';
import { startApp } from './real-route-runtime.mjs';
import { launchBrowser } from './browser-runtime.mjs';

const app = await startApp();
let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1120, height: 820 } });
  const owner = 'city-map-author', id = crypto.randomUUID();
  await context.addCookies([{ name: 'qh_local_owner', value: owner, url: app.url }]);
  const read = async path => (await context.request.get(app.url + path)).json();
  const scenes = (await read('/api/scene-templates')).templates;
  const actor = (await read('/api/character-cards')).cards.find(card => card.fields.name === '店主');
  const places = ['Kris 的住處', '街角咖啡館'].map((name, index) => {
    const scene = scenes.find(value => value.name === name);
    return { id: 'p' + index, templateId: scene.id, version: scene.version, name };
  });
  const body = { name: '城市簡圖驗證', description: '', step: 3, city: { places,
    characters: [{ templateId: actor.id, version: actor.version, placeId: 'p1', roomId: scenes.find(s => s.id === places[1].templateId).rooms[0].id }],
    finalization: { spaces: [], walks: [{ places: ['p0', 'p1'], minutes: 12 }] } } };
  const draftPath = '/api/opening-drafts?id=' + id;
  const created = await context.request.post(app.url + '/api/opening-drafts', {
    headers: { Origin: app.url }, data: { operationScope: owner, id, version: 0, body },
  });
  assert.ok(created.ok(), await created.text());
  const before = (await read(draftPath)).world;
  const page = await context.newPage();
  await page.goto(app.url + '/new?owner=' + owner + '&draft=' + id);
  const editor = page.getByRole('region', { name: '城市簡圖位置' });
  const chip = index => editor.getByRole('button', { name: '移動' + places[index].name });
  await editor.scrollIntoViewIfNeeded();
  const firstBox = await chip(0).boundingBox(), secondBox = await chip(1).boundingBox();
  assert.equal(firstBox.x, secondBox.x);
  const stepY = secondBox.y - firstBox.y;
  const drag = async (index, dx, dy) => {
    const box = await chip(index).boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
  };
  await drag(0, firstBox.width * 1.8, stepY);
  await drag(1, 0, -stepY);
  await page.getByText('已保存至帳號', { exact: true }).waitFor();
  const savedDraft = await read(draftPath);
  assert.deepEqual(savedDraft.draft.body.mapPositions, [{ placeId: 'p0', x: 1, y: 1 }, { placeId: 'p1', x: 0, y: 0 }]);
  assert.deepEqual(savedDraft.world, before);
  await page.reload(); await editor.scrollIntoViewIfNeeded();
  const lowerRight = await chip(0).boundingBox(), upperLeft = await chip(1).boundingBox();
  assert.ok(lowerRight.x > upperLeft.x && lowerRight.y > upperLeft.y);
  await page.getByRole('button', { name: '下一步：核對開局' }).click();
  await page.getByRole('button', { name: '確認開局，進入觀察' }).click();
  await page.waitForURL(url => url.pathname === '/observe' && url.searchParams.get('save') === id);
  const diagram = page.getByRole('region', { name: '城市簡圖' });
  const observed = await Promise.all(places.map(place => diagram.getByRole('button', { name: '觀看' + place.name }).boundingBox()));
  assert.ok(observed[0].x > observed[1].x && observed[0].y > observed[1].y);
  assert.match(await diagram.innerText(), /12 分鐘/);
  assert.deepEqual((await read('/api/world?save=' + id)).world.configuration, before.configuration);
  assert.equal(app.modelRequests.length, 0);
  console.log('兩個場所拖曳、草稿重開、正式確認與觀察頁相對位置一致；步行 12 分鐘，零模型呼叫。');
} finally { await browser?.close(); await app.close(); }
