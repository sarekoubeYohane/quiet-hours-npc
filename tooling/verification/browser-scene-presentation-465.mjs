import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './real-route-runtime.mjs';
import { launchBrowser } from './browser-runtime.mjs';

const app = await startApp();
let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1100, height: 880 } });
  const owner = 'layout-review';
  await context.addCookies([{ name: 'qh_local_owner', value: owner, url: app.url }]);
  const editor = await context.newPage();
  context.setDefaultNavigationTimeout(120000);
  editor.setDefaultTimeout(90000);
  editor.setDefaultNavigationTimeout(180000);
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  await editor.goto(app.url + '/scene-templates?owner=' + owner);
  await editor.getByRole('button', { name: /公寓套房/ }).click();
  await editor.getByLabel('場所名稱', { exact: true }).fill('擺設驗收');
  await editor.getByText('房間材質與家具擺設（選填）', { exact: true }).click();
  await editor.getByLabel('要擺放的物件').selectOption('desk-lamp');
  await editor.getByLabel('物件圖', { exact: true }).selectOption('chair');
  await editor.getByLabel('水平翻轉').check();
  const grid = editor.getByLabel('房間的擺設', { exact: true });
  const piece = button(editor, '擺放檯燈');
  await piece.scrollIntoViewIfNeeded();
  const box = await grid.boundingBox(), lamp = await piece.boundingBox();
  await editor.mouse.move(lamp.x + lamp.width / 2, lamp.y + lamp.height / 2);
  await editor.mouse.down();
  await editor.mouse.move(box.x + box.width * 3.5 / 6, box.y + box.height * 4.5 / 5, { steps: 5 });
  await editor.mouse.up();
  assert.equal(await editor.getByLabel('格子列').inputValue(), '5');
  await button(editor, '保存場景範本').click();
  await editor.getByText('場景範本已保存。', { exact: false }).first().waitFor();

  const observer = await context.newPage();
  observer.setDefaultTimeout(90000);
  observer.setDefaultNavigationTimeout(180000);
  await observer.goto(app.url + '/new?owner=' + owner);
  await observer.getByLabel('加入 店主', { exact: true }).check();
  await button(observer, '下一步：場景與安排').click();
  await button(observer, '加入 擺設驗收').click();
  await observer.locator('[name="opening-name"]').fill('呈現資料驗收');
  await button(observer, '人物').click();
  await observer.getByLabel('店主起始場所', { exact: true }).selectOption({ label: '擺設驗收' });
  await observer.getByLabel('店主起始房間', { exact: true }).selectOption({ label: '房間' });
  await button(observer, '下一步：核對開局').click();
  await button(observer, '確認開局，進入觀察').click();
  await observer.waitForURL(url => url.pathname === '/observe');
  const floor = observer.locator('[data-room-id$=":room:studio"]');
  const drawn = observer.locator('[data-object-id$=":object:desk-lamp"]');
  await drawn.locator('[data-item-art="chair"]').waitFor();
  const saveId = new URL(observer.url()).searchParams.get('save');
  function storedWorld() {
    const db = new DatabaseSync(app.sqlitePath, { readOnly: true });
    try {
      const saved = db.prepare('SELECT w.version,w.state FROM worlds w JOIN world_saves s ON w.owner=s.storage_owner WHERE s.owner=? AND s.id=?').get(owner, saveId);
      assert.ok(saved);
      return saved;
    } finally { db.close(); }
  }
  const before = storedWorld();
  const opening = await (await context.request.get(app.url + '/api/opening-drafts?id=' + saveId + '&operationScope=' + owner)).json();
  assert.ok(opening.draft.sources.scenes.length);
  assert.ok(opening.draft.sources.scenes.every(scene => !('presentation' in scene)));
  assert.equal(await floor.getAttribute('data-floor-art'), 'floor-wood');
  await editor.getByLabel('地板圖').selectOption('floor-tile');
  await editor.getByLabel('物件圖', { exact: true }).selectOption('lamp');
  const saved = editor.waitForResponse(r => r.url().includes('/api/scene-templates') && r.request().method() === 'POST' && r.ok());
  await button(editor, '保存場景範本').click();
  await saved;
  await observer.reload();
  await drawn.locator('[data-item-art="lamp"]').waitFor();
  assert.equal(await floor.getAttribute('data-floor-art'), 'floor-tile');
  assert.deepEqual(storedWorld(), before);
  console.log('Saved a dragged and flipped lamp; live save reloaded the second floor and furniture selection with identical world state.');
} finally {
  await browser?.close();
  await app.close();
}

