import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './real-route-runtime.mjs';
import { launchBrowser } from './browser-runtime.mjs';

const app = await startApp();
let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext();
  context.setDefaultTimeout(90000);
  context.setDefaultNavigationTimeout(180000);
  const owner = 'park-review';
  await context.addCookies([{ name: 'qh_local_owner', value: owner, url: app.url }]);
  const editor = await context.newPage();
  await editor.goto(app.url + '/scene-templates?owner=' + owner);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  await editor.getByRole('button', { name: /公園（複製共用範本）/ }).click();
  await editor.getByLabel('場所名稱', { exact: true }).fill('河岸公園');
  await editor.getByText('房間材質與家具擺設（選填）', { exact: true }).click();
  const outside = editor.getByRole('checkbox', { name: '戶外分區（無矮牆）' });
  assert.equal(await outside.isChecked(), true);
  async function saveTemplate() {
    const response = editor.waitForResponse(r => r.url().includes('/api/scene-templates') && r.request().method() === 'POST');
    await button(editor, '保存場景範本').click();
    assert.ok((await response).ok());
  }
  await saveTemplate();

  await editor.reload();
  await editor.getByRole('button', { name: /^河岸公園/ }).click();
  if (!await outside.isVisible()) await editor.getByText('房間材質與家具擺設（選填）', { exact: true }).click();
  for (const area of ['長椅區', '草地']) {
    await editor.getByLabel('擺設房間').selectOption({ label: area });
    assert.equal(await outside.isChecked(), true);
  }

  const observe = await context.newPage();
  await observe.goto(app.url + '/new?owner=' + owner);
  await observe.getByLabel('加入 店主', { exact: true }).check();
  await button(observe, '下一步：場景與安排').click();
  await button(observe, '加入 河岸公園').click();
  await observe.locator('[name="opening-name"]').fill('戶外連線驗收');
  await button(observe, '人物').click();
  await observe.getByLabel('店主起始場所', { exact: true }).selectOption({ label: '河岸公園' });
  await observe.getByLabel('店主起始房間', { exact: true }).selectOption({ label: '草地' });
  await button(observe, '下一步：核對開局').click();
  await button(observe, '確認開局，進入觀察').click();
  await observe.waitForURL(url => url.pathname === '/observe');
  const path = observe.getByRole('img', { name: '步道 · 小路 · 開啟', exact: true });
  const segment = path.locator('.place-path-segment').first();
  await segment.waitFor();
  const length = await segment.boundingBox();
  assert.ok(length && Math.max(length.width, length.height) > 0);
  const rooms = observe.locator('[data-room-id]');
  assert.equal(await rooms.count(), 2);
  for (const room of await rooms.all()) {
    assert.deepEqual(await room.evaluate(el => [getComputedStyle(el).borderLeftWidth, getComputedStyle(el, '::before').content]), ['0px', 'none']);
  }
  await button(observe, '清單').click();
  await observe.getByRole('region', { name: '目前觀看場所' }).getByText('步道：開啟', { exact: true }).waitFor();
  await button(observe, '俯視圖').click();
  const id = new URL(observe.url()).searchParams.get('save');
  function storedWorld() {
    const db = new DatabaseSync(app.sqlitePath, { readOnly: true });
    try {
      const row = db.prepare('SELECT w.version,w.state FROM worlds w JOIN world_saves s ON w.owner=s.storage_owner WHERE s.owner=? AND s.id=?').get(owner, id);
      assert.ok(row);
      return row;
    } finally { db.close(); }
  }
  const before = storedWorld();
  await outside.uncheck();
  await editor.getByLabel('矮牆圖').selectOption('wall-plaster');
  await saveTemplate();
  await observe.reload();
  await observe.getByRole('img', { name: '步道 · 門 · 開啟', exact: true }).waitFor();
  const lawn = observe.locator('[data-room-id$=":room:lawn"]');
  assert.equal(await lawn.getAttribute('data-wall-art'), 'wall-plaster');
  assert.equal(await lawn.evaluate(el => getComputedStyle(el).borderLeftWidth), '4px');
  assert.deepEqual(storedWorld(), before);
  assert.equal(app.modelRequests.length, 0);
  console.log('公園兩個戶外分區無矮牆，步道可見。草地改回室內後同一存檔顯示牆與門，世界內容相同。');
} finally {
  await browser?.close();
  await app.close();
}
