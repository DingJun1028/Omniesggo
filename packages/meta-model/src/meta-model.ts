/**
 * JunAiKey · Meta Model API Chat Completions client
 *
 * OpenAI-compatible endpoint: https://api.meta.ai/v1
 * Models: muse-spark-1.3 (default), Muse Wonder, Muse Ember — reasoning
 * models that always reason (reasoning_effort "none" returns HTTP 400).
 *
 * Design rules (per JunAiKey preferences):
 * - Native fetch, no OpenAI SDK dependency; fetch is injectable for tests.
 * - Explicit failure: unsupported parameters throw before sending,
 *   never silently dropped or defaulted.
 * - API key comes from options or env MODEL_API_KEY only; never logged.
 * - Responses validated with TypeBox AOT (no Zod).
 */
import { Type, type Static } from "@sinclair/typebox";
import { TypeCompiler } from "@sinclair/typebox/compiler";
import { Value } from "@sinclair/typebox/value";

// ---------------------------------------------------------------- schemas

export const RoleSchema = Type.Union([
  Type.Literal("developer"),
  Type.Literal("system"),
  Type.Literal("user"),
  Type.Literal("assistant"),
  Type.Literal("tool"),
]);
export type Role = Static<typeof RoleSchema>;

export const MessageSchema = Type.Object(
  {
    role: RoleSchema,
    content: Type.Union([Type.String(), Type.Null()]),
    tool_call_id: Type.Optional(Type.String()),
    tool_calls: Type.Optional(Type.Array(Type.Unknown())),
  },
  { additionalProperties: true },
);
export type Message = Static<typeof MessageSchema>;

export const ReasoningEffortSchema = Type.Union([
  Type.Literal("minimal"),
  Type.Literal("low"),
  Type.Literal("medium"),
  Type.Literal("high"),
  Type.Literal("xhigh"),
  Type.Literal("max"),
]);
export type ReasoningEffort = Static<typeof ReasoningEffortSchema>;

export const ChatRequestSchema = Type.Object({
  model: Type.String(),
  messages: Type.Array(MessageSchema, { minItems: 1 }),
  temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
  top_p: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 1 })),
  max_completion_tokens: Type.Optional(Type.Integer({ minimum: 1 })),
  stream: Type.Optional(Type.Boolean()),
  reasoning_effort: Type.Optional(ReasoningEffortSchema),
  seed: Type.Optional(Type.Integer()),
  prompt_cache_retention: Type.Optional(
    Type.Union([Type.Literal("in_memory"), Type.Literal("24h")]),
  ),
  safety_identifier: Type.Optional(Type.String({ maxLength: 64 })),
  prompt_cache_key: Type.Optional(Type.String()),
});
export type ChatRequest = Static<typeof ChatRequestSchema>;

export const ChatResponseSchema = Type.Object(
  {
    id: Type.String(),
    object: Type.Literal("chat.completion"),
    created: Type.Number(),
    model: Type.String(),
    choices: Type.Array(
      Type.Object(
        {
          index: Type.Integer(),
          message: Type.Object(
            { role: Type.Literal("assistant"), content: Type.Union([Type.String(), Type.Null()]) },
            { additionalProperties: true },
          ),
          finish_reason: Type.Union([Type.String(), Type.Null()]),
        },
        { additionalProperties: true },
      ),
      { minItems: 1 },
    ),
    usage: Type.Optional(
      Type.Object(
        {
          prompt_tokens: Type.Integer(),
          completion_tokens: Type.Integer(),
          total_tokens: Type.Integer(),
        },
        { additionalProperties: true },
      ),
    ),
  },
  { additionalProperties: true },
);
export type ChatResponse = Static<typeof ChatResponseSchema>;

const validateRequest = TypeCompiler.Compile(ChatRequestSchema);
const validateResponse = TypeCompiler.Compile(ChatResponseSchema);

// ---------------------------------------------------------------- errors

export class MetaModelError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "MetaModelError";
    this.status = status;
    this.body = body;
  }
}

/** Thrown locally, before any request, for parameters the API rejects. */
export class UnsupportedParameterError extends Error {
  constructor(param: string, reason: string) {
    super(`Unsupported parameter "${param}": ${reason}`);
    this.name = "UnsupportedParameterError";
  }
}

// ---------------------------------------------------------------- options

export interface ChatOptions {
  model?: string;
  temperature?: number;
  top_p?: number;
  /** Shares the context budget with input tokens; do not set to full window. */
  max_completion_tokens?: number;
  reasoning_effort?: ReasoningEffort | "none";
  seed?: number;
  prompt_cache_retention?: "in_memory" | "24h";
  /** Stable, privacy-preserving end-user id (hash it first), max 64 chars. */
  safety_identifier?: string;
  prompt_cache_key?: string;
  /** Escape hatch checked by the guard: anything unsupported throws. */
  [key: string]: unknown;
}

export interface ClientOptions {
  /** Falls back to process.env.MODEL_API_KEY. Required one way or the other. */
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  fetch?: typeof fetch;
  /** 429 retries with exponential backoff + jitter. Default 3. */
  maxRetries?: number;
  /** Base backoff in ms. Default 500. Injectable for tests. */
  retryBaseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_BASE_URL = "https://api.meta.ai/v1";
export const DEFAULT_MODEL = "muse-spark-1.3";

/** Parameters documented as unsupported on Chat Completions (HTTP 400). */
const UNSUPPORTED: Record<string, string> = {
  stop: "not supported on reasoning models",
  logprobs: "not supported on reasoning models",
  top_logprobs: "requires logprobs, which is not supported",
  logit_bias: "unsupported on reasoning models",
  prediction: "unsupported on reasoning models",
  verbosity: "not implementable without model retraining",
  web_search_options: "search grounding needs the Responses API",
  modalities: "not supported",
  audio: "no audio output",
  frequency_penalty: "not supported",
  presence_penalty: "not supported",
  max_output_tokens: "Responses API parameter; use max_completion_tokens",
  "text.format": "Responses API parameter; use response_format",
};

function guardOptions(options: ChatOptions): void {
  for (const key of Object.keys(options)) {
    if (options[key] === undefined) continue;
    if (key in UNSUPPORTED) throw new UnsupportedParameterError(key, UNSUPPORTED[key]);
  }
  if (options.n !== undefined && options.n !== 1) {
    throw new UnsupportedParameterError("n", "only n=1 is supported");
  }
  if (options.reasoning_effort === "none") {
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
}

// ---------------------------------------------------------------- client

export interface MetaModelClient {
  chat(messages: Message[], options?: ChatOptions): Promise<ChatResponse>;
  chatStream(messages: Message[], options?: ChatOptions): AsyncGenerator<string, void, unknown>;
}

export function createMetaModelClient(clientOptions: ClientOptions = {}): MetaModelClient {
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

  function buildRequest(messages: Message[], options: ChatOptions, stream: boolean): ChatRequest {
    guardOptions(options);
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new Error("messages must be a non-empty array");
    }
    const { n: _n, ...rest } = options;
    const request: ChatRequest = {
      ...rest,
      model: options.model ?? defaultModel,
      messages: Value.Clean(MessageSchema, messages) as Message[],
      stream,
    } as ChatRequest;
    if (!validateRequest.Check(request)) {
      const first = [...validateRequest.Errors(request)][0];
      throw new Error(`Invalid chat request: ${first?.path} ${first?.message}`);
    }
    return request;
  }

  async function send(request: ChatRequest): Promise<Response> {
    let attempt = 0;
    for (;;) {
      const res = await doFetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(request),
      });
      if (res.status !== 429 || attempt >= maxRetries) return res;
      const backoff = retryBaseMs * 2 ** attempt + Math.random() * retryBaseMs;
      attempt += 1;
      await sleep(backoff);
    }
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
        ? "invalid parameter or malformed conversation structure; fix before retrying"
        : res.status === 429
          ? "rate limit exceeded after retries"
          : res.status === 504
            ? "gateway timeout; use chatStream for long generations"
            : "request failed";
    throw new MetaModelError(res.status, `Meta Model API ${res.status}: ${hint}`, body);
  }

  return {
    async chat(messages, options = {}) {
      const res = await send(buildRequest(messages, options, false));
      if (!res.ok) await throwForStatus(res);
      const data: unknown = await res.json();
      if (!validateResponse.Check(data)) {
        const first = [...validateResponse.Errors(data)][0];
        throw new MetaModelError(0, `Malformed chat response: ${first?.path} ${first?.message}`, data);
      }
      return data as ChatResponse;
    },

    async *chatStream(messages, options = {}) {
      const res = await send(buildRequest(messages, options, true));
      if (!res.ok) await throwForStatus(res);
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
          const chunk = JSON.parse(payload) as {
            choices?: { delta?: { content?: string } }[];
          };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        }
      }
      } finally {
        // Consumer break/return must not leave the connection hanging.
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    },
  };
}

// ------------------------------------------------------------- conversation

export interface ConversationOptions {
  /** Standing instructions; sent as a developer message, always retained. */
  developer?: string;
  /** Max non-developer messages kept (sliding window, pairs trimmed). */
  maxMessages?: number;
  /**
   * Optional summarization hook: called with messages about to be trimmed;
   * return a summary string to keep as one assistant message, or null to drop.
   */
  summarize?: (trimmed: Message[]) => Promise<string | null>;
}

/**
 * Multi-turn helper. The API is stateless, so the full history is sent each
 * turn; this class owns the array, keeps the developer message pinned, and
 * trims oldest user/assistant pairs past the window.
 */
export class Conversation {
  readonly #client: MetaModelClient;
  readonly #developer?: Message;
  readonly #maxMessages: number;
  readonly #summarize?: ConversationOptions["summarize"];
  #history: Message[] = [];

  constructor(client: MetaModelClient, options: ConversationOptions = {}) {
    this.#client = client;
    this.#developer = options.developer
      ? { role: "developer", content: options.developer }
      : undefined;
    this.#maxMessages = options.maxMessages ?? 40;
    this.#summarize = options.summarize;
  }

  get messages(): Message[] {
    return [...(this.#developer ? [this.#developer] : []), ...this.#history];
  }

  append(message: Message): void {
    this.#history.push(message);
  }

  async #trim(): Promise<void> {
    if (this.#history.length <= this.#maxMessages) return;
    const excess = this.#history.length - this.#maxMessages;
    // Trim by tool-call group: an assistant tool_calls message and all its
    // tool results leave together. Extend the cut past any tool messages
    // that would otherwise be orphaned at the head of the kept history
    // (the API rejects tool results without their assistant tool_calls).
    let cut = excess % 2 === 0 ? excess : excess + 1;
    while (cut < this.#history.length && this.#history[cut].role === "tool") cut += 1;
    const trimmed = this.#history.splice(0, Math.min(cut, this.#history.length));
    if (this.#summarize && trimmed.length > 0) {
      const summary = await this.#summarize(trimmed);
      if (summary) this.#history.unshift({ role: "assistant", content: summary });
    }
  }

  async send(userContent: string, options: ChatOptions = {}): Promise<string> {
    this.append({ role: "user", content: userContent });
    await this.#trim();
    const res = await this.#client.chat(this.messages, options);
    const reply = res.choices[0].message.content ?? "";
    this.append({ role: "assistant", content: reply });
    return reply;
  }

  async *sendStream(userContent: string, options: ChatOptions = {}): AsyncGenerator<string> {
    this.append({ role: "user", content: userContent });
    await this.#trim();
    let reply = "";
    for await (const delta of this.#client.chatStream(this.messages, options)) {
      reply += delta;
      yield delta;
    }
    this.append({ role: "assistant", content: reply });
  }
}
