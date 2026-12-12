# @junaikey/meta-model（共用模組）

> **正典來源**：`DingJun1028/junaikey` 的 `packages/meta-model`。本倉庫為共用副本，供 Omniesggo／OmniCard／JunAiKey-Dashboard（OmniDashboard）共用。
> **同步方式**：正典更新後，將 junaikey `packages/meta-model/` 整包覆蓋本目錄並開 PR；勿在本倉庫直接改邏輯，避免分叉。版本以 `package.json` version 為準。
> **金鑰**：只用環境變數 `MODEL_API_KEY`（名稱），不寫入程式碼、不提交 `.env`。

---

# JunAiKey · Meta Model API 串接模組

Meta Model API **Chat Completions + Responses** 的 TypeScript client。端點 `https://api.meta.ai/v1`，OpenAI 相容；模型 `muse-spark-1.3`（另有 Muse Wonder / Muse Ember），皆為推理模型，永遠推理。

設計原則：原生 `fetch`（不綁 OpenAI SDK、可注入方便測試）、TypeBox AOT 驗證（不用 Zod）、不支援參數送出前明確 throw（不 silent fallback）、API key 只從參數或環境變數讀、永不 log。

## 安裝

```bash
npm install @sinclair/typebox
export MODEL_API_KEY="你的 key"   # 不要寫死在程式碼
```

Node ≥ 22（原生 fetch、型別剝離執行 TS）。

## 快速開始

### 單輪 chat

```ts
import { createMetaModelClient } from "./src/meta-model.ts";

const client = createMetaModelClient(); // key 讀 env MODEL_API_KEY

const res = await client.chat([
  { role: "developer", content: "繁體中文為主，精簡直接" },
  { role: "user", content: "TCP 與 UDP 三個差異？" },
]);
console.log(res.choices[0].message.content);
```

`developer` 是最高優先角色（persona／格式／邊界放這裡）；`system` 只是 OpenAI 相容同級，優先用 `developer`。API 無狀態，每輪送完整 `messages`。

### 串流（長生成必開）

非串流逾時回 HTTP 504，串流豁免。`chatStream` 是 async generator，逐 token 產出：

```ts
for await (const delta of client.chatStream([
  { role: "user", content: "寫一篇 ESG GO 介紹" },
])) {
  process.stdout.write(delta);
}
```

### 多輪對話

```ts
import { Conversation } from "./src/meta-model.ts";

const convo = new Conversation(client, {
  developer: "你是萬能代理 OmniAgent，繁體中文為主",
  maxMessages: 40,                       // 滑動視窗，developer 永遠保留
  summarize: async (trimmed) => null,    // 可選：回傳摘要字串保留脈絡
});

await convo.send("什麼是 5T 協議？");
for await (const d of convo.sendStream("再舉一個例子")) process.stdout.write(d);
```

修剪以 user/assistant 成對進行，保持對話結構合法（結構不合法 API 回 400；tool_calls 歷史必須與對應 tool 訊息成對重播）。

## 參數表

| 參數 | 型別 | 預設 | 說明 |
|---|---|---|---|
| `model` | string | `muse-spark-1.3` | client 層或單次呼叫皆可指定 |
| `temperature` | number 0–2 | 1.0 | 預設最佳；與 `top_p` 只調一個 |
| `top_p` | number (0,1] | 1.0 | `top_p: 0` 回 400 |
| `max_completion_tokens` | integer | 模型決定 | 與輸入共用 context 預算，勿設滿視窗 |
| `reasoning_effort` | minimal/low/medium/high/xhigh/max | Spark 為 high | `"none"` 不支援（永遠推理），守衛直接 throw |
| `seed` | integer | null | 已棄用，best-effort 確定性 |
| `prompt_cache_retention` | `in_memory` / `24h` | null | prompt cache 保留提示 |
| `safety_identifier` | string ≤64 | null | 終端使用者識別，先 hash 再送 |
| `prompt_cache_key` | string | null | 分組提升 cache 命中 |

**不支援（送出前 throw `UnsupportedParameterError`）**：`n > 1`、`stop`、`logprobs` / `top_logprobs`、`logit_bias`、`prediction`、`verbosity`、`web_search_options`、`modalities`、`audio`、`frequency_penalty`、`presence_penalty`、`max_output_tokens`（Responses 專用）、`text.format`（Responses 專用，結構化輸出用 `response_format`）。

## 錯誤處理

| 狀態 | 意義 | client 行為 |
|---|---|---|
| 400 | 參數／結構不合法、context 超限 | throw `MetaModelError`（含 body），修正後再送 |
| 429 | 限流 | 指數退避＋jitter 自動重試（預設 3 次，`maxRetries` 可調），耗盡才 throw |
| 504 | 非串流逾時 | throw，提示改用 `chatStream` |

回應格式不符 schema 時 throw 明確錯誤，不回傳半成品。

## 與 Genkit / Vertex 並列路由建議

Meta Model API 是 OpenAI 相容端點，在 JunAiKey 架構中定位為**多供應商路由的一員**，與 Google Genkit / Vertex AI 並列：

- **單輪問答、摘要、分類**：Chat Completions 足夠，成本與延遲可控。
- **備援／降級**：主供應商 429/504 時切換到 Meta（或反之）；本模組的 429 退避先吸收短暫限流，耗盡才交給路由層換供應商。
- **統一介面**：路由層以 `chat(messages, options)` 形狀對齊各供應商，developer 指令集中管理，確保 persona 與格式一致。
- **safety_identifier**：多租戶場景（ESG GO 企業客戶）送 hash 後的租戶 id，讓政策執行精準到租戶而非整個 app。

## Responses API（`src/responses.ts`）

agentic 多步工作走 Responses：推理跨輪延續（stateless encrypted replay）、`previous_response_id` 管理歷史、內建 `web_search` 工具做搜尋 grounding、`text.format` 結構化輸出、`max_output_tokens` 控生成上限。

> ✅ **schema 已對照 Meta Responses 文件逐項驗證（2026-12-12）**，見下方核對清單；僅剩文件未提的少數欄位標註待驗證。

```ts
import {
  createResponsesClient, getOutputText, webSearchTool, jsonSchemaFormat,
} from "./src/responses.ts";

const client = createResponsesClient(); // key 讀 env MODEL_API_KEY

// 單次 + 續輪（歷史由 previous_response_id 管理，不必重送）
const first = await client.respond("什麼是 5T 協議？", { instructions: "繁體中文為主" });
console.log(getOutputText(first));
const next = await client.respond("再舉一個例子", { previous_response_id: first.id });

// 串流事件（逐事件 async generator）
for await (const event of client.respondStream("寫一篇 ESG GO 介紹")) {
  if (event.type === "response.output_text.delta") process.stdout.write(event.delta ?? "");
}

// agent 工具迴圈：function tools + 執行 callback，maxSteps 上限明確 throw
const result = await client.agentLoop("台北天氣？", {
  instructions: "繁體中文為主",
  maxSteps: 8,
  extraTools: [webSearchTool()],
  tools: [{
    definition: {
      type: "function", name: "get_weather", description: "查天氣",
      parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    },
    execute: async (args) => ({ city: args.city, condition: "晴" }),
  }],
});
console.log(result.outputText, result.steps);

// 結構化輸出
await client.respond("輸出 JSON", {
  text: jsonSchemaFormat("answer", {
    type: "object",
    properties: { summary: { type: "string" } },
    required: ["summary"], additionalProperties: false,
  }),
});
```

守衛同 Chat 版風格：Chat 專用參數（`messages`、`max_completion_tokens`、`response_format`）與不支援參數送出前 throw；`tool_choice` 指定的 function 不在 `tools` 內也 throw；agentLoop 未知工具、arguments 非 JSON、超過 `maxSteps` 皆明確 throw，不 silent fallback。429 退避重試、TypeBox 驗證回應同 Chat 版。

### Chat Completions vs Responses 分流表

| 情境 | 用哪個 | 理由 |
|---|---|---|
| 單輪問答、摘要、分類 | Chat Completions | 簡單、無狀態、成本可控 |
| 簡單多輪對話（自己管歷史） | Chat Completions + `Conversation` | 滑動視窗／摘要自控 |
| agentic 多步工具迴圈、coding assistant | **Responses** + `agentLoop` | 推理跨輪延續，`previous_response_id` 管歷史 |
| 搜尋 grounding | **Responses** + `webSearchTool()` | Chat 版 `web_search_options` 不支援 |
| 結構化 JSON 輸出 | 兩者皆可 | Chat 用 `response_format`；Responses 用 `text.format` |
| 檔案輸入 | **Responses** | Chat 文件指引改走 Responses |
| 長生成 | 兩者皆開串流 | 非串流逾時 504，串流豁免 |

### 文件核對清單（2026-12-12 對照 Meta Responses 文件）

- [x] 端點路徑 `POST /v1/responses` 與 `object: "response"` — 正確
- [x] `input` 形狀（字串／typed item 陣列）、`instructions` 欄位名 — 正確；`instructions` 為 developer 級、只作用當次請求，`previous_response_id` 不帶它（agentLoop 每輪重送 instructions/tools/reasoning）
- [x] `reasoning: { effort }` 形狀 — 正確（另支援 `reasoning.summary` 串流摘要）
- [x] `output` item 型別 `message`／`output_text`（含 annotations）／`function_call` — 正確；補上 message `phase`（commentary）、reasoning item `summary`/`encrypted_content`
- [x] `function_call_output` 形狀 — 正確；補守衛：call_id 1–64 字元、無 previous id 時必須與 function_call 配對
- [x] `tools` function 定義、`web_search` 型別字串 — 正確（web_search 可選參數文件未列，透傳）
- [x] `tool_choice` 值域 — 文件提及欄位存在；`auto`/`none`/`required`/指定 function 的確切值域文件未逐一列出，維持 OpenAI 形狀（待驗證）
- [x] `text.format` json_schema（`name`／`schema`／`strict`）— 欄位存在確認；`strict` 細節文件未列（待驗證）
- [x] 串流事件型別與 `[DONE]` — 正確（created/in_progress/output_item.*/content_part.*/output_text.delta/function_call_arguments.*/reasoning_summary_text.*/completed/failed）；無 reasoning_text 事件
- [x] `usage` 欄位名 — 正確，補 `input_tokens_details.cached_tokens`、`output_tokens_details.reasoning_tokens`
- [x] `safety_identifier`／`prompt_cache_retention` 同名支援 — 正確；`prompt_cache_key` 文件僅在 safety 章節提及用途，欄位本身待驗證

新增（文件確認後補齊）：stateless encrypted replay（`stateless: true` → `store:false` + `include:["reasoning.encrypted_content"]`，agentLoop 全歷史重播、保留 phase；include 與 previous_response_id 互斥守衛、reasoning 順序/summary/encrypted 守衛）、`retrieve`／`retrieveStream`（lifecycle 事件、`starting_after`）／`cancel`／`delete`／`inputTokens`、`background`（與 stream 互斥、body 1 MiB 守衛）、`max_output_tokens ≥ 16`、`truncation` 只接受 disabled、include 未知值/logprobs 守衛、`stream_options` 無效守衛、`toReplayItems()` 輔助。

## 測試

```bash
npm test          # node:test + mock fetch，24 項（Chat 10 + Responses 14）
npm run typecheck # tsc --noEmit
```

覆蓋：基本 chat、key 只進 header、參數守衛、SSE 串流解析、429 退避重試與耗盡、400 映射、回應驗證、多輪修剪與摘要 hook、串流歷史累積；Responses：基本 respond、`previous_response_id` 續輪、web_search／text.format 透傳、Chat 專用參數守衛、串流事件、agentLoop 兩輪工具迴圈／maxSteps 上限／未知工具與壞 JSON、429 與 malformed、stateless replay 與 instructions 重送、include/background/truncation/max_output_tokens 守衛、input 結構守衛、retrieve/cancel/delete/inputTokens。不真的呼叫 API。

## Live 實測（三項未驗證細節）

拿到 API key 後跑 `scripts/live-verify.mjs`，逐項驗證 `tool_choice` 值域（auto/none/required/指定函數）、`text.format` 的 `strict`、Responses `prompt_cache_key`：

```bash
export MODEL_API_KEY=<你的 key>   # 只進環境變數，不要貼到對話
node scripts/live-verify.mjs      # 預設 muse-ember-1.1；MODEL_ID 可換模型
```

每項最小請求（reasoning minimal、64 tokens、store:false），輸出通過/失敗＋HTTP 狀態與錯誤摘要，絕不印出 key；exit code 0=全過、1=有失敗、2=缺 key。實測後把結果寫回上方文件核對清單，再開 PR 更新文件與測試。
