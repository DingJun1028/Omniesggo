#!/usr/bin/env node
/**
 * JunAiKey · Meta Model API 三項未驗證細節 live 實測
 *
 * 驗證（README「文件核對清單」待驗證項）：
 *   1. tool_choice 值域 — auto / none / required / 指定 function
 *   2. text.format json_schema 的 strict（true / false）
 *   3. Responses prompt_cache_key 欄位
 *
 * 用法：
 *   export MODEL_API_KEY=...        # 只從環境變數讀，絕不印出
 *   node scripts/live-verify.mjs    # 預設模型 muse-ember-1.1（免費窗）
 *   MODEL_ID=muse-spark-1.3 node scripts/live-verify.mjs
 *
 * 設計：直接 fetch（繞過 client 守衛，測伺服器是否接受）；
 * 每項最小請求（reasoning minimal、max_output_tokens 64、store:false）；
 * 輸出通過/失敗＋HTTP 狀態＋錯誤摘要；exit code 0=全過、1=有失敗、2=缺 key。
 */
const apiKey = process.env.MODEL_API_KEY;
if (!apiKey) {
  console.error("✗ 缺少 MODEL_API_KEY：請先 export MODEL_API_KEY=<你的 key>（不要貼到對話）");
  process.exit(2);
}
const BASE = (process.env.MODEL_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
const MODEL = process.env.MODEL_ID ?? "muse-ember-1.1";

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "✓" : "✗"} ${name} — ${detail}`);
}

async function respond(body) {
  const res = await fetch(`${BASE}/responses`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: MODEL,
      reasoning: { effort: "minimal" },
      max_output_tokens: 64,
      store: false,
      ...body,
    }),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  const err = json?.error?.message ?? (res.ok ? "" : text.slice(0, 200));
  return { status: res.status, ok: res.ok, json, err };
}
const hasFunctionCall = (json) =>
  Array.isArray(json?.output) && json.output.some((i) => i.type === "function_call");
const outputText = (json) =>
  (json?.output ?? [])
    .filter((i) => i.type === "message")
    .flatMap((i) => i.content ?? [])
    .filter((c) => c.type === "output_text")
    .map((c) => c.text)
    .join("");

// ---- 1. tool_choice 值域 -------------------------------------------------
const pingTool = {
  type: "function",
  name: "ping",
  description: "回傳 pong，僅供連通測試",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};
for (const choice of ["auto", "none", "required", { type: "function", name: "ping" }]) {
  const label = typeof choice === "string" ? choice : `指定函數 ping`;
  const r = await respond({
    input: "請呼叫 ping 工具。",
    tools: [pingTool],
    tool_choice: choice,
  });
  if (!r.ok) {
    record(`tool_choice=${label}`, false, `HTTP ${r.status} ${r.err}`);
    continue;
  }
  const called = hasFunctionCall(r.json);
  const expectCall = choice === "required" || typeof choice === "object";
  const behaviorOk = choice === "none" ? !called : expectCall ? called : true;
  record(
    `tool_choice=${label}`,
    behaviorOk,
    `HTTP ${r.status}，function_call=${called ? "有" : "無"}${behaviorOk ? "" : "（行為與預期不符）"}`,
  );
}

// ---- 2. text.format strict ----------------------------------------------
const schema = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};
for (const strict of [true, false]) {
  const r = await respond({
    input: '只回 JSON：{"answer":"ok"}',
    text: { format: { type: "json_schema", name: "answer", schema, strict } },
  });
  if (!r.ok) {
    record(`text.format strict=${strict}`, false, `HTTP ${r.status} ${r.err}`);
    continue;
  }
  let parsed = null;
  try { parsed = JSON.parse(outputText(r.json)); } catch { /* 非 JSON */ }
  record(
    `text.format strict=${strict}`,
    parsed?.answer === "ok",
    `HTTP ${r.status}，輸出=${JSON.stringify(outputText(r.json).slice(0, 80))}`,
  );
}

// ---- 3. Responses prompt_cache_key ---------------------------------------
{
  const r = await respond({
    input: "回覆 ok",
    prompt_cache_key: "junaikey-live-verify",
  });
  record(
    "prompt_cache_key（Responses）",
    r.ok,
    r.ok
      ? `HTTP ${r.status}，cached_tokens=${r.json?.usage?.input_tokens_details?.cached_tokens ?? "未回報"}`
      : `HTTP ${r.status} ${r.err}`,
  );
}

// ---- 總結 -----------------------------------------------------------------
const failed = results.filter((r) => !r.pass);
console.log(`\n模型 ${MODEL}：${results.length - failed.length}/${results.length} 通過`);
if (failed.length) console.log(`失敗項：${failed.map((r) => r.name).join("、")}`);
process.exit(failed.length ? 1 : 0);
