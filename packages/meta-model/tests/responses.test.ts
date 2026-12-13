import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createResponsesClient,
  getOutputText,
  webSearchTool,
  jsonSchemaFormat,
  AgentLoopExceededError,
} from "../src/responses.ts";
import { MetaModelError, UnsupportedParameterError } from "../src/meta-model.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function messageResponse(id: string, text: string) {
  return {
    id,
    object: "response",
    created_at: 1714502400,
    model: "muse-spark-1.3",
    status: "completed",
    output: [
      {
        type: "message",
        id: `msg_${id}`,
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
  };
}

function toolCallResponse(id: string, callId: string, name: string, args: object) {
  return {
    id,
    object: "response",
    model: "muse-spark-1.3",
    status: "completed",
    output: [
      {
        type: "function_call",
        id: `fc_${id}`,
        call_id: callId,
        name,
        arguments: JSON.stringify(args),
        status: "completed",
      },
    ],
  };
}

test("respond: posts input+instructions to /responses, key in header only", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const client = createResponsesClient({
    apiKey: "test-key",
    fetch: async (url, init) => {
      seen = { url: String(url), init: init as RequestInit };
      return jsonResponse(messageResponse("resp_1", "你好"));
    },
  });
  const res = await client.respond("TCP 與 UDP 差異？", {
    instructions: "繁體中文為主",
    reasoning_effort: "high",
    max_output_tokens: 500,
  });
  assert.equal(getOutputText(res), "你好");
  assert.equal(seen?.url, "https://api.meta.ai/v1/responses");
  const headers = seen?.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer test-key");
  const sent = JSON.parse(String(seen?.init.body));
  assert.equal(sent.model, "muse-spark-1.3");
  assert.equal(sent.input, "TCP 與 UDP 差異？");
  assert.equal(sent.instructions, "繁體中文為主");
  assert.deepEqual(sent.reasoning, { effort: "high" });
  assert.equal(sent.max_output_tokens, 500);
  assert.equal(sent.stream, false);
  assert.ok(!String(seen?.init.body).includes("test-key"));
});

test("respond: previous_response_id continues the turn", async () => {
  const bodies: Record<string, unknown>[] = [];
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String((init as RequestInit).body)));
      return jsonResponse(messageResponse(`resp_${bodies.length}`, "好"));
    },
  });
  const first = await client.respond("什麼是 5T？");
  await client.respond("再舉一例", { previous_response_id: first.id });
  assert.equal(bodies[0].previous_response_id, undefined);
  assert.equal(bodies[1].previous_response_id, "resp_1");
  assert.equal(bodies[1].input, "再舉一例");
});

test("respond: web_search tool and text.format json_schema pass through", async () => {
  let sent: Record<string, unknown> = {};
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      sent = JSON.parse(String((init as RequestInit).body));
      return jsonResponse(messageResponse("resp_1", "{}"));
    },
  });
  await client.respond("查最新消息並輸出 JSON", {
    tools: [webSearchTool()],
    text: jsonSchemaFormat("answer", {
      type: "object",
      properties: { summary: { type: "string" } },
      required: ["summary"],
      additionalProperties: false,
    }),
  });
  assert.deepEqual(sent.tools, [{ type: "web_search" }]);
  const text = sent.text as { format: { type: string; name: string; strict: boolean } };
  assert.equal(text.format.type, "json_schema");
  assert.equal(text.format.name, "answer");
  assert.equal(text.format.strict, true);
});

test("guard: chat-only params and reasoning none throw before fetch", async () => {
  let called = false;
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async () => {
      called = true;
      return jsonResponse(messageResponse("resp_1", "x"));
    },
  });
  await assert.rejects(client.respond("hi", { reasoning_effort: "none" }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { max_completion_tokens: 10 }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { messages: [] }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { response_format: {} }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { stop: ["x"] }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { n: 2 }), UnsupportedParameterError);
  await assert.rejects(
    client.respond("hi", { tool_choice: { type: "function", name: "missing" }, tools: [] }),
    UnsupportedParameterError,
  );
  await assert.rejects(client.respond(""), /non-empty/);
  assert.equal(called, false);
});

test("respondStream: yields typed SSE events until [DONE]", async () => {
  const sse = [
    'event: response.created',
    'data: {"type":"response.created","response":{"id":"resp_1"}}',
    "",
    'data: {"type":"response.output_text.delta","delta":"你"}',
    "",
    'data: {"type":"response.output_text.delta","delta":"好"}',
    "",
    'data: {"type":"response.completed","response":{"id":"resp_1","object":"response","model":"muse-spark-1.3","output":[]}}',
    "",
    "data: [DONE]",
    "",
  ].join("\n");
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      assert.equal(JSON.parse(String((init as RequestInit).body)).stream, true);
      return new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    },
  });
  const types: string[] = [];
  let text = "";
  for await (const event of client.respondStream("hi")) {
    types.push(event.type);
    if (event.type === "response.output_text.delta") text += event.delta ?? "";
  }
  assert.deepEqual(types, [
    "response.created",
    "response.output_text.delta",
    "response.output_text.delta",
    "response.completed",
  ]);
  assert.equal(text, "你好");
});

test("agentLoop: tool call executes, output fed back with previous_response_id", async () => {
  const bodies: Record<string, unknown>[] = [];
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String((init as RequestInit).body)));
      return bodies.length === 1
        ? jsonResponse(toolCallResponse("resp_1", "call_1", "get_weather", { city: "台北" }))
        : jsonResponse(messageResponse("resp_2", "台北晴天"));
    },
  });
  const executed: Record<string, unknown>[] = [];
  const result = await client.agentLoop("台北天氣？", {
    instructions: "繁體中文為主",
    tools: [
      {
        definition: {
          type: "function",
          name: "get_weather",
          description: "查天氣",
          parameters: {
            type: "object",
            properties: { city: { type: "string" } },
            required: ["city"],
          },
        },
        execute: async (args) => {
          executed.push(args);
          return { city: args.city, condition: "晴" };
        },
      },
    ],
    extraTools: [webSearchTool()],
  });
  assert.equal(result.outputText, "台北晴天");
  assert.equal(result.steps, 2);
  assert.deepEqual(executed, [{ city: "台北" }]);
  assert.equal(bodies[1].previous_response_id, "resp_1");
  assert.deepEqual(bodies[1].input, [
    {
      type: "function_call_output",
      call_id: "call_1",
      output: JSON.stringify({ city: "台北", condition: "晴" }),
    },
  ]);
  const tools = bodies[0].tools as { type: string }[];
  assert.deepEqual(tools.map((t) => t.type), ["function", "web_search"]);
});

test("agentLoop: maxSteps exceeded throws explicitly", async () => {
  let calls = 0;
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async () => {
      calls += 1;
      return jsonResponse(toolCallResponse(`resp_${calls}`, `call_${calls}`, "loop", {}));
    },
  });
  await assert.rejects(
    client.agentLoop("loop forever", {
      maxSteps: 2,
      tools: [
        {
          definition: { type: "function", name: "loop" },
          execute: () => "again",
        },
      ],
    }),
    AgentLoopExceededError,
  );
  assert.equal(calls, 2);
});

test("agentLoop: unknown tool and bad JSON arguments throw explicitly", async () => {
  const unknown = createResponsesClient({
    apiKey: "k",
    fetch: async () => jsonResponse(toolCallResponse("resp_1", "call_1", "nope", {})),
  });
  await assert.rejects(
    unknown.agentLoop("hi", {
      tools: [{ definition: { type: "function", name: "known" }, execute: () => 1 }],
    }),
    /unknown tool "nope"/,
  );

  const badJson = createResponsesClient({
    apiKey: "k",
    fetch: async () =>
      jsonResponse({
        id: "resp_1",
        object: "response",
        model: "muse-spark-1.3",
        output: [
          { type: "function_call", call_id: "call_1", name: "known", arguments: "{bad" },
        ],
      }),
  });
  await assert.rejects(
    badJson.agentLoop("hi", {
      tools: [{ definition: { type: "function", name: "known" }, execute: () => 1 }],
    }),
    /not valid JSON/,
  );
});

test("429 retry then success; malformed response throws", async () => {
  let calls = 0;
  const client = createResponsesClient({
    apiKey: "k",
    retryBaseMs: 100,
    sleep: async () => {},
    fetch: async () => {
      calls += 1;
      return calls < 2
        ? jsonResponse({ error: "rate" }, 429)
        : jsonResponse(messageResponse("resp_1", "好"));
    },
  });
  const res = await client.respond("hi");
  assert.equal(getOutputText(res), "好");
  assert.equal(calls, 2);

  const malformed = createResponsesClient({
    apiKey: "k",
    fetch: async () => jsonResponse({ id: "x", object: "response" }),
  });
  await assert.rejects(malformed.respond("hi"), (e: unknown) => {
    assert.ok(e instanceof MetaModelError);
    assert.match(e.message, /Malformed/);
    return true;
  });
});

test("guards: include/previous, background/stream, max_output_tokens, truncation", async () => {
  let called = false;
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async () => { called = true; return jsonResponse(messageResponse("resp_1", "x")); },
  });
  await assert.rejects(client.respond("hi", { include: ["reasoning.encrypted_content"], previous_response_id: "resp_0" }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { include: ["message.output_text.logprobs"] }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { include: ["bogus.value"] }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { max_output_tokens: 15 }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { truncation: "auto" }), UnsupportedParameterError);
  await assert.rejects(client.respond("hi", { stream_options: { include_usage: true } }), UnsupportedParameterError);
  await assert.rejects(async () => { for await (const _ of client.respondStream("hi", { background: true })) { /* unreachable */ } }, UnsupportedParameterError);
  await assert.rejects(client.respond("x".repeat(1_100_000), { background: true }), /1 MiB/);
  assert.equal(called, false);
});

test("stateless: store false + include encrypted; agentLoop replays history", async () => {
  const bodies: Record<string, unknown>[] = [];
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String((init as RequestInit).body)));
      if (bodies.length === 1) {
        return jsonResponse({
          id: "resp_1", object: "response", model: "muse-spark-1.3", status: "completed", store: false,
          output: [
            { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "ENC" },
            { type: "message", role: "assistant", phase: "commentary", content: [{ type: "output_text", text: "查一下" }] },
            { type: "function_call", call_id: "call_1", name: "get_weather", arguments: '{"city":"台北"}' },
          ],
        });
      }
      return jsonResponse(messageResponse("resp_2", "台北晴"));
    },
  });
  const result = await client.agentLoop("台北天氣？", {
    stateless: true, instructions: "繁中",
    tools: [{ definition: { type: "function", name: "get_weather" }, execute: () => "晴" }],
  });
  assert.equal(result.outputText, "台北晴");
  assert.equal(bodies[0].store, false);
  assert.deepEqual(bodies[0].include, ["reasoning.encrypted_content"]);
  assert.equal(bodies[1].previous_response_id, undefined);
  assert.equal(bodies[1].instructions, "繁中"); // resent every turn
  const replay = bodies[1].input as Record<string, unknown>[];
  assert.deepEqual(replay.map((i) => i.type ?? i.role), ["user", "reasoning", "message", "function_call", "function_call_output"]);
  assert.equal(replay[1].encrypted_content, "ENC");
  assert.equal(replay[2].phase, "commentary");
});

test("input structure guards: reasoning order/summary, call pairing, phase", async () => {
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async () => jsonResponse(messageResponse("resp_1", "x")),
  });
  await assert.rejects(client.respond([
    { type: "reasoning", summary: [], encrypted_content: "E" },
    { role: "user", content: "hi" },
  ]), /followed by/);
  await assert.rejects(client.respond([
    { type: "reasoning", encrypted_content: "E" },
    { role: "assistant", content: [{ type: "output_text", text: "a" }] },
  ]), /summary/);
  await assert.rejects(client.respond([
    { type: "reasoning", id: "rs_1", summary: [] },
    { role: "assistant", content: [{ type: "output_text", text: "a" }] },
  ]), /encrypted_content/);
  await assert.rejects(client.respond([
    { type: "function_call_output", call_id: "call_x", output: "1" },
  ]), /must match/);
  await assert.rejects(client.respond([
    { type: "function_call", call_id: "c".repeat(65), name: "f", arguments: "{}" },
    { type: "function_call_output", call_id: "c".repeat(65), output: "1" },
  ]), /1-64/);
  await assert.rejects(client.respond([
    { role: "assistant", content: [{ type: "output_text", text: "查" }] },
    { type: "function_call", call_id: "call_1", name: "f", arguments: "{}" },
    { type: "function_call_output", call_id: "call_1", output: "1" },
  ]), /commentary/);
});

test("retrieve/cancel/delete/inputTokens/background ack", async () => {
  const seen: string[] = [];
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (url, init) => {
      const u = String(url); const m = (init as RequestInit).method;
      seen.push(`${m} ${u}`);
      if (u.endsWith("/input_tokens")) return jsonResponse({ input_tokens: 42 });
      if (m === "DELETE") return jsonResponse({ id: "resp_1", deleted: true });
      if (u.includes("stream=true")) {
        return new Response('data: {"type":"response.created"}\n\ndata: {"type":"response.completed"}\n\ndata: [DONE]\n', { status: 200 });
      }
      if (u.endsWith("/cancel")) return jsonResponse({ id: "resp_1", object: "response", model: "muse-spark-1.3", status: "cancelled", output: [] });
      if (m === "POST") return jsonResponse({ id: "resp_bg", object: "response", model: "muse-spark-1.3", status: "queued", background: true, output: [] });
      return jsonResponse(messageResponse("resp_1", "好"));
    },
  });
  assert.equal(getOutputText(await client.retrieve("resp_1")), "好");
  const types: string[] = [];
  for await (const e of client.retrieveStream("resp_1", { startingAfter: 3 })) types.push(e.type);
  assert.deepEqual(types, ["response.created", "response.completed"]);
  assert.equal((await client.cancel("resp_1")).status, "cancelled");
  assert.deepEqual(await client.delete("resp_1"), { id: "resp_1", deleted: true });
  assert.deepEqual(await client.inputTokens("hi"), { input_tokens: 42 });
  assert.equal((await client.respond("long job", { background: true })).status, "queued");
  assert.ok(seen.some((s) => s.includes("starting_after=3")));
  assert.ok(seen.some((s) => s.startsWith("DELETE")));
});

test("agentLoop previous-id mode resends instructions/tools/reasoning each turn", async () => {
  const bodies: Record<string, unknown>[] = [];
  const client = createResponsesClient({
    apiKey: "k",
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String((init as RequestInit).body)));
      return bodies.length === 1
        ? jsonResponse(toolCallResponse("resp_1", "call_1", "f", {}))
        : jsonResponse(messageResponse("resp_2", "done"));
    },
  });
  await client.agentLoop("hi", {
    instructions: "繁中", reasoning_effort: "low",
    tools: [{ definition: { type: "function", name: "f" }, execute: () => 1 }],
  });
  for (const b of bodies) {
    assert.equal(b.instructions, "繁中");
    assert.deepEqual(b.reasoning, { effort: "low" });
    assert.equal((b.tools as unknown[]).length, 1);
  }
});

test("agentLoop: execute returning undefined throws explicitly naming the tool", async () => {
  const client = createResponsesClient({
    apiKey: "test-key",
    fetch: async () => jsonResponse(toolCallResponse("resp_1", "call_1", "side_effect", {})),
  });
  await assert.rejects(
    client.agentLoop("做事", {
      tools: [{ definition: { type: "function", name: "side_effect" }, execute: () => undefined }],
    }),
    /Tool "side_effect" execute returned undefined/,
  );
});

test("respondStream: consumer break cancels the reader", async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"type":"response.created"}\n'));
    },
    cancel() { cancelled = true; },
  });
  const client = createResponsesClient({
    apiKey: "test-key",
    fetch: async () => new Response(stream, { status: 200 }),
  });
  for await (const event of client.respondStream("hi")) {
    assert.equal(event.type, "response.created");
    break;
  }
  assert.equal(cancelled, true);
});
