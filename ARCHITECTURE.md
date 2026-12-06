# 架構地圖

給接手的工程師與 agent 用的找檔地圖：先看「我要改 X，去哪找」，再看對應分組的檔案表。
本文描述 `main` 上**已實作**的程式結構；設計意圖與已確認但未實作的內容見 [docs/README.md](docs/README.md)。

讀之前先知道三件事：

- **不要用行號定位。** 原始碼單行可達數千字元（`lib/world.ts` 的 `World`／`Character` 型別各是一行），請用符號名搜尋。
- **檔名常常會誤導。** 動手前先看[檔名陷阱](#檔名陷阱)。
- **舊世界與新世界並存。** 多數模組都有相容分支，開關見[版本與相容分支](#版本與相容分支)。

## 總覽

React 介面由 vinext（Vite 上的 Next App Router 相容層）提供，執行在 Cloudflare Workers，資料存 D1。沒有 middleware，登入檢查寫在每個 route 與 page 內。`next.config.ts` 是空的，實際設定在 `vite.config.ts` 與 `wrangler.jsonc`。

| 路徑 | 內容 |
| --- | --- |
| `app/` | 頁面與 API route。`app/api/world/route.ts` 是所有世界變更的單一 HTTP 入口，只處理登入、來源與 body；受理、租約與提交在 `lib/host-runtime.ts` |
| `lib/` | 全部領域邏輯，約 110 個檔，平鋪不分子目錄 |
| `components/` | 自家 React 元件。`components/ui/` 是 vendored shadcn，只保留用到的 `button`、`select`、`alert-dialog` |
| `db/schema.ts`、`drizzle/` | 資料表宣告與 migration SQL |
| `tests/` | 整合測試與手寫 runner，見 [docs/testing.md](docs/testing.md) |
| `tooling/` | 部署守門腳本、瀏覽器驗證 runner、診斷與實驗腳本 |
| `docs/` | ADR、設計契約、驗證紀錄，見 [docs/README.md](docs/README.md) |
| `public/characters/`、`public/pixel/` | 角色素材（現行）與舊版像素圖 |
| `public/scene-assets/` | `manifest.json` 登記家具、地板與牆。`batch-1/` 收錄首批素材，`batch-2/` 收錄第二批住家家具。內建場景依物件 ID 指定素材代號與擺放位置。 |
| `.agents/skills/` | Matt Pocock 工程技能副本，見 `docs/agents/matt-pocock.md` |

Worker bindings：D1 `DB`、靜態資源 `ASSETS`。`wrangler.jsonc` 頂層是本機，另有 `env.test`、`env.production`。秘密的鍵名見 `config/local-auth.example` 與 `cloudflare-env.d.ts`。回想功能需要的 `RECALL_USAGE_DB`、`MEMORY_VECTOR_INDEX` 只綁在 `env.test`（共用用量 D1 `quiet-hours-npc-recall-usage`、索引 `quiet-hours-npc-test-memory`）；本機與正式站沒有綁定。有 binding 仍要另設 `RECALL_ENABLED=true` 與 `OWNER_EMBEDDING_KEY` secret 才會啟用。

## 責任分工

天上意志是世界主持的責任，像 TRPG 的 GM：維持世界、界定角色可知的資訊、接收提案、協調裁定並一致保存。它由程式與受約束的模型任務組成，不是世界內的角色。

- **NPC 決定想做什麼**，世界主持承接嘗試，NPC 再依自己得知的結果選擇下一步。
- **裁定模型不擲骰**、不指定最終結果級別、不替其他角色決定是否同意。擲骰與計算都由程式做。
- **模型拿不到完整的 `World`。** 程式先投影出角色所知，`model-adapter.ts` 只收到篩選後的訊息與 schema。
- **世界只能經受限效果改變。** `world-effects.ts` 檢查供應、身分、權限、位置與版本後才執行，不接受任意的世界 patch。
- **技術回復與遊戲內中斷是兩件事。** 回合技術失敗時回復本回合候選並保留已知費用，先前已提交的事實仍然存在。
- **操作證據與決策追溯只給觀察者看**，不進入 `World` 或 NPC 的上下文（[ADR 0004](docs/adr/0004-operation-evidence-stays-outside-story.md)）。感知與知情的邊界見 [ADR 0001](docs/adr/0001-perception-uses-known-clues.md)。

## 我要改 X，去哪找

| 想做的事 | 從這裡開始 |
| --- | --- |
| 觀察頁的城市簡圖與場所切換 | `lib/city-map-layout.ts` 從場所、步行路線及人物旅程投影節點、折線與人物標示，供 `components/city-map.tsx` 畫圖。`PlaceScene` 管理目前觀看場所與檢視方式。圖上人物可選取，同一世界的節點位置固定，路線不明的舊旅程有獨立標示。樣式見 `app/city-map.css`。 |
| 開局時調整簡圖位置 | `components/opening-city-map.tsx` 在精靈的「場所與道路」支援拖曳與方向鍵。選填的 `OpeningDraft.body.mapPositions` 只保存拖過的場所，與 `body.city` 分開。`lib/city-map-positions.ts` 負責其餘節點的自動配置。確認開局後，`/observe` 透過 `lib/world-saves.ts` 的 `observationSave(owner,id)` 從該存檔的原始開局取得座標，交給觀察元件。`World` 與模型任務只使用原本的城市資料。 |
| 回合怎麼推進、哪個角色要重新決策 | `lib/activities.ts` 的 `advanceActivities` |
| 單一角色活動的開始、延續、取消、睡醒 | `lib/activity-lifecycle.ts`；暫停與復工在 `lib/paused-activities.ts` |
| 送給 NPC 模型的輸入 | `lib/npc-input.ts` 的 `normalDecisionInput`，底層視角是 `lib/world.ts` 的 `perception()` |
| NPC system prompt | `lib/models.ts` 串接；共用原則在 `lib/playbook.ts`，各子系統的 `*Prompt` 在各自檔案 |
| NPC 輸出的 JSON schema 與契約版本 | `lib/npc-decision-schema.ts`（`npc-decision.v3`） |
| NPC 輸出的驗證 | `lib/models.ts` 內部的 `parseDecision`，再委派各子系統的 parser |
| 測試站的 NPC 自主決策提示 | `vite.config.ts` 將 v0.2.4 Markdown 放進測試站建置；`lib/npc-decision-preparation.ts` 依人物實際輸入呼叫 `lib/npc-prompt-rewrite.ts` 組裝，每次派送與回想續答都以完整 request 計算大小。測試站 `/api/environment` 顯示 `npcDecisionPrompt`。 |
| 實際打模型 API | `lib/model-adapter.ts` 的 `requestModel`，全專案唯一的 LLM HTTP 出口，只被模型傳輸的正式 adapter（`lib/model-transport.ts`）呼叫；回覆一律串流，接收與兩段等待在 `lib/model-stream.ts`，兩種格式的解析在 `lib/model-stream-parse.ts` |
| 骰子與檢定（D20 與 d100） | `lib/action-checks.ts` 的 `resolveActionCheck`；`lib/d20.ts` 只有 D20 與共用的 `Resolution` 型別 |
| 天上意志的裁定 | `lib/adjudication.ts`（呼叫）、`lib/adjudication-contract.ts`（schema 與 parser）、`lib/adjudication-limits.ts`（上限） |
| 物件效果的檢查與提交 | `lib/world-effects.ts` 的 `commitFreeAction`、`commitActivityPhase`；狀態讀寫在 `lib/world-state.ts` |
| 說話、移動、開關門等確定性行動 | `lib/world.ts` 的 `resolve()` |
| 看得見誰、聽得到什麼 | `lib/perception.ts`；關注條件在 `lib/attention.ts` |
| 記憶的容量、選留、整理 | `lib/memory.ts` |
| 信念與關係標籤 | `lib/cognition.ts` |
| 追求（資料欄位叫 `Character.intents`） | `lib/pursuits.ts`、`lib/pursuit-selection.ts` |
| 身體需求 | `lib/needs.ts`（入口與舊版）、`lib/body-needs-policy.ts`（個人化 v2） |
| 精神電量 | `lib/mental-energy.ts`（入口）、`lib/formal-mental-policy.ts`（正式政策） |
| 手機、行事曆、提醒 | `lib/phones.ts`、`lib/phone-calendar.ts`、`lib/phone-notifications.ts` |
| 日常規則（泡茶等） | `lib/routine-rules.ts`（入口），見[日常](#日常規則) |
| 建立新世界 | `lib/city-creation.ts` 的 `prepareCity`、`lib/opening-drafts.ts` 的 `confirmOpening` |
| 人物卡與數值形成 | `lib/character-formation.ts`、`lib/character-cards.ts` |
| 內建範例（範例人物卡、範例場景） | `lib/example-content.ts`；經 `listCharacterCards` 與 `sharedSceneTemplates` 出現在人物庫、場景庫與開局 |
| 內建場景範本（#443 新增的場所類型） | `lib/built-in-scenes.ts` 的 `builtInSceneTemplates`，包括公寓套房、家庭住宅、便利商店、餐館、辦公室與公園（#444–#447）；經 `sharedSceneTemplates` 出現在場景庫與開局。共用測試見 `tests/built-in-scene-openings.test.mjs`（用內建範本開局再讀回的對照表）與 `tests/built-in-scene-rules.test.mjs`（所有十個內建範本的保存驗證與物件原則） |
| 存檔的另存與刪除 | `lib/save-management.ts`；存檔身分與綁定在 `lib/world-saves.ts` |
| 預算、用量、費用 | `lib/player-account-budget.ts`（帳號帳本）、`lib/usage-recovery.ts`、`lib/costs.ts` |
| 模型 Key 與模型設定 | `lib/model-keys.ts`、`lib/model-settings-store.ts` |
| 登入 | `lib/auth.ts` |
| 回合時間預算（610／640／655 秒，`round-v2`；模型首段 30 秒、閒置 15 秒） | `lib/round-time-policy.ts` |
| 操作的受理、收據、重送、租約、提交與失敗回復 | `lib/host-runtime.ts` 的 `runOperation`（主持執行層） |
| 新增或修改一項操作（驗證與執行） | `lib/host-operations.ts` 的 `hostOperations`，每項操作一個 handler |
| 派送模型前後的預算、證據與追溯接線 | `lib/host-runtime.ts` 的 `runOperation` 組好派送接線（`lib/model-task.ts` 的 `DispatchWiring`），只交給模型任務 module。handler 拿不到接線，只能經 `OperationContext.modelTasks()` 取得 `runModelTask`（#420） |
| 誰可以呼叫模型傳輸 | 應用程式與領域程式中只有 `lib/model-task.ts`。`tests/model-transport-boundary.test.mjs` 掃 `lib/`、`app/`、`components/` 的原始碼守住這條規則（#420，見 #338）；回想服務的 embedding／向量索引與模型設定頁讀供應商模型清單不是模型任務，不在規則內 |
| 新增一項模型任務，或把既有派送點改走模型任務 module | `lib/model-task.ts` 的 `modelTasks`；呼叫端只給任務名稱、訊息、回覆契約、輸出 token 上限與對回覆的判定。製作工作的內容寫成 `xxxTask(...)`（例：`openingResourcesTask`、`characterGenerationTask`），回覆的檢查寫進 `lib/model-task-replies.ts` 的 `judgeReply`：以 `DecisionFieldError` 或 zod 的錯誤回報「哪個欄位、收到什麼、預期什麼」。使用者輸入與世界前提的檢查不放在 `xxxTask` 裡，放在 handler 受理前（`lib/setup-work-checks.ts`）。有對象人物的任務另給 `actor`、`label` 與派送預留的 key；要有格式修正就給 `repair`（回送上限與修正說明）；製作工作用 `lib/model-task-replies.ts` 的 `repairable(...)` 包住任務內容，回送上限由輸出 token 上限 × 4 算出，不另外寫數字；不可修正的失敗由判定標成 `final`，module 就不重問；不是用世界的裁定模型、帳本分類不是裁定類的任務另給 `service` 與 `kind`；判定失敗要留在決策實錄的，在判定結果附 `failure`；回覆要求續答時，判定回報 `followUp`（接續的內容），module 會照同樣的順序再派送一次。內容要等讀到 Key 才組得出來的任務用 `build`。目前全部製作工作（#413、#414）、世界裁定（#415，內容在 `lib/adjudication.ts` 的 `adjudicationTask`）、接管後感受（#416，內容在 `lib/controlled-feelings.ts` 的 `controlledFeelingsTask`）與 NPC 自主決策（#417，內容在 `lib/models.ts` 的 `npcDecisionTask`）都經它派送 |
| 測試裡安排「這項模型任務回覆什麼」 | `lib/scripted-model.ts` 的 `scriptedModel`，經 world route `POST` 的第二個參數 `{ modelTransport }` 帶入；範例見 `tests/model-task-opening-resources-api.test.cjs`、`tests/model-task-setup-work-api.test.cjs`（後者示範經草稿 route 建立待恢復紀錄，再經 world route 帶腳本模型）、`tests/model-task-setup-work-checks-api.test.cjs`（製作工作的派送前檢查與失敗訊息）、`tests/model-task-setup-work-repair-api.test.cjs`（製作工作的格式修正）、`tests/model-task-adjudication-api.test.cjs`（推進回合的世界裁定）、`tests/model-task-npc-decision-api.test.cjs`（NPC 自主決策的格式修正與回想續答；回想服務的 embedding 仍替換 `fetch`）。帶了腳本模型時，那次請求的所有模型任務都由腳本回覆，腳本以 `dispatch.task`（`npc`、`adjudication`、`feelings` 或製作工作名稱）分辨 |
| 決策追溯與操作證據 | `lib/decision-traces.ts`、`lib/decision-trace-capture.ts`、`lib/decision-trace-omission.ts`、`lib/operation-evidence.ts` |
| 觀察頁介面 | `components/world-app.tsx`；人物狀態卡在 `components/character-status-board.tsx`，回合紀錄在 `components/round-log.tsx` 與 `lib/observation-log.ts` |
| 俯視圖鏡頭 | `components/place-map-viewport.tsx` 處理單指或滑鼠拖曳、雙指縮放和全景按鈕。`lib/map-camera.ts` 依場所與容器尺寸計算可視範圍，鏡頭只存在目前場所的畫面元件中。 |
| 場所畫面 | `components/pixel-world.tsx` 的 `PixelWorld` 只剩舊版固定底圖；有城市設定的世界交給 `components/place-scene.tsx`（選場所、俯視圖與清單切換、門狀態、移動途中），俯視圖在 `components/place-map.tsx`，位置全部來自 `lib/place-layout.ts`；俯視圖上的物件（說明框顯示名稱與物件狀態）在 `components/place-item.tsx`，物件用什麼圖只在其中的 `ItemArt` 決定：素材清單有登記就依物件狀態挑圖，沒有就是程式畫的通用替代圖（#439、#451）。房間的地板與牆有登記素材時由 `place-map.tsx` 以 CSS 變數帶入圖與尺寸；`lib/scene-assets.ts` 讀取素材清單及來源範本的呈現欄位。人物圖元件是 `components/pixel-sprite.tsx`。樣式在 `app/place-view.css`（由 `app/globals.css` 引入） |
| 開局人物卡 | `components/opening-character-cards.tsx` 提供選人、頭像與能力／身體需求比較。 |
| 開局起點的來源與採納 | `lib/opening-starts.ts` 按人物及場所實例保留玩家選定的場所、房間；`lib/opening-authoring.ts` 標記自動預填。 |
| 核對開局與返回編輯 | `components/opening-review.tsx` 依本局人物、房間與道路顯示核對結果，記下原項的展開、焦點和捲動位置。 |
| 開局精靈介面 | `components/opening-wizard.tsx`；按場所、房間編輯本局物件與門，以及改掉該場所的進入限制預設，在 `components/opening-room-editor.tsx` |
| 樣式 | `app/globals.css`，以手寫語意 class 為主（`.panel`、`.opening-*`、`.analysis-*`） |
| 新增資料表或欄位 | `db/schema.ts`、`drizzle/`，並依 [docs/testing.md](docs/testing.md) 手動登記到測試 |

## 一個回合的請求流程

`POST /api/world`（`operation: "advance"`）由 `app/api/world/route.ts` 的 `mutateWorld` 完成第 1、2 步的 HTTP 部分，其餘在 `lib/host-runtime.ts` 的 `runOperation` 內依序進行；各操作自己的檢查與執行由 `lib/host-operations.ts` 的 handler 提供：

1. **驗證**：`lib/auth.ts` 的 `getGitHubUser`，再檢查 Origin。
2. **綁定存檔**：`lib/world-saves.ts` 的 `bindWorldSave` 取得 `storageOwner`；body 的 `operationScope` 必須與它相符。
3. **冪等**：`operationId`（格式為 13 位毫秒時間加 UUID）已有收據就回放原結果；仍在處理回 409；租約過期則標為結果不明並回補用量。journal 的格式由 `lib/host-runtime.ts` 解讀。
4. **解析模型設定**：`lib/model-settings-store.ts` 的 `readEffectiveModels`（存檔 → 帳號 → 舊世界設定）與 `lib/model-keys.ts`。
5. **取得租約**：對 `worlds` 做一次帶 `version`、`operations`、`state` 條件的 UPDATE，寫入 `locked_until`。
6. **建立證據與追溯**：`createOperationEvidence`、`createDecisionTrace`。
7. **推進**：`lib/activities.ts` 的 `advanceActivities`。它本身不做 I/O，模型呼叫由推進的 handler 以 callback 注入：NPC 自主決策、世界裁定與接管後感受都經 `lib/model-task.ts` 派送（派送前的確認、派送預留與計次都在 module，`advanceActivities` 只呼叫 callback，不自己計次）。製作工作全部由 `lib/model-task.ts` 派送，往下經模型傳輸 interface（`lib/model-transport.ts`）。handler 從 `OperationContext.modelTasks()` 取得 `runModelTask`；應用程式與領域程式中沒有其他地方呼叫模型傳輸。
8. **每次派送前檢查預算**：`lib/player-account-budget.ts` 的 `playerBilling`，並重新確認租約。
9. **失敗**：整個回合回復（`restoreWorld`），已發生的用量保留；回 429（預算）或 502。
10. **提交**：對 `worlds` 做一次條件 UPDATE，`version + 1`、釋放租約、寫入收據。衝突時只保留已付用量。
11. **提交後**：完成 decision trace，把狀態補進 journal。

`GET /api/world` 只讀取，不會派送模型；操作狀態（已結算、處理中、結果不明、已過期）由 `lib/host-runtime.ts` 的 `journalView` 判讀。

`advanceActivities` 內一位角色的決策：

1. 先推進世界時間、自然變化、身體需求、精神電量區間與旅程。
2. 逐角色判斷：旅途中跳過；有玩家指定行動就用它；被接管就不問模型；`canContinue` 成立就由程式續做。其餘才需要決策。
3. 規則模式走 `lib/world.ts` 的 `demoDecision`；AI 模式由 advance handler 把 `lib/models.ts` 的 `npcDecisionTask`（訊息、回覆契約與判定）交給模型任務 module 派送；回想續答與格式修正的重問都由 module 的迴圈負責。
4. `lib/npc-decision-preparation.ts` 的 `prepareNpcDecision` 組輸入並壓到上限（每次派送前都重新收斂），module 經模型傳輸送出，`npcDecisionTask` 的判定以 `parseDecision` 驗證。模型要求回想時，判定先取得回想結果再回報「要求續答」，module 多派送一次。
5. 行動是 `propose` 或泡茶時需要裁定：先以 `lib/routine-rules.ts` 的 `selectRoutineForDecision` 找既有規則，沒有才以 `adjudicationTask` 經模型任務 module 問世界裁定，回來的候選再由 handler 綁定當前世界（綁定失敗不重問）。
6. 回到 `advanceActivities` 寫回記憶、認知、追求，再由 `startActivity` 開始活動：有效果走 `commitFreeAction`，沒有走 `resolve()`。

## lib 模組分組

`lib/` 沒有子目錄，以下是邏輯分組。標「純」表示不碰網路或資料庫（但多數會直接修改傳入的 `World`，也會用 `Math.random`、`crypto.randomUUID`）。

### 世界與決策核心

| 檔案 | 職責 |
| --- | --- |
| `world.ts` | 核心型別（`World`、`Character`、`WorldEvent`、`Action`、`ActivityPlan`、`Intent`）、seed 與 `normalizeWorld`、事件記錄 `record`、NPC 視角投影 `perception()`、確定性行動 `resolve()`、規則模式 `demoDecision`。約 60 個 lib 檔依賴它 |
| `world-state.ts` | 物件、身體、環境狀態的權威讀寫與提交 |
| `world-configuration.ts` | 執行期世界拓樸型別（`WorldConfiguration`、場所、房間、門）與存取函式；`legacyConfiguration` 是舊存檔的 fallback |
| `activities.ts` | 整回合的 orchestrator（`advanceActivities`）與用量、預算判斷 |
| `activity-lifecycle.ts` | 單一角色計畫的開始、推進、取消、旅程、睡醒 |
| `paused-activities.ts` | 暫停、復工、放棄 |
| `models.ts` | NPC 決策的內容：組 system prompt、`parseDecision`，以及交給模型任務 module 的任務內容 `npcDecisionTask`（判定回報有效、不合契約附原因、或回想後要求續答）。不經 module 的 `aiDecision` 已搬到 `tooling/verification/direct-model-entries.cjs`（#420） |
| `decision-field-error.ts` | 欄位驗證診斷：欄位路徑、收到值與預期格式。NPC 決策送到操作結果與私有實錄；製作工作的回覆檢查也沿用（#418） |
| `model-task.ts` | 模型任務 module（#411）：`modelTasks(wiring)` 回傳 `runModelTask`；handler 經 `OperationContext.modelTasks()` 取得，派送接線 `DispatchWiring` 的型別也宣告在這裡。每次派送前確認預算與租約、取得派送預留，送出時世界內用量加一並開始計費，用量結算到帳號帳本與世界內用量，回覆交給呼叫端的判定；不合契約時拋出原因（判定附了錯誤物件就原樣拋出，否則拋 `ReplyRefused`，帶最後一份回覆原文）。格式修正的迴圈只在這裡：任務給了 `repair` 且建置開啟格式修正時，第一份回覆不合契約會接上原回覆（最多 `echoLimit` 字元）與修正說明重問一次，那次派送同樣確認預算與租約、計次、計費、留實錄；判定把失敗標成 `final`（不可修正）時不重問。決策實錄的寫入受工作期限約束；預設保存送出內容與回覆，任務標 `receiptOnly` 時只留收據（人物卡判讀）。目前承接世界裁定（有對象人物，另留操作證據；有格式修正）、接管後感受（#416：有對象人物；用推進回合選的模型、帳本分類為感受類；沒有格式修正；判定失敗時先確認租約、把失敗留在決策實錄再拋出）與全部製作工作：開局備料、AI 開局整理（含逐房配物）、補路建議、人物卡判讀、人物欄位補寫、場所初始化、開局關係整理。製作工作與世界裁定的帳本分類為裁定類。製作工作的格式修正（#419）：開局備料、AI 開局整理、補路建議、人物卡判讀、人物欄位補寫、開局關係整理都給了 `repair`，回送上限是各自的輸出 token 上限 × 4 字元；只有回覆格式與契約規則的失敗（第 2 類）會重問，回覆超過大小上限、套用到世界時的失敗、供應商錯誤、逾時都不重問；修正前預算已用完就不送第二次；到最後仍不合契約時拋出最後一份回覆的錯誤。人物卡判讀重問時模型看得到自己的原回覆，但兩次派送的實錄都只留收據。場所初始化的判定一律有效，沒有格式修正。NPC 自主決策（#417）：有對象人物；用推進回合選的模型、帳本分類為 NPC；判定有第三種結果「要求續答」（回想），接續的那一次回到迴圈開頭照同樣的順序派送；格式修正的重問內容由任務自己重組（`repair.next`），回送上限 16000 字元；格式修正與回想續答各最多一次，可以都發生（最多三次派送） |
| `model-task-replies.ts` | 製作工作共用的判定（#418）：`judgeReply` 依序做大小上限、JSON 解析、驗證，不合契約時回報的原因是欄位診斷（沿用 `decision-field-error.ts`，以這次派送的 Key 遮罩），並附上 `SetupReplyError`（步驟：解析／驗證／套用；`fixable` 標出可以把原因回送給模型的第 2 類）。不可修正的失敗在判定結果標成 `final`；補寫後初始記憶超量（`CharacterTemplateValidationError`）不標，可以重問。`repairable` 替製作工作的任務內容加上格式修正（#419）：回送上限 = 輸出 token 上限 × 4 字元，修正說明是製作工作共用的一份。`zodFieldError` 把 schema 檢查的第一個問題轉成欄位診斷。不經 module 的舊入口已移除（#420）；量測腳本改用 `tooling/verification/direct-model-entries.cjs` 的 `askOnce` |
| `setup-work-checks.ts` | 製作工作的檢查分三類（#418）。第 1 類（使用者輸入與世界前提）：`resourcesBlock`、`arrangementBlock` 在 handler 受理前回應，不派送、不佔用操作身分。第 2 類（回覆格式與契約規則）與套用失敗：`setupFailure` 把 `SetupReplyError` 組成「〈工作〉的回覆〈步驟〉失敗：〈原因〉〈保留說明〉」。第 3 類（其餘）：各工作固定的一句。場所初始化的檢查仍在 `city-initialization.ts` 內，沒有分類 |
| `model-transport.ts` | 模型傳輸 interface `ModelTransport`：收服務設定、訊息與回覆契約，回傳回覆文字與用量；請求實際送出時通知一次（`onSent`），得知用量時通知一次（`onUsage`）。正式的 adapter 是 `streamingTransport`（包 `requestModel`）。只被 `model-task.ts` 使用 |
| `scripted-model.ts` | 模型傳輸 interface 的測試用 adapter（腳本模型）：腳本看到任務名稱、訊息、契約等（不含 Key），回傳回覆與用量；不經 `fetch`。正式程式沒有任何地方 import 它 |
| `model-adapter.ts` | 唯一的 LLM HTTP transport（OpenAI、OpenRouter、DeepSeek、Gemini、Anthropic）、請求本文與 observer 事件；收完串流後沿用原本的解析與驗證 |
| `model-stream.ts` | 串流接收：首段回應與閒置兩段等待（以 `AbortSignal.timeout` 計時）、`ModelResponseTimeout` 與串流中斷的錯誤訊息、晚到回覆的證據 |
| `model-stream-parse.ts` | 純解析：SSE 分段、OpenAI 相容 chunk 與 Anthropic 事件組回非串流的回覆本文、串流內的供應商錯誤 |
| `model-providers.ts`、`provider-api.ts` | 模型服務名稱、執行模式對應與供應商端點。模型設定透過同源 POST 傳入帳號範圍，以新輸入或已保存的 Key 即時讀取各服務清單。只回傳模型 ID 與名稱。 |
| `direct-models.ts` | 保留既有 OpenAI 模型的嚴格輸出與推理參數 |
| `npc-input.ts` | 組 NPC user message，88 KiB 上限 |
| `npc-decision-preparation.ts` | 把輸入、schema、messages 收斂成一次請求 |
| `npc-decision-schema.ts` | NPC 輸出 schema 與契約版本 |
| `playbook.ts` | NPC 共用原則的 prompt 文字 |
| `action-checks.ts` | 檢定系統選擇與 d100 實作 |
| `d20.ts` | D20 擲骰、判定，以及共用的 `Resolution` 型別 |
| `adjudication.ts` | 天上意志的模型任務：組輸入、交給模型任務 module 的任務內容 `adjudicationTask`（訊息、輸出上限、純格式判定、格式修正的回送上限 48000 字元與修正說明）、失敗收據。不經 module 的 `requestAdjudication` 已搬到 `tooling/verification/direct-model-entries.cjs`（#420） |
| `adjudication-contract.ts` | 裁定候選的 schema、規則文字、純驗證 parser |
| `adjudication-limits.ts` | 裁定與世界物件的上限常數 |
| `world-effects.ts` | 效果執行引擎：在副本上驗證、擲骰、提交、產生行動回饋 |
| `world-formation.ts`、`world-formation-contract.ts` | 執行期物件的切分、轉換、分離效果（與建立世界無關） |
| `natural-changes.ts` | 延遲後自動發生的狀態變化 |
| `round-time-policy.ts` | 回合時間預算常數（含模型首段與閒置時限）與 AbortSignal 工具 |
| `host-runtime.ts` | 主持執行層（#338）：`runOperation` 受理一次操作（重送回放、租約、候選世界、條件提交、失敗回復、已付用量保留、操作證據與決策追溯收尾）；派送模型的共同接線（帳號帳本的預留與結算、決策實錄與操作證據的 observer、工作期限）在這裡組好，只交給模型任務 module，handler 經 `OperationContext.modelTasks()` 派送；另有操作 journal 的型別與裁切、`journalView`，以及不經 HTTP 的入口 `acceptOperation`。不知道任何一項操作的內容 |
| `host-operations.ts` | 各項操作的 handler 表 `hostOperations`：受理前各時點的檢查與取得租約後的 `run`（推進、介入、直接控制、設定類、需要派送模型的準備工作）。`runHostOperation`、`acceptHostOperation` 是帶上這張表的入口 |
| `acceptance-scene.ts` | 最小驗收場景的進出（原世界 gzip 備份）與給 client 的投影 `worldForClient` |
| `entry-rules.ts` | 進出規則的型別與常數；另有開局草稿場所 `entryRule` 填了不認得的值時的錯誤訊息與檢查（`unknownPlaceEntryRule`） |
| `decision-traces.ts` | 私有決策實錄的 D1 存取；單筆超限仍放不下時的骨架（`omitDecisionTraceContent`、`skeletonStep`） |
| `decision-trace-omission.ts` | 私有決策實錄超過單筆上限時依序省略的三層、骨架代碼與給分析頁的中文說明（#382）；不引用伺服器端模組，分析頁也用它 |
| `decision-trace-capture.ts` | 記憶體內的 trace builder。沒有對象人物的派送預設只留收據（不存送出內容與回覆）；經模型任務 module 派送的才保存內容，人物卡判讀例外（只留收據）。每個保存點量測大小，超過單筆上限就依 `decision-trace-omission.ts` 逐層省略，仍超限才轉骨架（#382） |
| `operation-evidence.ts` | 給觀察者的操作證據，64 KiB allowlist |
| `diagnostic-redaction.ts` | 診斷文字中的秘密遮罩 |
| `observation-log.ts` | 觀察頁回合紀錄的純投影：把事件、檢定與感知擲骰、精神電量與需求歷史整理成依時間分組的紀錄；只讀，不進 NPC 輸入 |
| `observed-activity.ts` | 共用活動名稱與狀態呈現。活動計畫及既有事件保存有界的名稱與活動實例；沒有感官事件的停止另存於同一世界 JSON，最多 300 筆。回合紀錄只隱藏明確標記的續做；原事件文字、感知、記憶與決策投影不變 |

### 感知

| 檔案 | 職責 |
| --- | --- |
| `perception.ts` | 視聽可達性、事件轉感官候選、擲骰、主動查探、物件與供應發現、寫入 observation |
| `attention.ts` | 關注條件：解析模型輸出、比對 observation、決定是否打斷 |
| `false-perception.ts` | 感知大失敗時的錯誤感受抽選，只被 `perception.ts` 呼叫 |

### 記憶、認知、回想

| 檔案 | 職責 |
| --- | --- |
| `memory.ts` | 短期與長期記憶、整理操作、輸入預算裁切、整體狀態驗證 |
| `memory-limits.ts` | 單一常數（短期文字上限） |
| `cognition.ts` | 信念、關係標籤與更正歷史 |
| `recall.ts` | 回想流程：向量索引同步、搜尋、回 D1 重驗 |
| `recall-services.ts` | 回想的外部傳輸層（Embedding、Vectorize）與用量帳本 |
| `opening-knowledge.ts` | 開局時各角色已知的房間與物件快照 |

### 生活

| 檔案 | 職責 |
| --- | --- |
| `needs.ts` | 四項身體需求的入口與舊版引擎、睡眠判定 |
| `body-needs-policy.ts` | 個人化需求 v2；`needs.personal.status === 'active'` 時由 `needs.ts` 委派過來 |
| `habits.ts` | 時段習慣（程式統計）與事件習慣（模型提候選） |
| `preferences.ts` | 主觀喜好 |

### 追求與安排

| 檔案 | 職責 |
| --- | --- |
| `pursuits.ts` | 分層追求圖的增量更新 |
| `pursuit-selection.ts` | 同次決策內候選的發散與收斂驗證 |
| `arrangements.ts` | 柔性安排（時間、事件、情境條件） |
| `arrangement-cues.ts` | 安排與提醒共用的條件觸發狀態機 |

### 精神電量

| 檔案 | 職責 |
| --- | --- |
| `mental-energy.ts` | `MentalEnergy` 型別與結算入口；依 `policy.kind` 分流到 test 或 formal |
| `formal-mental-policy.ts` | 正式政策 `mental-energy-271-v1` 的建立、驗證、每五分鐘結算 |
| `formal-mental-enablement.ts` | 啟用與導入時的輸入驗證 |
| `mental-experiences.ts` | 經歷帶來的自然感受與收據 |
| `mental-process.ts` | 活動過程中的感受 |
| `emotion-regulation.ts` | 付費的主動情緒調節 |
| `controlled-feelings.ts` | 玩家接管後的獨立模型呼叫：`prepareControlledFeelings` 組輸入與回覆契約，`controlledFeelingsTask` 是交給模型任務 module 的任務內容（判定與錯誤訊息），`acknowledgeControlledFeelings` 記下已處理的來源 |
| `mental-history.ts` | 歷史紀錄的 append 與裁切 |

### 手機

| 檔案 | 職責 |
| --- | --- |
| `phones.ts` | 手機狀態、可及性、phone action 的解析與執行、訊息送達 |
| `phone-calendar.ts` | 行事曆與提醒推進 |
| `phone-map.ts` | 城市公開地圖的分頁讀取 |
| `phone-notifications.ts` | 提示音事件、曝光與去重 |

### 日常規則

`RoutineRule.version` 決定走哪一代：`bindRoutine` 先試 v3，找不到才走 v1／v2。

| 檔案 | 職責 |
| --- | --- |
| `routine-rules.ts` | 總入口：內建範本、`RoutineRule` 型別、規則選取、v1／v2 綁定、NPC 可知方法 |
| `routine-program-contract.ts` | v2 程序的 schema、驗證、prompt 規則 |
| `routine-programs.ts` | v2 綁定：把程序編成具體效果候選 |
| `routine-world-contract.ts` | v3 程序的 schema、驗證、prompt 規則 |
| `routine-world-programs.ts` | v3 綁定：依方法文字找規則、綁角色、編譯階段 |
| `routine-world-bindings.ts` | v3 提交時重驗前提、重綁、來源與背景供應權限 |
| `routine-materials.ts` | 材料與器具的資格判定 |
| `routine-obstacles.ts` | v1／v2 的受阻原因文字 |

日常的模型契約屬於裁定模型，不是 NPC 決策模型。

### 人物與開局

| 檔案 | 職責 |
| --- | --- |
| `character-templates.ts` | 人物文字欄位的 schema（十個欄位、長度上限） |
| `character-drafts.ts` | 建角草稿型別與文字來源追蹤（使用者或 AI） |
| `character-generation.ts` | 用模型補空白欄位 |
| `character-formation.ts` | 草稿轉數值：判讀加成、擲骰 |
| `character-cards.ts` | 完成人物卡型別（v2 五屬性）與配點驗證；`shared: true` 表示內建範例卡 |
| `example-content.ts` | 內建範例（ADR 0018、#317）：Cass、Vera、Kris、店主四張完成人物卡（#316 定案數值，不擲骰），以及 Kris 的住處、Vera 的房間、街角咖啡館三個第 2 版場景範本（分別有 5、6、9 件陳設；住處限住戶、咖啡館公開且儲藏室限員工）；範例卡 ID 對回角色素材鍵的 `exampleCardAssetKeys`。純資料，不依賴 `seedWorld`，不寫入 D1 |
| `character-card-world.ts` | 把人物卡套到世界的 `Character` |
| `character-attributes.ts` | 舊制四屬性（v1，1 到 5 級） |
| `character-assets.ts` | `public/characters/manifest.json` 提供人物外觀名稱與站姿，主視覺、頭像與定妝主圖依款式登記。`/characters/preview.html` 依清單展示各款現有圖片。`assetsForCharacter(id, sourceId, appearanceKey)` 優先採用選定的外觀，再依世界角色 ID、人物卡 ID 或範例卡對照查圖。僅有站姿的款式在人物檔案與分析保留姓名首字。 |
| 自訂人物卡的選圖 | 數值形成後可將選填的 `appearanceKey` 與配點一併保存，完成卡會固定兩者。開局選卡頁直接讀卡，觀察頁以 `observationSave(owner,id)` 讀該局原始開局中的選圖，透過 `components/character-appearance.tsx` 依 `profileSource.id` 對應角色。世界建構只複製角色設定和數值，開局 AI 的輸入會移除選圖欄位。 |
| `scene-templates.ts` | 場景範本 schema 與內建範本（`sharedSceneTemplates` 共十個：住宅第 2 版、`built-in-scenes.ts` 的六個場所類型、`example-content.ts` 的三個範例場景） |
| `built-in-scenes.ts` | #443 新增的內建場景範本，純資料：房間、連接、陳設與進入限制預設。公寓套房（`apartment-studio`，兩間房、九件陳設）、家庭住宅（`family-home`，五間房、十八件陳設）皆限本場所住戶。便利商店（`convenience-store`）與餐館（`restaurant`）對外開放，倉庫與廚房限該場所員工。辦公室（`office`）整棟限員工，公園（`park`）的草地與長椅區公開，以開啟的步道相連。物件代號是穩定的，素材依代號對應（#451） |
| `city-draft.ts` | 開局配置的純型別（`CityDraft`、`CityPreview`）與上限 |
| `city-creation.ts` | `prepareCity`：把開局配置與來源轉成預覽與世界 |
| `city-finalization.ts` | 疊在場景範本上的額外房間、物件、連接與步行時間 |
| `daily-place-context.ts` | 自訂場所住戶／主人／工作者的日常資格，以及入口到房間的許可與通路 |
| `opening-resources.ts` | 第 0 回合天上意志備料契約、完整綁定驗證、有限供應與陳設使用權；經 world operation 計費及保存。`openingResourcesTask` 是交給模型任務 module 的任務內容；不經 module 的 `suggestOpeningResources`、`prepareOpeningResources` 已搬到 `tooling/verification/direct-model-entries.cjs`（#420） |
| `opening-resource-knowledge.ts` | 僅投射本人開局知道的物資位置與許可，不揭露遠端即時庫存 |
| `city-access.ts` | 進入許可的建立與執行期查詢（`entryPermission`）。建築的進入限制先看開局草稿該場所的 `entryRule`（#444，開局時改掉範本預設），沒填才用範本的預設；範本另設的個別房間限制不受影響 |
| `city-initialization.ts` | 用模型產生 finalization |
| `opening-drafts.ts` | 開局草稿的版本化儲存與 `confirmOpening` |
| `opening-arrangement-model.ts` | 依玩家勾選的工作整理 AI 開局建議 |
| `opening-road-repair.ts` | 只向模型傳入當前路網與缺口，接回可編輯的補路建議 |
| `opening-room-items.ts`、`components/opening-room-item-suggestions.tsx` | 依場所實例及房間核對既有物品、勾選本輪新增物品並單獨採納 |
| `opening-proposal-adoption.ts` | 採納前核對原草稿、最新手動變更、物品選擇及各組採納收據 |
| `opening-road-network.ts`、`components/opening-roads.tsx` | 開局步行路段、隔離與分段連通檢查，以及手動／預覽的道路編輯 |
| `opening-relationship-generation.ts` | 用模型從開局描述抽出住處、工作、關係 |
| `opening-authoring.ts` | 瀏覽器端 helper：自動預填、把成品帶回開局草稿 |
| `pixel-scene.ts` | 舊版固定地圖的座標與走位 |
| `scene-presentation.ts` | 範本的選填擺設格式與驗證。`components/scene-room-editor.tsx` 使用 `arrangeRooms` 顯示自動或指定起點的格局，提供小／中／大與自訂尺寸。`components/scene-furniture-editor.tsx` 以場所配置相同的佔格規則提供拖曳和格子輸入；範本儲存於既有 JSON。開局整理派送時排除擺設。 |
| `scene-assets.ts` | 場景素材（#451）。圖庫登記在 `public/scene-assets/manifest.json`：每張圖的檔案、尺寸與放大倍數、佔格（寬×深）、是否擋路、圖中物件底邊 `baselineY`、物件狀態對應的圖 `states`；新增素材只改清單。`byKind` 將執行中形成的物件種類對應到已登記的圖片代號，分割物沿用來源圖片與佔格。缺少對應時顯示通用圖。`objectArt`／`floorArt`／`wallArt` 依代號查清單（畫面尺寸是檔案尺寸除以放大倍數，一個遊戲像素等於一個 CSS 像素）。`placePresentation(world, placeId)` 由 `configuration.sceneSources` 找出場所來自哪個範本，回傳房間的地板與牆、物件的圖與範本指定的格子。房間材質、家具圖、格子與翻轉存於範本選填的 `presentation`；觀察頁依原帳號讀取最新私人範本，共用範本直接查場景庫。只給畫面用，不寫回世界、不進 NPC 輸入 |
| `place-layout.ts` | 場所配置的純投影（#434、#438、#439）：`placeLayout(world, placeId)` 只讀世界，算出俯視格子上的房間矩形、人物格子（含各自持有的物件 `holding`）與物件格子 `objects`（#439：未被持有且仍存在的物件不與人物或其他物件同格，放不下時房間往下加大；#451：佔格 `w`×`h` 與是否擋路 `blocking` 來自素材清單，沒有素材的物件是單格、不擋路；範本指定格子且仍在原房間的物件先放，其餘自動放進空格；人物不站在任何家具佔用的格子上），房間帶出地板與牆的素材代號，同一個世界狀態結果固定；`cellBox` 是格子座標換成畫面位置的唯一換算處，`tileSize` 與房間預設格數是暫定值。只給畫面用，不寫回世界、不進 NPC 輸入 |
| `place-connections.ts` | `placeLayout` 在家具排好、得知各房尺寸後，依同場所的連線排列房間並投影 `connections`（#440）。開關狀態讀 `scene.doors`，堵住的房間對讀 `configuration.blockedRoomConnections`。共用邊的門定位在牆上。範本的 `presentation.rooms[id].outdoor` 讓該分區隱藏矮牆，兩個相鄰戶外分區的連線則顯示為跨邊界的步道（#480）。其餘不相鄰的連線沿空地或牆邊畫成小路。`components/place-connection.tsx` 畫門、小路與狀態，清單與俯視圖共用同一份狀態。 |
| `place-walk.ts` | #466、#479 的人物移動畫面投影。`placeWalks` 從 `pixel-scene.ts` 的 `replayEvents` 取得新提交的事件，核對同場所的房間起訖與前後站位，再依提交順序逐筆找路。同一人物再次移動會接續前一段的終點。路徑沿可行走格、開門與小路，走不通時在兩端淡出淡入。`components/use-place-walk.ts` 依序播放人物及持有物，單筆最多兩秒，保留完整路徑。`PixelSprite` 的俯視圖模式可以載入所選人物在素材清單登記的走路格表（#484），步行時逐格播放，缺圖時用站姿踏步。結束或中止時恢復站姿與已提交位置並通知 `WorldApp`。 |

### 帳號、存檔、儲存

| 檔案 | 職責 |
| --- | --- |
| `auth.ts` | GitHub OAuth、工作階段 cookie、白名單 |
| `store.ts` | D1 handle（`database()`）與 `loadWorld` |
| `account-scope.ts` | 帳號工作區 scope 字串與比對 |
| `world-saves.ts` | 存檔身分與 `storageOwner` 的綁定、存檔清單 |
| `save-management.ts` | 另存、刪除（含冪等收據）與帳號用量彙總 |
| `save-identities.ts` | 存檔 UUID 的 regex |
| `model-keys.ts` | 加密保存的帳號模型 Key |
| `model-settings.ts` | 模型偏好的純型別與驗證 |
| `model-settings-store.ts` | 模型偏好的讀寫與生效來源解析 |
| `player-account-budget.ts` | 帳號層級的用量帳本、預算、自訂單價、派送預留 |
| `usage-recovery.ts` | 世界內的已付用量收據與回補 |
| `costs.ts` | 費用計算（純）；帳本分類的型別 `DispatchKind`（`npc`、`adjudication`、`feelings`）只在這裡宣告 |
| `character-template-store.ts`、`character-draft-store.ts`、`character-card-store.ts`、`scene-template-store.ts`、`opening-arrangement-store.ts` | 各自資料表的存取 |
| `environment.ts` | 環境名稱、提交短碼、建置時間 |
| `bound-navigation.ts`、`bound-navigation-server.ts` | 帶 `?owner=` 的 URL helper；後者在伺服器端 redirect |
| `world-response.ts` | 瀏覽器端的回應檢查 |

其他：`world-clock.ts`（把世界分鐘數顯示成「第 N 天 HH:MM」，給存檔清單用）、`text-equivalence.ts`（文字正規化比較）、`utils.ts`（shadcn 的 `cn()`，只被 `components/ui/` 使用）。

## 建立世界的流程與詞彙

人物文字範本 → 建角草稿 → 數值形成 → 完成人物卡 → 開局草稿 →（AI 整理）→ `prepareCity` → `confirmOpening`

| 詞 | 在程式裡的意思 |
| --- | --- |
| character template | 純文字的來源庫，不能直接進世界 |
| character draft | 可編輯的建角草稿，記錄每段文字的來源 |
| formation（人物） | 模型判讀加成後擲骰，產生能力與精神容量 |
| character card | 凍結的成品，ID 以 `card-` 開頭 |
| city | 一次開局的配置（`CityDraft`），不是地理概念 |
| scene template | 可重用的場所藍圖；`CityDraft.places[]` 是它的實例 |
| opening draft | 開局精靈的持久化草稿，內含 city、凍結的來源與 `prepareCity` 的結果 |
| world configuration | 已建世界內的執行期拓樸（`world.configuration`） |
| world formation | 執行期物件的切分與轉換效果，與建立世界無關 |

每次保存開局草稿都會重跑 `prepareCity` 並存成 candidate；`confirmOpening`（經 `POST /api/saves`）把 candidate 的世界原樣寫入 `worlds` 與 `world_saves`。開局精靈存的 `step` 值是 1／3／4，對應畫面上的三段。

## API routes

| Method 與路徑 | 作用 | 進入點 |
| --- | --- | --- |
| GET `/api/auth/github`、`/api/auth/github/callback`，POST `/api/auth/logout` | 登入與登出 | `lib/auth.ts` |
| GET `/api/environment` | 不需登入的環境與版本資訊 | `lib/environment.ts` |
| GET `/api/world` | 讀世界、journal 狀態、用量、追溯 | route 內的 `readWorld` |
| POST `/api/world` | 所有世界變更與模型派送 | route 內的 `mutateWorld` |
| GET、POST `/api/saves` | 存檔清單；另存、刪除；確認開局建立世界 | `lib/save-management.ts`、`lib/opening-drafts.ts` |
| GET、POST `/api/opening-drafts` | 開局草稿讀寫 | `lib/opening-drafts.ts` |
| POST `/api/opening-drafts/arrange` | AI 整理開局、編輯、採納 | `lib/opening-arrangement-store.ts` |
| GET、POST `/api/character-templates` | 人物文字範本 | `lib/character-template-store.ts` |
| GET、POST `/api/character-drafts`，POST `/from-template`、`/generate`、`/form` | 建角草稿、AI 補空、數值形成與配點 | `lib/character-draft-store.ts`、`lib/character-formation.ts` |
| GET、POST `/api/character-cards` | 完成人物卡 | `lib/character-card-store.ts` |
| GET、POST `/api/scene-templates` | 場景範本（寫入的 SQL 直接寫在 route 裡） | `lib/scene-template-store.ts` |
| GET、POST `/api/model-settings` | 帳號或單一存檔的模型偏好 | `lib/model-settings-store.ts` |
| GET、POST `/api/player-budget` | 帳號預算與自訂單價 | `lib/player-account-budget.ts` |

`POST /api/world` 的 `operation`：

- **推進**：`advance`（`minutes` 為 5／15／30；`mode` 為 `demo`、`ai`、`openai`）。
- **只改狀態**：`takeover`、`return-control`、`direct`、`intervene`、`set-budget`、`set-price`、`set-adjudication`、`enter-acceptance`、`exit-acceptance`、`enable-mental-energy`、`enable-body-needs`、`adopt-character-attributes`、`set-character-sense-limits`。
- **會派送模型的準備工作**：`generate-character-template`、`assess-character-card`、`arrange-opening`、`suggest-opening-relationships`、`initialize-city`。
- **不需 operationId**：`set-model-key`、`clear-model-key`、`preview-city`。
- **已退役，一律回 409**：`start-city`、`reset`。

`/api/character-drafts/generate`、`/api/character-drafts/form`、`/api/opening-drafts/arrange` 經 `lib/host-operations.ts` 的 `acceptHostOperation` 在帳號工作區受理操作（`accountWorkspaceBinding`），拿到的是 `{ status, body }`，不再呼叫 world route。回應 body 的欄位仍與 `POST /api/world` 相同，改欄位會連帶影響這三條與多個測試。

## 資料表與負責模組

所有查詢都是手寫的 D1 `prepare()` 字串。`db/schema.ts` 只給 drizzle-kit 用，執行期沒有任何程式 import 它，也沒有涵蓋回想資料表與 migration 內的 trigger。要查某張表誰在讀寫，請直接搜尋表名。

| 資料表 | 負責模組 |
| --- | --- |
| `worlds` | 租約與提交在 `lib/host-runtime.ts`；新增在 `opening-drafts.ts`、`save-management.ts`、`world-saves.ts`；讀取在 `store.ts` |
| `world_saves`、`save_tombstones` | `world-saves.ts`、`save-management.ts`、`opening-drafts.ts` |
| `save_operation_receipts`、`deleted_world_usage` | `save-management.ts` |
| `auth_sessions`、`oauth_attempts` | `auth.ts` |
| `account_model_keys` | `model-keys.ts` |
| `model_preferences` | `model-settings-store.ts` |
| `player_accounts`、`player_usage_origins`、`player_dispatches` | `player-account-budget.ts` |
| `character_templates`、`character_drafts` | 對應的 `*-store.ts` |
| `character_cards`、`character_card_assessments` | `character-card-store.ts`（`listCharacterCards` 另附內建範例卡，範例不在表內） |
| `scene_templates` | 讀在 `scene-template-store.ts`，寫在 `app/api/scene-templates/route.ts` |
| `opening_drafts` | `opening-drafts.ts` |
| `opening_arrangements` | `opening-arrangement-store.ts` |
| `decision_traces`、`decision_trace_retention` | `decision-traces.ts`；保留上限由 migration 0005 的 trigger 執行 |
| `world_before_city` | 只由 migration 0008 的 trigger 寫入 |
| `recall_index_entries` | `recall.ts` |
| `recall_dispatch_usage` | `recall-services.ts`（在 `RECALL_USAGE_DB`） |

migration 編號是 0000–0008、0013–0020，沒有 0009–0012。`drizzle/meta/` 只到 0003，之後都是手寫 SQL。

## 介面

| 路徑 | 頂層元件 | 主要子元件 |
| --- | --- | --- |
| `/` | 登入卡或 `SavePicker` | `SaveNavigation`、`SaveActions` |
| `/new` | `OpeningWizard`；存檔頁的「用範例開始」以 `example=corner-cafe` 開啟。`cornerCafeOpening` 在一般開局草稿內預填現行版本的四人三地與住處、工作、起點，核對後才建立存檔（#318） | `opening-configuration-controls`、`OpeningArrangementPanel`、`city-access-editor` |
| `/character-templates` | `CharacterDraftEditor`、`CharacterTemplateEditor`、`ExampleCharacterCards` | `CharacterFormationControls`、`ModelSettingsPanel`；範例人物卡唯讀，沒有修改或刪除操作 |
| `/scene-templates` | `SceneTemplateEditor` | |
| `/observe?save=&view=` | `WorldApp` | 見下 |
| `/settings?save=`（帳號設定） | `ModelSettingsPanel`、`PlayerAccountSettings` | `BudgetControls`、`CostPanel` |

所有頁面都在伺服器端先驗證登入與 URL 的 `owner` 參數。觀察頁以外的頁面共用 `components/site-header.tsx`；導覽列是 `components/save-navigation.tsx`，其中的「帳號設定」一律連到 `/settings`（模型、Key、預算、單價只在那裡改）。

`components/world-app.tsx` 以 `page` 狀態切換觀察、分析、設定、人物檔案，面板大多用 `hidden` 屬性切換而不卸載，切頁不會重新載入世界。

- **觀察**：`PixelWorld`（場所畫面；有城市設定時是 `PlaceScene` 的俯視圖，可切回清單）、`CharacterStatusBoard`（全員的心情、精神電量、四項需求）、`RoundLog`（誰做了什麼、擲骰與數值變化），以及寫在 `world-app.tsx` 內的角色近況與介入。時間列固定在頁面頂部。
- **分析**：`CharacterAnalysis`（需求、追求、習慣、認知、關注）、`WorldAnalysis`（日常、檢定、感知）、用量與 `CostPanel`、`ForecastPanel`、`OperationEvidenceDetails`、`DecisionTraces`。
- **設定**（`view=settings`）：有存檔的世界已不從導覽列進入，運行設定改由時間列的「運行設定」開啟，`AcceptanceSceneControls` 收在其中的「進階：驗收場景」；預算與單價連到帳號設定。沒有 `saveId` 的舊入口仍保留完整的設定分頁與 `BudgetControls`。
- **人物檔案**：`CharacterProfile`。

瀏覽器端的暫存只用 sessionStorage 與 URL 參數，沒有用 localStorage：

| 位置 | 內容 | 實作 |
| --- | --- | --- |
| sessionStorage `quiet-hours:pending:<scope>` | 尚未確認的世界操作，重試沿用同一個 operationId | `world-app.tsx` |
| sessionStorage `quiet-hours:saves:*` | 存檔操作與另存名稱 | `save-actions.tsx` |
| sessionStorage `quiet-hours:character-reroll:*` | 重骰操作 | `character-formation-controls.tsx` |
| sessionStorage `quiet-hours:scene-draft:*` | 場景未保存草稿 | `scene-template-editor.tsx` |
| URL `?save=`、`?view=`、`?draft=`、`?restart=`、`?owner=`、`returnTo` | 頁面狀態與帳號綁定 | `lib/bound-navigation.ts` |

開局草稿與建角草稿存在 D1，不在瀏覽器。離頁保護在 `components/use-draft-navigation.ts`，帳號切換保護在 `components/use-original-account-scope.ts`。

樣式：Tailwind 4 經 `@tailwindcss/postcss`，沒有 `tailwind.config`。只有深色主題。

## 版本與相容分支

| 開關 | 意義 |
| --- | --- |
| `world.configuration` 是否存在 | 沒有 = 舊的固定世界（Cass、Vera、Kris、店主與咖啡館）；有 = 由開局流程建立的世界。`world.ts`、`models.ts`、`PixelWorld` 都以此分流 |
| `world.timeContract === 'five-minute-v1'` | 五分鐘世界時間；行動先存成 `plan.deferredAction`，到期才執行 |
| `CheckSystem`：`d20-v1`、`d100-v1`、`d100-v2` | 由 `action-checks.ts` 的 `newCheckSystem` 依角色屬性版本決定；沒有屬性的角色 fallback 到 D20 |
| 人物屬性 v1 與 v2 | `character-attributes.ts`（四屬性 1–5）對 `character-cards.ts`（五屬性 3–18） |
| `needs.personal.status` | `active` 時走 `body-needs-policy.ts`，否則走 `needs.ts` 的舊版 |
| `mentalEnergy.policy.kind` | `test` 只允許本機與測試環境；`formal` 是正式政策 |
| `RoutineRule.version`：1、2、3 | v1／v2 是範本與符號程序，v3 是通用世界程序 |
| `world.pursuitVersion === 1` | 分層追求已啟用 |
| `character.memories` 等舊欄位 | 是 `shortTerm` 的相容投影，不要直接寫入；`relationships` 同理，來源是 `cognition.relationshipTags` |
| `acceptance.original` 與 `acceptance.snapshot` | 驗收場景的舊版未壓縮備份與現行 gzip 備份 |
| 建置常數 `__DEEPSEEK_THINKING__` | `vite.config.ts` 在 `CLOUDFLARE_ENV=test` 建置時注入 `low`，其他環境為空字串。值為 `low`／`high`／`max` 時 `model-adapter.ts` 對 DeepSeek 的 **NPC 決策**開啟 thinking 並用該強度（任務內容須帶 `allowThinking`，目前只有 `models.ts` 的 `npcDecisionTask`，經模型任務 module 與模型傳輸 interface 帶到 `model-adapter.ts`）；世界裁定與製作類任務維持關閉（2026-11-25 量測時裁定開 thinking 兩次超過當時 25 秒的固定期限；改串流後尚未重測）。供應商回傳的思考文字留在決策實錄的回覆本文，由 `provider-api.ts` 的 `providerReasoning` 取出，只在分析頁的決策實錄顯示 |
| 建置常數 `__FORMAT_REPAIR__` | `vite.config.ts` 在 `CLOUDFLARE_ENV=test` 建置時注入 `1`，其他環境為空字串。開啟時，格式驗證失敗的候選多一次修正機會，重問的迴圈只在 `model-task.ts`：NPC 決策的判定在 `models.ts` 的 `npcDecisionTask`（#417），世界裁定的判定是 `routine-rules.ts` 的 `adjudicationFormatError` 純格式檢查（#415），製作工作的判定是 `model-task-replies.ts` 的 `judgeReply`（#419，只有第 2 類的失敗會重問）。每次重問都是獨立計費、計次、留實錄的派送；第二次仍失敗時，推進回合照舊整回合回復，製作工作照舊失敗、原設定保留。關閉時維持單次派送即失敗 |

NPC 決策契約只接受 `npc-decision.v3`，沒有 v1／v2 的相容分支。其他版本字串：`world-adjudication.v1`、`world-effects.v5`、`round-v2`（回合時間政策）、`controlled-feelings.v1`。

## 檔名陷阱

- **`host-runtime.ts` 與 `host-operations.ts` 的分工**：前者是協定（不認識任何操作），後者是各操作的規則。`OperationHandler` 的檢查時點順序是對外行為（決定先回哪個錯誤），調整前先看該型別的註解。
- **`lib/scripted-model.ts` 放在 `lib/` 但只給測試用**：放這裡是因為 `tests/run-activities.mjs` 只轉譯 `lib/` 頂層的檔案。world route 的第二個參數只能由伺服器端程式帶入，JSON 請求選不到。
- **`tooling/verification/direct-model-entries.cjs` 不是正式路徑**：不經模型任務 module、直接呼叫 `requestModel` 的 `aiDecision`、`requestAdjudication`、`prepareOpeningResources`、`askOnce`，給直接驗證任務內容與請求本文的既有測試，以及 `tooling/` 的量測、診斷腳本用（#420 從 `lib/` 搬出）。沒有預算、租約、計次與格式修正；`lib/`、`app/`、`components/` 不得引用。
- **`lib/models.ts` 不是資料模型**，是 NPC 的 LLM 決策流程。核心型別在 `lib/world.ts`。
- **沒有 `lib/d100.ts`**。d100 在 `lib/action-checks.ts`；但 d100 結果用的 `Resolution` 型別定義在 `lib/d20.ts`。
- **`world.ts` 的 `perception()` 與 `lib/perception.ts` 不同**：前者組 NPC 視角，後者是感官引擎。
- **沒有叫 `Activity` 的型別**：進行中的是 `ActivityPlan`（`world.ts`），模型決策結果是 `ActivityDecision`（`activities.ts`），階段是 `ActivityPhase`（`world-effects.ts`），暫停的是 `PausedActivity`（`paused-activities.ts`）。
- **追求的資料欄位叫 `Character.intents`**，沒有 `pursuits` 欄位。
- **「formation」有兩個意思**：`character-formation.ts` 是擲骰形成人物數值，`world-formation.ts` 是執行期物件效果。
- **「owner」有三種**：帳號 owner（`github:<id>`）、`storageOwner`（`worlds.owner`，每份存檔一個）、帳號工作區（`account-operations:<owner>`）。`decision_traces.owner` 存的是 `storageOwner`。
- **`operationScope` 各 route 期待不同**：`/api/world` 要 `storageOwner`；存檔、開局草稿、預算要帳號 owner；人物與模型設定要帳號工作區，欄位名有的叫 `accountScope`。
- **`mode: 'ai'` 指 OpenRouter**，`'openai'` 才是 OpenAI 直連。
- **`CityDraft.characters[].templateId` 放的是人物卡 ID**，是歷史命名。
- **`RoutineRule.family` 一律是 `'cafe-service'`**，真正的分流看 `version`。住家等自訂場所的 `routineOffer` 也是這個值，且 `operations` 為空；給裁定模型的說明在 `adjudication-contract.ts` 的 `dailyScopeRule`（#384）。
- **`lib/world-response.ts` 是瀏覽器端程式**；`model-settings.ts` 是純邏輯，`model-settings-store.ts` 才做 I/O。
- **`entry-rules.ts` 沒有許可判斷**，只有型別、常數與草稿欄位的檢查；實際的許可判斷在 `city-access.ts`。
- **同名的 lib 與元件**：`decision-traces`、`operation-evidence`、`acceptance-scene`、`character-attributes` 在 `lib/` 與 `components/` 各有一個。
- **re-export 會讓搜尋找到轉手處**：`activities.ts`（`activityDurations`、`canResumeActivity`）、`world-effects.ts`（`scheduleCompletionMinutes`）、`routine-rules.ts`（`routineCandidateSchema`）、`model-adapter.ts`（`ModelResponseTimeout`）轉出別的檔案的符號，找定義時要追到原檔。沒人經轉手處取用的 re-export 已在 #420 清掉。
- **循環 import 很多**（例如 `world` ↔ `world-effects`、`memory` ↔ `cognition`）。`memory-limits.ts`、`mental-history.ts` 這類單一 export 的小檔就是為了避開循環而拆出來的。
- **`playerAccount()` 不是純讀取**，每次呼叫都會做初始化與回補。`listWorldSaves` 也有寫入的副作用。
- **用量有兩本帳**：世界內的 `world.aiUsage` 與帳號的 `player_accounts`。預算以帳號帳本為準；`world.playerBudget`、`world.modelPrices` 是舊的鏡像。

## 目前沒有介面入口的程式

以下在 `main` 上找不到從介面到達的路徑。這裡只記錄現況，是否移除要另外決定，動之前請先搜尋 `tests/` 與 `tooling/` 的引用。

- `preview-city`、`initialize-city`、`suggest-opening-relationships` 三個 operation，以及 `lib/city-initialization.ts`、`lib/opening-relationship-generation.ts`，沒有介面呼叫者（原本的城市編輯器元件已移除），只剩 `tests/` 與 `tooling/` 在呼叫。
- `lib/world.ts` 的 `resetWorld` 在 `app/` 與 `lib/` 內沒有呼叫者，只有 `tests/reset-api.test.cjs` 使用。
- `components/world-app.tsx` 沒有 `saveId` 的分支（舊分頁列與完整設定頁）：`/observe` 一律帶 `saveId`，介面到不了。
- `public/pixel/` 的舊人物圖與 `public/` 的 starter svg 目前沒有被引用，刻意保留供之後的世界圖像呈現使用。
