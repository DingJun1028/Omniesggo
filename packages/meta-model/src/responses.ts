/**
 * JunAiKey · Meta Model API Responses client
 *
 * Endpoint: POST https://api.meta.ai/v1/responses (OpenAI-compatible).
 * Use for agentic multi-step work: reasoning carries across turns
 * (stateless encrypted replay), previous_response_id manages history,
 * built-in web_search tool for search grounding, text.format for
 * structured output, max_output_tokens caps generation.
 *
 * Schema verified against Meta's Responses API docs (2026-12-12):
 * endpoint/object/input/instructions/reasoning.effort/output items/
 * function_call_output/web_search/text.format/stream events/usage all
 * confirmed; remaining unverified items are listed in README.
 *
 * Design rules match meta-model.ts: native fetch (injectable), TypeBox
 * AOT validation (no Zod), unsupported parameters throw before sending
 * (never silently dropped), API key from options/env MODEL_API_KEY only,
 * never logged.
 */
import { Type, type Static } from "@sinclair/typebox";
import { TypeCompiler } from "@sinclair/typebox/compiler";
import {
  DEFAULT_MODEL,
  MetaModelError,
  ReasoningEffortSchema,
  UnsupportedParameterError,
  type ClientOptions,
  type ReasoningEffort,
} from "./meta-model.ts";

export type { ReasoningEffort };

// ---------------------------------------------------------------- schemas

/** One input item: a message, a tool result, or a replayed prior item. */
export const InputItemSchema = Type.Object(
  {
    type: Type.Optional(Type.String()),
    role: Type.Optional(
      Type.Union([
        Type.Literal("developer"),
        Type.Literal("system"),
        Type.Literal("user"),
        Type.Literal("assistant"),
      ]),
    ),
    content: Type.Optional(
      Type.Union([
        Type.String(),
        Type.Array(
          Type.Object(
            {
              type: Type.String(),
              text: Type.Optional(Type.String()),
              image_url: Type.Optional(Type.String()),
              file_id: Type.Optional(Type.String()),
              annotations: Type.Optional(Type.Array(Type.Unknown())),
            },
            { additionalProperties: true },
          ),
        ),
      ]),
    ),
    call_id: Type.Optional(Type.String()),
    output: Type.Optional(Type.String()),
    // assistant message phase: "commentary" | "final_answer" (input only)
    phase: Type.Optional(
      Type.Union([Type.Literal("commentary"), Type.Literal("final_answer")]),
    ),
    // reasoning replay items
    id: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    summary: Type.Optional(Type.Array(Type.Unknown())),
    encrypted_content: Type.Optional(Type.String()),
    // function_call replay items
    name: Type.Optional(Type.String()),
    arguments: Type.Optional(Type.String()),
    status: Type.Optional(Type.String()),
  },
  { additionalProperties: true },
);
export type InputItem = Static<typeof InputItemSchema>;

/** Content block types accepted in input messages. */
export type InputContentType = "input_text" | "input_image" | "input_file" | "input_video" | "output_text";

export type ResponsesInput = string | InputItem[];

export interface FunctionTool {
  type: "function";
  name: string;
  description?: string;
  /** JSON Schema for the arguments object. */
  parameters?: Record<string, unknown>;
  strict?: boolean;
  [key: string]: unknown;
}

/** Built-in search grounding tool (Responses only). */
export interface WebSearchTool {
  type: "web_search";
  [key: string]: unknown;
}

export type ResponsesTool = FunctionTool | WebSearchTool | { type: string; [key: string]: unknown };

/** Shortcut for the built-in web_search tool. */
export function webSearchTool(extra: Record<string, unknown> = {}): WebSearchTool {
  return { type: "web_search", ...extra };
}

export interface JsonSchemaFormat {
  type: "json_schema";
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
}

/** Build a text.format structured-output spec. */
export function jsonSchemaFormat(
  name: string,
  schema: Record<string, unknown>,
  strict = true,
): { format: JsonSchemaFormat } {
  if (!name) throw new Error("jsonSchemaFormat: name must be non-empty");
  return { format: { type: "json_schema", name, schema, strict } };
}

export const ResponsesRequestSchema = Type.Object(
  {
    model: Type.String(),
    input: Type.Union([Type.String(), Type.Array(InputItemSchema, { minItems: 1 })]),
    instructions: Type.Optional(Type.String()),
    previous_response_id: Type.Optional(Type.String()),
    tools: Type.Optional(Type.Array(Type.Object({ type: Type.String() }, { additionalProperties: true }))),
    tool_choice: Type.Optional(
      Type.Union([
        Type.Literal("auto"),
        Type.Literal("none"),
        Type.Literal("required"),
        Type.Object(
          { type: Type.Literal("function"), name: Type.String() },
          { additionalProperties: true },
        ),
      ]),
    ),
    max_output_tokens: Type.Optional(Type.Integer({ minimum: 16 })),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    top_p: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 1 })),
    reasoning: Type.Optional(
      Type.Object(
        {
          effort: Type.Optional(ReasoningEffortSchema),
          summary: Type.Optional(Type.String()),
        },
        { additionalProperties: true },
      ),
    ),
    store: Type.Optional(Type.Boolean()),
    include: Type.Optional(Type.Array(Type.String())),
    background: Type.Optional(Type.Boolean()),
    truncation: Type.Optional(Type.Literal("disabled")),
    parallel_tool_calls: Type.Optional(Type.Boolean()),
    metadata: Type.Optional(Type.Record(Type.String(), Type.String())),
    text: Type.Optional(
      Type.Object(
        {
          format: Type.Object(
            {
              type: Type.Union([Type.Literal("text"), Type.Literal("json_schema")]),
              name: Type.Optional(Type.String()),
              schema: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
              strict: Type.Optional(Type.Boolean()),
            },
            { additionalProperties: true },
          ),
        },
        { additionalProperties: true },
      ),
    ),
    stream: Type.Optional(Type.Boolean()),
    safety_identifier: Type.Optional(Type.String({ maxLength: 64 })),
    prompt_cache_key: Type.Optional(Type.String()),
    prompt_cache_retention: Type.Optional(
      Type.Union([Type.Literal("in_memory"), Type.Literal("24h")]),
    ),
  },
  { additionalProperties: false },
);
export type ResponsesRequest = Static<typeof ResponsesRequestSchema>;

export const OutputItemSchema = Type.Object(
  {
    type: Type.String(),
    id: Type.Optional(Type.String()),
    role: Type.Optional(Type.String()),
    status: Type.Optional(Type.String()),
    content: Type.Optional(
      Type.Array(
        Type.Object(
          {
            type: Type.String(),
            text: Type.Optional(Type.String()),
          },
          { additionalProperties: true },
        ),
      ),
    ),
    // function_call items
    call_id: Type.Optional(Type.String()),
    name: Type.Optional(Type.String()),
    arguments: Type.Optional(Type.String()),
    // assistant message phase ("commentary" when present; final answers omit it)
    phase: Type.Optional(Type.String()),
    // reasoning items (encrypted_content only when requested via include)
    summary: Type.Optional(Type.Array(Type.Unknown())),
    encrypted_content: Type.Optional(Type.String()),
  },
  { additionalProperties: true },
);
export type OutputItem = Static<typeof OutputItemSchema>;

export const ResponsesResponseSchema = Type.Object(
  {
    id: Type.String(),
    object: Type.Literal("response"),
    created_at: Type.Optional(Type.Number()),
    model: Type.String(),
    status: Type.Optional(Type.String()),
    output: Type.Array(OutputItemSchema),
    store: Type.Optional(Type.Boolean()),
    background: Type.Optional(Type.Boolean()),
    previous_response_id: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    incomplete_details: Type.Optional(Type.Unknown()),
    error: Type.Optional(Type.Unknown()),
    usage: Type.Optional(
      Type.Object(
        {
          input_tokens: Type.Integer(),
          output_tokens: Type.Integer(),
          total_tokens: Type.Integer(),
          input_tokens_details: Type.Optional(
            Type.Object(
              { cached_tokens: Type.Optional(Type.Integer()) },
              { additionalProperties: true },
            ),
          ),
          output_tokens_details: Type.Optional(
            Type.Object(
              { reasoning_tokens: Type.Optional(Type.Integer()) },
              { additionalProperties: true },
            ),
          ),
        },
        { additionalProperties: true },
      ),
    ),
  },
  { additionalProperties: true },
);
export type ResponsesResponse = Static<typeof ResponsesResponseSchema>;

/** One streamed SSE event; `type` discriminates (e.g. response.output_text.delta). */
export interface ResponsesStreamEvent {
  type: string;
  delta?: string;
  response?: ResponsesResponse;
  [key: string]: unknown;
}

const validateRequest = TypeCompiler.Compile(ResponsesRequestSchema);
const validateResponse = TypeCompiler.Compile(ResponsesResponseSchema);

// ---------------------------------------------------------------- helpers

/** Concatenate all output_text parts from message items. */
export function getOutputText(response: ResponsesResponse): string {
  let text = "";
  for (const item of response.output) {
    if (item.type !== "message" || !item.content) continue;
    for (const part of item.content) {
      if (part.type === "output_text" && typeof part.text === "string") text += part.text;
    }
  }
  return text;
}

export interface FunctionCall {
  call_id: string;
  name: string;
  /** Raw JSON string as returned by the model; parse before use. */
  arguments: string;
}

/** Extract function_call items; malformed calls throw explicitly. */
export function getFunctionCalls(response: ResponsesResponse): FunctionCall[] {
  const calls: FunctionCall[] = [];
  for (const item of response.output) {
    if (item.type !== "function_call") continue;
    if (!item.call_id || !item.name || typeof item.arguments !== "string") {
      throw new MetaModelError(0, "Malformed function_call output item", item);
    }
    calls.push({ call_id: item.call_id, name: item.name, arguments: item.arguments });
  }
  return calls;
}

/**
 * Convert a response's output into input items for stateless replay.
 * Preserves reasoning items (with encrypted_content + summary), message
 * phase, function_call and web_search_call items verbatim. Reasoning
 * items without encrypted_content throw: a bare rs_ id replays as 400,
 * so request include:["reasoning.encrypted_content"] on the prior turn.
 */
export function toReplayItems(response: ResponsesResponse): InputItem[] {
  return response.output.map((item) => {
    if (item.type === "reasoning") {
      if (!item.encrypted_content) {
        throw new MetaModelError(
          0,
          "Reasoning item has no encrypted_content; request include:[\"reasoning.encrypted_content\"] to replay statelessly",
          item,
        );
      }
      return { ...item, summary: item.summary ?? [] } as InputItem;
    }
    return { ...item } as InputItem;
  });
}

// ---------------------------------------------------------------- options

export interface RespondOptions {
  model?: string;
  /** Standing instructions (developer-level), sent every turn. */
  instructions?: string;
  /** Continue from a prior response; server replays reasoning + history. */
  previous_response_id?: string;
  tools?: ResponsesTool[];
  tool_choice?: "auto" | "none" | "required" | { type: "function"; name: string };
  /** Responses-side output cap (Chat Completions uses max_completion_tokens). */
  max_output_tokens?: number;
  temperature?: number;
  top_p?: number;
  /** Convenience alias, sent as reasoning: { effort }. "none" throws (always reasons). */
  reasoning_effort?: ReasoningEffort | "none";
  reasoning?: { effort?: ReasoningEffort | "none"; summary?: string; [key: string]: unknown };
  /** Server-side storage; default true. Stateless replay pairs false + include. */
  store?: boolean;
  /** e.g. ["reasoning.encrypted_content"]. Cannot combine with previous_response_id. */
  include?: string[];
  /**
   * Convenience: stateless encrypted replay — sets store:false and
   * include:["reasoning.encrypted_content"] (explicit store/include win).
   */
  stateless?: boolean;
  /** Run asynchronously; ack has status "queued". Cannot combine with stream. */
  background?: boolean;
  /** Only "disabled" is accepted; "auto" returns 400. */
  truncation?: "disabled" | "auto";
  parallel_tool_calls?: boolean;
  metadata?: Record<string, string>;
  /** Structured output, e.g. jsonSchemaFormat("answer", schema). */
  text?: { format: JsonSchemaFormat | { type: "text" } };
  safety_identifier?: string;
  prompt_cache_key?: string;
  prompt_cache_retention?: "in_memory" | "24h";
  /** Escape hatch checked by the guard: anything unsupported throws. */
  [key: string]: unknown;
}

/** Chat-Completions-only or documented-unsupported parameters. */
const UNSUPPORTED: Record<string, string> = {
  messages: "Chat Completions parameter; use input",
  max_completion_tokens: "Chat Completions parameter; use max_output_tokens",
  max_tokens: "Chat Completions parameter; use max_output_tokens",
  response_format: "Chat Completions parameter; use text.format",
  stop: "not supported on reasoning models",
  logprobs: "not supported on reasoning models",
  top_logprobs: "requires logprobs, which is not supported",
  logit_bias: "unsupported on reasoning models",
  prediction: "unsupported on reasoning models",
  verbosity: "not implementable without model retraining",
  web_search_options: "use the web_search tool in tools instead",
  modalities: "not supported",
  audio: "no audio output",
  frequency_penalty: "not supported",
  presence_penalty: "not supported",
  stream_options: "Chat Completions option; no effect on Responses (usage always included)",
};

/** include values documented/accepted (mirrors OpenAI); unknown values 400. */
const KNOWN_INCLUDE = new Set([
  "reasoning.encrypted_content",
  "file_search_call.results",
  "message.input_image.image_url",
  "computer_call_output.output.image_url",
  "code_interpreter_call.outputs",
]);

function guardOptions(options: RespondOptions, stream = false): void {
  for (const key of Object.keys(options)) {
    if (options[key] === undefined) continue;
    if (key in UNSUPPORTED) throw new UnsupportedParameterError(key, UNSUPPORTED[key]);
  }
  if (options.n !== undefined && options.n !== 1) {
    throw new UnsupportedParameterError("n", "only n=1 is supported");
  }
  if (options.reasoning_effort === "none" || options.reasoning?.effort === "none") {
    throw new UnsupportedParameterError(
      "reasoning_effort",
      'reasoning models always reason; "none" returns HTTP 400',
    );
  }
  if (options.temperature !== undefined && options.top_p !== undefined) {
    throw new UnsupportedParameterError(
      "temperature+top_p",
      "adjust only one; defaults (1.0) perform best",
    );
  }
  if (options.top_p !== undefined && (options.top_p <= 0 || options.top_p > 1)) {
    throw new UnsupportedParameterError("top_p", "must satisfy 0 < top_p <= 1");
  }
  if (options.safety_identifier !== undefined && options.safety_identifier.length > 64) {
    throw new UnsupportedParameterError("safety_identifier", "max 64 characters; hash it first");
  }
  const choice = options.tool_choice;
  if (choice && typeof choice === "object") {
    const known = (options.tools ?? []).some(
      (t) => t.type === "function" && (t as FunctionTool).name === choice.name,
    );
    if (!known) {
      throw new UnsupportedParameterError(
        "tool_choice",
        `function "${choice.name}" is not in tools`,
      );
    }
  }
  const format = options.text?.format;
  if (format?.type === "json_schema" && (!format.name || !format.schema)) {
    throw new UnsupportedParameterError("text.format", "json_schema requires name and schema");
  }
  if (options.max_output_tokens !== undefined && options.max_output_tokens < 16) {
    throw new UnsupportedParameterError("max_output_tokens", "minimum is 16");
  }
  if (options.truncation !== undefined && options.truncation !== "disabled") {
    throw new UnsupportedParameterError(
      "truncation",
      'only "disabled" is accepted; "auto" returns HTTP 400 — compact history yourself',
    );
  }
  if (options.background && stream) {
    throw new UnsupportedParameterError(
      "background+stream",
      "cannot combine; retrieve the background response with stream instead",
    );
  }
  const include = options.include ?? [];
  for (const value of include) {
    if (value === "message.output_text.logprobs") {
      throw new UnsupportedParameterError(
        "include",
        "logprobs not supported on reasoning models (HTTP 400)",
      );
    }
    if (!KNOWN_INCLUDE.has(value)) {
      throw new UnsupportedParameterError("include", `unknown include value "${value}" (HTTP 400)`);
    }
  }
  if (include.length > 0 && options.previous_response_id) {
    throw new UnsupportedParameterError(
      "include+previous_response_id",
      "choose one context source: stateless encrypted replay or server-managed history (HTTP 400)",
    );
  }
  if (options.stateless && options.previous_response_id) {
    throw new UnsupportedParameterError(
      "stateless+previous_response_id",
      "stateless replay and server-managed history are mutually exclusive",
    );
  }
}

/**
 * Validate a hand-built input array against documented structure rules
 * (all HTTP 400 server-side): reasoning ordering/summary/encrypted_content,
 * function_call pairing + call_id length, commentary phase before calls.
 */
function guardInputItems(input: ResponsesInput, hasPreviousId: boolean): void {
  if (!Array.isArray(input)) return;
  const callIds = new Set<string>();
  for (const item of input) {
    if (item.type === "function_call" && item.call_id) callIds.add(item.call_id);
  }
  input.forEach((item, i) => {
    const next = input[i + 1];
    if (item.call_id !== undefined && (item.call_id.length < 1 || item.call_id.length > 64)) {
      throw new UnsupportedParameterError("call_id", "must be 1-64 characters");
    }
    if (item.type === "reasoning") {
      if (item.summary === undefined) {
        throw new UnsupportedParameterError(
          "input",
          "reasoning replay item requires a summary field (send [] if none)",
        );
      }
      if (!item.encrypted_content) {
        throw new UnsupportedParameterError(
          "input",
          "reasoning replay requires encrypted_content; a bare rs_ id returns HTTP 400",
        );
      }
      const okNext =
        next &&
        (next.type === "function_call" || next.role === "assistant");
      if (!okNext) {
        throw new UnsupportedParameterError(
          "input",
          "reasoning item must be followed by an assistant message or function_call before any user/system/developer message",
        );
      }
    }
    if (item.type === "function_call_output" && !hasPreviousId) {
      if (!item.call_id || !callIds.has(item.call_id)) {
        throw new UnsupportedParameterError(
          "call_id",
          "function_call_output.call_id must match a function_call in the same request",
        );
      }
    }
    if (
      item.role === "assistant" &&
      next?.type === "function_call" &&
      item.phase !== "commentary"
    ) {
      throw new UnsupportedParameterError(
        "phase",
        'assistant text before a function_call must be tagged phase:"commentary"',
      );
    }
    if (item.phase !== undefined && item.role !== undefined && item.role !== "assistant") {
      throw new UnsupportedParameterError("phase", "phase is only used on assistant messages");
    }
  });
}

// ---------------------------------------------------------------- agent loop

export interface AgentTool {
  definition: FunctionTool;
  execute: (args: Record<string, unknown>) => unknown | Promise<unknown>;
}

export interface AgentLoopOptions extends Omit<RespondOptions, "tools"> {
  tools: AgentTool[];
  /** Extra server-side tools passed through (e.g. webSearchTool()). */
  extraTools?: ResponsesTool[];
  /** Hard cap on model turns. Default 8; exceeding throws. */
  maxSteps?: number;
}

export interface AgentLoopResult {
  response: ResponsesResponse;
  outputText: string;
  /** Model turns actually used. */
  steps: number;
}

export class AgentLoopExceededError extends Error {
  readonly maxSteps: number;
  constructor(maxSteps: number) {
    super(`Agent loop exceeded maxSteps=${maxSteps} without a final answer`);
    this.name = "AgentLoopExceededError";
    this.maxSteps = maxSteps;
  }
}

// ---------------------------------------------------------------- client

export interface ResponsesClient {
  respond(input: ResponsesInput, options?: RespondOptions): Promise<ResponsesResponse>;
  respondStream(
    input: ResponsesInput,
    options?: RespondOptions,
  ): AsyncGenerator<ResponsesStreamEvent, void, unknown>;
  agentLoop(input: ResponsesInput, options: AgentLoopOptions): Promise<AgentLoopResult>;
  /** GET /responses/{id} — stored responses only (store:true). */
  retrieve(id: string): Promise<ResponsesResponse>;
  /**
   * GET /responses/{id}?stream=true — lifecycle events only (created →
   * terminal completed/failed/incomplete → [DONE]); no token deltas.
   * startingAfter resumes past a sequence_number.
   */
  retrieveStream(
    id: string,
    options?: { startingAfter?: number },
  ): AsyncGenerator<ResponsesStreamEvent, void, unknown>;
  /** POST /responses/{id}/cancel — races return current state; deleted → 404. */
  cancel(id: string): Promise<ResponsesResponse>;
  /** DELETE /responses/{id} — soft delete; repeat delete → 404 (not idempotent). */
  delete(id: string): Promise<unknown>;
  /** POST /responses/input_tokens — measure trimmed input before sending. */
  inputTokens(input: ResponsesInput, options?: RespondOptions): Promise<{ input_tokens: number }>;
}

const DEFAULT_BASE_URL = "https://api.meta.ai/v1";

export function createResponsesClient(clientOptions: ClientOptions = {}): ResponsesClient {
  const apiKey = clientOptions.apiKey ?? process.env.MODEL_API_KEY;
  if (!apiKey) {
    throw new Error("Meta Model API key missing: pass apiKey or set env MODEL_API_KEY");
  }
  const baseUrl = (clientOptions.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
  const defaultModel = clientOptions.model ?? DEFAULT_MODEL;
  const doFetch = clientOptions.fetch ?? fetch;
  const maxRetries = clientOptions.maxRetries ?? 3;
  const retryBaseMs = clientOptions.retryBaseMs ?? 500;
  const sleep =
    clientOptions.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  function buildRequest(
    input: ResponsesInput,
    options: RespondOptions,
    stream: boolean,
  ): ResponsesRequest {
    guardOptions(options, stream);
    if (
      (typeof input === "string" && input.length === 0) ||
      (Array.isArray(input) && input.length === 0)
    ) {
      throw new Error("input must be a non-empty string or array");
    }
    guardInputItems(input, Boolean(options.previous_response_id));
    const { n: _n, reasoning_effort, reasoning, stateless, ...rest } = options;
    const effort = reasoning?.effort ?? reasoning_effort;
    const request = {
      ...rest,
      model: options.model ?? defaultModel,
      input,
      ...(stateless
        ? {
            store: options.store ?? false,
            include: options.include ?? ["reasoning.encrypted_content"],
          }
        : {}),
      ...(effort !== undefined || reasoning?.summary !== undefined
        ? {
            reasoning: {
              ...reasoning,
              ...(effort !== undefined ? { effort: effort as ReasoningEffort } : {}),
            },
          }
        : {}),
      stream,
    } as ResponsesRequest;
    if (!validateRequest.Check(request)) {
      const first = [...validateRequest.Errors(request)][0];
      throw new Error(`Invalid responses request: ${first?.path} ${first?.message}`);
    }
    if (options.background) {
      const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
      if (bytes > 1_048_576) {
        throw new UnsupportedParameterError(
          "background",
          `request body ${bytes} bytes exceeds the 1 MiB background cap (HTTP 413); reference files by file_id`,
        );
      }
    }
    return request;
  }

  async function send(
    path: string,
    init: { method: string; body?: unknown } = { method: "POST" },
  ): Promise<Response> {
    let attempt = 0;
    for (;;) {
      const res = await doFetch(`${baseUrl}${path}`, {
        method: init.method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
      if (res.status !== 429 || attempt >= maxRetries) return res;
      const backoff = retryBaseMs * 2 ** attempt + Math.random() * retryBaseMs;
      attempt += 1;
      await sleep(backoff);
    }
  }

  async function* parseSse(res: Response): AsyncGenerator<ResponsesStreamEvent, void, unknown> {
    if (!res.body) throw new MetaModelError(0, "Streaming response has no body");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return;
        const event = JSON.parse(payload) as ResponsesStreamEvent;
        if (typeof event.type !== "string") {
          throw new MetaModelError(0, "Malformed stream event: missing type", event);
        }
        yield event;
      }
    }
    } finally {
      // Consumer break/return must not leave the connection hanging.
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }

  async function parseResponse(res: Response): Promise<ResponsesResponse> {
    if (!res.ok) await throwForStatus(res);
    const data: unknown = await res.json();
    if (!validateResponse.Check(data)) {
      const first = [...validateResponse.Errors(data)][0];
      throw new MetaModelError(
        0,
        `Malformed responses response: ${first?.path} ${first?.message}`,
        data,
      );
    }
    return data as ResponsesResponse;
  }

  async function throwForStatus(res: Response): Promise<never> {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = await res.text().catch(() => undefined);
    }
    const hint =
      res.status === 400
        ? "invalid parameter or malformed input structure; fix before retrying"
        : res.status === 429
          ? "rate limit exceeded after retries"
          : res.status === 504
            ? "gateway timeout; use respondStream for long generations"
            : res.status === 404
              ? "not found (deleted, or persistence briefly lagging a just-completed response — retry with short backoff)"
              : res.status === 413
                ? "payload too large (background body cap is 1 MiB; reference files by file_id)"
                : "request failed";
    throw new MetaModelError(res.status, `Meta Model API ${res.status}: ${hint}`, body);
  }

  const client: ResponsesClient = {
    async respond(input, options = {}) {
      return parseResponse(
        await send("/responses", { method: "POST", body: buildRequest(input, options, false) }),
      );
    },

    async *respondStream(input, options = {}) {
      const res = await send("/responses", {
        method: "POST",
        body: buildRequest(input, options, true),
      });
      if (!res.ok) await throwForStatus(res);
      yield* parseSse(res);
    },

    async retrieve(id) {
      if (!id) throw new Error("retrieve: id must be non-empty");
      return parseResponse(await send(`/responses/${encodeURIComponent(id)}`, { method: "GET" }));
    },

    async *retrieveStream(id, options = {}) {
      if (!id) throw new Error("retrieveStream: id must be non-empty");
      const qs = new URLSearchParams({ stream: "true" });
      if (options.startingAfter !== undefined) {
        qs.set("starting_after", String(options.startingAfter));
      }
      const res = await send(`/responses/${encodeURIComponent(id)}?${qs}`, { method: "GET" });
      if (!res.ok) await throwForStatus(res);
      yield* parseSse(res);
    },

    async cancel(id) {
      if (!id) throw new Error("cancel: id must be non-empty");
      return parseResponse(
        await send(`/responses/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} }),
      );
    },

    async delete(id) {
      if (!id) throw new Error("delete: id must be non-empty");
      const res = await send(`/responses/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) await throwForStatus(res);
      return res.json().catch(() => undefined);
    },

    async inputTokens(input, options = {}) {
      const { stream: _s, background: _b, ...request } = buildRequest(input, options, false);
      const res = await send("/responses/input_tokens", { method: "POST", body: request });
      if (!res.ok) await throwForStatus(res);
      const data = (await res.json()) as { input_tokens?: unknown };
      if (typeof data.input_tokens !== "number") {
        throw new MetaModelError(0, "Malformed input_tokens response", data);
      }
      return { input_tokens: data.input_tokens };
    },

    async agentLoop(input, options) {
      const { tools, extraTools = [], maxSteps = 8, ...respondOptions } = options;
      if (!Number.isInteger(maxSteps) || maxSteps < 1) {
        throw new Error("maxSteps must be a positive integer");
      }
      const byName = new Map(tools.map((t) => [t.definition.name, t]));
      if (byName.size !== tools.length) throw new Error("duplicate agent tool name");
      const definitions: ResponsesTool[] = [...tools.map((t) => t.definition), ...extraTools];

      // Two context modes: server-managed (previous_response_id) or
      // stateless encrypted replay (full history resent each turn).
      // instructions/tools/reasoning do NOT persist across
      // previous_response_id, so they are resent every turn either way.
      const stateless = Boolean(respondOptions.stateless);
      let history: InputItem[] =
        typeof input === "string" ? [{ role: "user", content: input }] : [...input];
      let currentInput: ResponsesInput = input;
      let previousId: string | undefined = respondOptions.previous_response_id as
        | string
        | undefined;
      for (let step = 1; step <= maxSteps; step += 1) {
        const response = await client.respond(stateless ? history : currentInput, {
          ...respondOptions,
          tools: definitions,
          previous_response_id: stateless ? undefined : previousId,
        });
        const calls = getFunctionCalls(response);
        if (calls.length === 0) {
          return { response, outputText: getOutputText(response), steps: step };
        }
        if (step === maxSteps) break;
        const outputs: InputItem[] = [];
        for (const call of calls) {
          const tool = byName.get(call.name);
          if (!tool) throw new Error(`Model called unknown tool "${call.name}"`);
          let args: Record<string, unknown>;
          try {
            args = JSON.parse(call.arguments) as Record<string, unknown>;
          } catch {
            throw new Error(
              `Tool "${call.name}" arguments are not valid JSON: ${call.arguments}`,
            );
          }
          const result = await tool.execute(args);
          if (result === undefined) {
            throw new Error(
              `Tool "${call.name}" execute returned undefined; ` +
                "return a string or JSON-serializable value (use null for no result)",
            );
          }
          outputs.push({
            type: "function_call_output",
            call_id: call.call_id,
            output: typeof result === "string" ? result : JSON.stringify(result),
          });
        }
        if (stateless) {
          history = [...history, ...toReplayItems(response), ...outputs];
        }
        currentInput = outputs;
        previousId = response.id;
      }
      throw new AgentLoopExceededError(maxSteps);
    },
  };
  return client;
}
