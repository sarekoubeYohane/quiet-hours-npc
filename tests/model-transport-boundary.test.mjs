// 守門（#420，見 #338）：應用程式與領域程式中，只有主持執行層（含模型任務 module）直接呼叫模型傳輸。
// 純讀原始碼文字，不載入任何模組。回想服務的 embedding／向量索引、模型設定頁讀供應商模型清單不是模型任務，不在這條規則內。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
async function sources(directory) {
  const found = [];
  for (const entry of await readdir(join(repo, directory), { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await sources(path));
    else if (/\.tsx?$/.test(entry.name)) found.push(path);
  }
  return found;
}
const files = await Promise.all((await Promise.all(['lib', 'app', 'components'].map(sources))).flat()
  .map(async path => ({ path: path.replaceAll('\\', '/'), text: await readFile(join(repo, path), 'utf8') })));
const using = pattern => files.filter(file => pattern.test(file.text)).map(file => file.path).sort();

// 模型傳輸本身：interface、正式的串流 adapter 與它包的 `requestModel`。
const transport = ['lib/model-adapter.ts', 'lib/model-transport.ts'];
// 主持執行層中唯一呼叫模型傳輸的地方。
const caller = 'lib/model-task.ts';

test('只有模型任務 module 呼叫模型傳輸', () => {
  assert.deepEqual(using(/\b(requestModel|streamingTransport)\b/), [...transport, caller].sort(), '主持執行層以外出現 requestModel 或 streamingTransport');
  assert.deepEqual(using(/\.send\(\s*\{\s*service\b/), [caller], '主持執行層以外對模型傳輸呼叫 send');
});

test('模型傳輸 interface 只被模型任務 module、腳本模型與帶入傳輸的服務型別引用', () => {
  // `adjudication.ts` 只取型別：world route 第二個參數 `WorldTaskServices.modelTransport` 的宣告。
  assert.deepEqual(using(/from '(?:\.|@\/lib)\/model-transport'/), ['lib/adjudication.ts', caller, 'lib/scripted-model.ts'].sort());
  assert.match(files.find(file => file.path === 'lib/adjudication.ts').text, /import type \{ ModelTransport \} from '\.\/model-transport'/);
});

test('正式程式不引用腳本模型，供應商的對話端點只在模型傳輸內', () => {
  assert.deepEqual(using(/from '(?:\.|@\/lib)\/scripted-model'/), []);
  assert.deepEqual(using(/\bchatEndpoint\(/), ['lib/model-adapter.ts', 'lib/provider-api.ts']);
});

test('handler 拿不到派送接線，只拿得到模型任務', () => {
  const handlers = files.find(file => file.path === 'lib/host-operations.ts').text;
  assert.doesNotMatch(handlers, /\b(dispatchModel|modelSignal|beforeDispatch|ModelDispatch)\b/);
  const runtime = files.find(file => file.path === 'lib/host-runtime.ts').text;
  const context = runtime.slice(runtime.indexOf('export type OperationContext'), runtime.indexOf('export type OperationOutcome'));
  assert.ok(context.length > 0, '找不到 OperationContext 的宣告');
  assert.doesNotMatch(context, /\b(dispatchModel|modelSignal)\b/, 'OperationContext 仍帶著派送接線');
  assert.match(context, /\bmodelTasks\b/, 'OperationContext 沒有模型任務');
});
