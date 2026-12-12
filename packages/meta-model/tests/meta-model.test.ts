import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMetaModelClient,
  Conversation,
  MetaModelError,
  UnsupportedParameterError,
} from "../src/meta-model.ts";

const okBody = {
  id: "chatcmpl-abc123",
  object: "chat.completion",
  created: 1714502400,
  model: "muse-spark-1.3",
  choices: [
    { index: 0, message: { role: "assistant", content: "你好" }, finish_reason: "stop" },
  ],
  usage: { prompt_tokens: 25, completion_tokens: 19, total_tokens: 44 },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("chat: sends developer+user, parses validated response, key in header only", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const client = createMetaModelClient({
    apiKey: "test-key",
    fetch: async (url, init) => {
      seen = { url: String(url), init: init as RequestInit };
      return jsonResponse(okBody);
    },
  });
  const res = await client.chat([
    { role: "developer", content: "繁體中文為主" },
    { role: "user", content: "TCP 與 UDP 差異？" },
  ]);
  assert.equal(res.choices[0].message.content, "你好");
  assert.equal(seen?.url, "https://api.meta.ai/v1/chat/completions");
  const headers = seen?.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer test-key");
  const sent = JSON.parse(String(seen?.init.body));
  assert.equal(sent.model, "muse-spark-1.3");
  assert.equal(sent.stream, false);
  assert.ok(!String(seen?.init.body).includes("test-key"));
});

test("chat: missing api key throws explicitly", () => {
  const prev = process.env.MODEL_API_KEY;
  delete process.env.MODEL_API_KEY;
  try {
    assert.throws(() => createMetaModelClient(), /MODEL_API_KEY/);
  } finally {
    if (prev !== undefined) process.env.MODEL_API_KEY = prev;
  }
});

test("guard: unsupported params and reasoning_effort none throw before fetch", async () => {
  let called = false;
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async () => {
      called = true;
      return jsonResponse(okBody);
    },
  });
  const msg = [{ role: "user" as const, content: "hi" }];
  await assert.rejects(client.chat(msg, { reasoning_effort: "none" }), UnsupportedParameterError);
  await assert.rejects(client.chat(msg, { stop: ["x"] }), UnsupportedParameterError);
  await assert.rejects(client.chat(msg, { n: 2 }), UnsupportedParameterError);
  await assert.rejects(client.chat(msg, { logprobs: true }), UnsupportedParameterError);
  await assert.rejects(client.chat(msg, { temperature: 0.5, top_p: 0.9 }), UnsupportedParameterError);
  await assert.rejects(client.chat(msg, { top_p: 0 }), UnsupportedParameterError);
  await assert.rejects(
    client.chat(msg, { safety_identifier: "x".repeat(65) }),
    UnsupportedParameterError,
  );
  assert.equal(called, false);
});

test("chatStream: parses SSE deltas until [DONE]", async () => {
  const sse = [
    'data: {"choices":[{"delta":{"content":"你"}}]}',
    "",
    'data: {"choices":[{"delta":{"content":"好"}}]}',
    "",
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
    "",
    "data: [DONE]",
    "",
  ].join("\n");
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      assert.equal(JSON.parse(String((init as RequestInit).body)).stream, true);
      return new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    },
  });
  let out = "";
  for await (const delta of client.chatStream([{ role: "user", content: "hi" }])) out += delta;
  assert.equal(out, "你好");
});

test("429: exponential backoff retry then success", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const client = createMetaModelClient({
    apiKey: "k",
    retryBaseMs: 100,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    fetch: async () => {
      calls += 1;
      return calls < 3 ? jsonResponse({ error: "rate" }, 429) : jsonResponse(okBody);
    },
  });
  const res = await client.chat([{ role: "user", content: "hi" }]);
  assert.equal(res.choices[0].message.content, "你好");
  assert.equal(calls, 3);
  assert.equal(sleeps.length, 2);
  assert.ok(sleeps[1] > sleeps[0] - 100); // backoff grows (jitter aside)
});

test("429: exhausted retries map to MetaModelError 429", async () => {
  const client = createMetaModelClient({
    apiKey: "k",
    maxRetries: 1,
    sleep: async () => {},
    fetch: async () => jsonResponse({ error: "rate" }, 429),
  });
  await assert.rejects(client.chat([{ role: "user", content: "hi" }]), (e: unknown) => {
    assert.ok(e instanceof MetaModelError);
    assert.equal(e.status, 429);
    return true;
  });
});

test("400: error mapping keeps status and body", async () => {
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async () => jsonResponse({ error: { message: "bad structure" } }, 400),
  });
  await assert.rejects(client.chat([{ role: "user", content: "hi" }]), (e: unknown) => {
    assert.ok(e instanceof MetaModelError);
    assert.equal(e.status, 400);
    assert.match(e.message, /400/);
    return true;
  });
});

test("malformed response fails TypeBox validation explicitly", async () => {
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async () => jsonResponse({ id: "x", choices: [] }),
  });
  await assert.rejects(client.chat([{ role: "user", content: "hi" }]), /Malformed/);
});

test("Conversation: developer pinned, sliding window trims pairs, summarize hook", async () => {
  const sentLengths: number[] = [];
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      const body = JSON.parse(String((init as RequestInit).body));
      sentLengths.push(body.messages.length);
      assert.equal(body.messages[0].role, "developer");
      return jsonResponse(okBody);
    },
  });
  const convo = new Conversation(client, {
    developer: "你是萬能代理",
    maxMessages: 4,
    summarize: async (trimmed) => `摘要:${trimmed.length}則`,
  });
  await convo.send("一");
  await convo.send("二");
  await convo.send("三");
  // developer always first; history bounded by window + summary + latest pair
  assert.equal(convo.messages[0].role, "developer");
  assert.ok(convo.messages.some((m) => String(m.content).startsWith("摘要:")));
  assert.ok(sentLengths.every((n) => n <= 7));
});

test("Conversation.sendStream accumulates assistant reply into history", async () => {
  const sse = 'data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n';
  const client = createMetaModelClient({
    apiKey: "k",
    fetch: async () => new Response(sse, { status: 200 }),
  });
  const convo = new Conversation(client, { developer: "d" });
  let out = "";
  for await (const d of convo.sendStream("hi")) out += d;
  assert.equal(out, "好");
  assert.deepEqual(convo.messages.at(-1), { role: "assistant", content: "好" });
});

test("Conversation trim: tool-call group leaves together, no orphan tool messages", async () => {
  const sent: { role: string }[][] = [];
  const client = createMetaModelClient({
    apiKey: "test-key",
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String((init as RequestInit).body)).messages);
      return jsonResponse(okBody);
    },
  });
  const convo = new Conversation(client, { maxMessages: 3 });
  convo.append({ role: "user", content: "查天氣和新聞" });
  convo.append({ role: "assistant", content: null, tool_calls: [{ id: "c1" }, { id: "c2" }] });
  convo.append({ role: "tool", content: "晴", tool_call_id: "c1" });
  convo.append({ role: "tool", content: "頭條", tool_call_id: "c2" });
  await convo.send("謝謝");
  const last = sent.at(-1)!;
  assert.ok(!last.some((m) => m.role === "tool"), "no orphan tool result kept");
  assert.equal(last[0].role, "user");
});

test("chatStream: consumer break cancels the reader", async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"好"}}]}\n'));
      // never closes: simulates a long generation the consumer abandons
    },
    cancel() { cancelled = true; },
  });
  const client = createMetaModelClient({
    apiKey: "test-key",
    fetch: async () => new Response(stream, { status: 200 }),
  });
  for await (const delta of client.chatStream([{ role: "user", content: "hi" }])) {
    assert.equal(delta, "好");
    break;
  }
  assert.equal(cancelled, true);
});
