// 不經模型任務 module、直接呼叫模型傳輸的入口（#420 從 `lib/` 搬出）。只給測試與 `tooling/` 的量測、診斷腳本使用：
// 正式程式一律經 `lib/model-task.ts` 派送，`lib/`、`app/`、`components/` 不得引用這個檔（`tests/model-transport-boundary.test.mjs` 守門）。
// 這裡沒有預算、租約、派送預留、計次、費用與格式修正；每個入口只是「拿任務內容問一次，交給同一個判定」。
// `load(name)` 回傳轉譯後的 `lib/<name>` 模組，例如 `name => require(path.join(process.env.QUIET_HOURS_TEST_BUILD, name + '.cjs'))`。
module.exports = load => {
  const ask = (service, content, options) => load('model-adapter').requestModel(service, content.messages, content.contract, options);
  const withLimit = (content, options) => ({ ...options, ...(content.maxOutputTokens === undefined ? {} : { maxOutputTokens: content.maxOutputTokens }) });

  /** 問一次製作工作（`xxxTask(...)` 的任務內容），回傳判定通過的結果；不合契約時拋出判定附的錯誤。 */
  async function askOnce(content, service, options) {
    const verdict = await content.judge(await ask(service, content, withLimit(content, options)));
    if (verdict.valid) return verdict.value;
    throw 'reason' in verdict ? verdict.error ?? Error(verdict.reason) : Error('這個入口不支援續答。');
  }

  /** NPC 自主決策：只做回想續答，沒有格式修正（格式修正只在模型任務 module）。 */
  async function aiDecision(world, character, key, model, provider, fetcher = fetch, onUsage, recall) {
    let content = load('models').npcDecisionTask(world, character, key, model, provider, recall);
    for (;;) {
      const raw = await ask({ key, model, provider }, content, {
        signal: recall?.signal() || AbortSignal.timeout(load('round-time-policy').roundTimePolicy.workMs), label: content.label, allowRecall: content.allowRecall, allowThinking: true,
        onUsage, fetcher, requestId: crypto.randomUUID(), observer: recall?.observer, onSettled: recall?.onSettled, beforeDispatch: recall?.beforeDispatch,
      });
      await recall?.verifyCurrent?.();
      const verdict = await content.judge(raw);
      if (verdict.valid) return verdict.value;
      if ('followUp' in verdict) { await recall.beforeContinuation(); content = verdict.followUp(); continue; }
      try { if (verdict.failure) await recall?.observer?.(verdict.failure); } catch { /* 留不成失敗紀錄時，仍回報判定的結果。 */ }
      throw verdict.error ?? Error(verdict.reason);
    }
  }

  /** 世界裁定：回傳候選原文，不做判定。`repair`（`{ raw, error }`）給了就接上原回覆與修正說明，與 module 重問時送出的內容相同。 */
  function requestAdjudication(input, service, schema, options, repair) {
    const content = load('adjudication').adjudicationTask(input, schema, () => undefined);
    const turns = repair ? [{ role: 'assistant', content: repair.raw.slice(0, content.repair.echoLimit) }, { role: 'user', content: content.repair.instruct(repair.error) }] : [];
    return ask(service, { ...content, messages: [...content.messages, ...turns] }, withLimit(content, options));
  }

  /** 開局備料：問一次，判定通過就套用到世界。 */
  async function suggestOpeningResources(world, request, service, options) {
    const content = load('opening-resources').openingResourcesTask(world, request);
    const verdict = await content.judge(await ask(service, content, withLimit(content, options)));
    if (verdict.valid) return verdict.value;
    throw Error('reason' in verdict ? verdict.reason : '這個入口不支援續答。');
  }
  async function prepareOpeningResources(world, request, service, options) {
    load('opening-resources').applyOpeningResources(world, await suggestOpeningResources(world, request, service, options));
  }

  return { askOnce, aiDecision, requestAdjudication, suggestOpeningResources, prepareOpeningResources };
};
