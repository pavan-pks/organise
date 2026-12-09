import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";
import { z } from "zod";

export type LLMRole = "mastermind" | "workhorse" | "critic";
export type LLMProvider = "groq" | "gemini";

export interface GroqLikeClient {
  chat: {
    completions: {
      create: (
        body: {
          model: string;
          messages: Array<{
            role: "system" | "user" | "assistant";
            content: string;
          }>;
          response_format?: { type: "json_object" };
          temperature?: number;
        },
        options?: { signal?: AbortSignal },
      ) => Promise<{
        choices: Array<{ message?: { content?: string | null } }>;
      }>;
    };
  };
}

export interface GeminiLikeClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: string;
      config?: {
        systemInstruction?: string;
        responseMimeType?: string;
        temperature?: number;
        abortSignal?: AbortSignal;
      };
    }) => Promise<{ text?: string }>;
  };
}

export interface CallStructuredLLMOptions<T> {
  role: LLMRole;
  preferProvider: LLMProvider;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  timeoutMs?: number;
  groqClient?: GroqLikeClient;
  geminiClient?: GeminiLikeClient;
  preTransformRaw?: (raw: unknown) => unknown;
  deterministicGenerator: () => T;
}

export interface StructuredLLMResult<T> {
  data: T;
  provider: LLMProvider | "deterministic-fallback";
  model: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  durationMs: number;
}

export function getModelForRoleAndProvider(
  role: LLMRole,
  provider: LLMProvider,
  isFallback: boolean,
): string {
  if (provider === "groq") {
    if (isFallback) {
      return process.env.GROQ_FALLBACK_MODEL?.trim() || "qwen/qwen3.8-27b";
    }
    if (role === "mastermind") {
      return process.env.GROQ_MASTERMIND_MODEL?.trim() || "qwen/qwen3.8-27b";
    }
    if (role === "critic") {
      return process.env.GROQ_CRITIC_MODEL?.trim() || "openai/gpt-oss-120b";
    }
    return process.env.GROQ_FALLBACK_MODEL?.trim() || "qwen/qwen3.8-27b";
  }

  if (isFallback) {
    return process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
  }
  if (role === "workhorse") {
    return process.env.GEMINI_WORKHORSE_MODEL?.trim() || "gemini-3.8-flash";
  }
  return process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
}

function extractBalancedJson(text: string): string | null {
  const firstObj = text.indexOf("{");
  const firstArr = text.indexOf("[");
  let startIdx = -1;
  if (firstObj !== -1 && firstArr !== -1) {
    startIdx = Math.min(firstObj, firstArr);
  } else {
    startIdx = firstObj !== -1 ? firstObj : firstArr;
  }

  if (startIdx === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      depth += 1;
    } else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }

  return null;
}

export function extractJsonString(rawText: string): string {
  let text = rawText.trim();

  // Strip <think>...</think> reasoning blocks first
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // Strip only outer leading/trailing markdown code fences so inner string backticks are preserved
  if (/^\s*```/i.test(text)) {
    text = text
      .replace(/^\s*```(?:json)?\s*\r?\n?/i, "")
      .replace(/\r?\n?```\s*$/, "")
      .trim();
  }

  // Extract balanced JSON object/array from first '{' or '[' to its matching closing brace/bracket
  const balanced = extractBalancedJson(text);
  if (balanced !== null) {
    return balanced;
  }

  return text;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const status =
      (error as { status?: number; statusCode?: number }).status ??
      (error as { statusCode?: number }).statusCode;
    return status ? `HTTP ${status}: ${error.message}` : error.message;
  }
  if (typeof error === "object" && error !== null) {
    const errObj = error as { status?: unknown; message?: unknown };
    if (errObj.status || errObj.message) {
      return `${errObj.status ? `HTTP ${String(errObj.status)}: ` : ""}${String(errObj.message ?? "Unknown error")}`;
    }
  }
  return String(error);
}

function isRetryableOrFallbackError(error: unknown): boolean {
  const retryableStatuses = new Set([401, 403, 404, 408, 429, 500, 502, 503, 504]);

  if (typeof error === "object" && error !== null) {
    const rec = error as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      message?: unknown;
      error?: {
        status?: unknown;
        statusCode?: unknown;
        code?: unknown;
        message?: unknown;
      };
    };

    const statusCandidates = [
      rec.status,
      rec.statusCode,
      rec.code,
      rec.error?.status,
      rec.error?.statusCode,
      rec.error?.code,
    ];
    for (const candidate of statusCandidates) {
      if (typeof candidate === "number" && retryableStatuses.has(candidate)) {
        return true;
      }
    }

    const msgText = [rec.message, rec.error?.message]
      .filter((m): m is string => typeof m === "string")
      .join(" ")
      .toLowerCase();

    if (
      msgText.includes("429") ||
      msgText.includes("502") ||
      msgText.includes("503") ||
      msgText.includes("404") ||
      msgText.includes("rate limit") ||
      msgText.includes("too many requests") ||
      msgText.includes("timeout") ||
      msgText.includes("timed out") ||
      msgText.includes("aborted") ||
      msgText.includes("network") ||
      msgText.includes("fetch failed") ||
      msgText.includes("missing") ||
      msgText.includes("empty response") ||
      msgText.includes("invalid json") ||
      msgText.includes("zod")
    ) {
      return true;
    }
  }
  return false;
}

async function invokeProvider<T>(params: {
  provider: LLMProvider;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  timeoutMs: number;
  groqClient?: GroqLikeClient;
  geminiClient?: GeminiLikeClient;
  preTransformRaw?: (raw: unknown) => unknown;
}): Promise<T> {
  const effectiveTimeoutMs = Math.max(1, params.timeoutMs);
  const signal = AbortSignal.timeout(effectiveTimeoutMs);

  const runProviderCall = async (): Promise<string | undefined> => {
    if (params.provider === "groq") {
      let client = params.groqClient;
      if (!client) {
        const apiKey = process.env.GROQ_API_KEY?.trim();
        if (!apiKey) {
          throw new Error("Missing GROQ_API_KEY environment variable");
        }
        client = new Groq({ apiKey }) as unknown as GroqLikeClient;
      }

      const response = await client.chat.completions.create(
        {
          model: params.model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        },
        { signal },
      );

      return response.choices[0]?.message?.content ?? undefined;
    }

    let client = params.geminiClient;
    if (!client) {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        throw new Error("Missing GEMINI_API_KEY environment variable");
      }
      client = new GoogleGenAI({ apiKey }) as unknown as GeminiLikeClient;
    }

    const response = await client.models.generateContent({
      model: params.model,
      contents: params.userPrompt,
      config: {
        systemInstruction: params.systemPrompt,
        responseMimeType: "application/json",
        temperature: 0.2,
        abortSignal: signal,
      },
    });

    return response.text;
  };

  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      reject(
        new Error(
          `${params.provider} request timed out after ${effectiveTimeoutMs}ms`,
        ),
      );
    }, effectiveTimeoutMs);
  });

  let rawText: string | undefined;
  try {
    rawText = await Promise.race([runProviderCall(), timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }

  if (!rawText || rawText.trim().length === 0) {
    throw new Error(`${params.provider} returned an empty response`);
  }

  const jsonCandidate = extractJsonString(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch (err) {
    throw new Error(
      `${params.provider} returned invalid JSON: ${describeError(err)}`,
    );
  }

  const transformed = params.preTransformRaw
    ? params.preTransformRaw(parsed)
    : parsed;

  const validated = params.schema.safeParse(transformed);
  if (!validated.success) {
    throw new Error(
      `${params.provider} Zod validation failed: ${validated.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }

  return validated.data;
}

export async function callStructuredLLM<T>(
  options: CallStructuredLLMOptions<T>,
): Promise<StructuredLLMResult<T>> {
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? 20_000;
  const primaryProvider = options.preferProvider;
  const secondaryProvider: LLMProvider =
    primaryProvider === "groq" ? "gemini" : "groq";

  const primaryModel = getModelForRoleAndProvider(
    options.role,
    primaryProvider,
    false,
  );

  let primaryErrorReason = "";
  try {
    const data = await invokeProvider({
      provider: primaryProvider,
      model: primaryModel,
      systemPrompt: options.systemPrompt,
      userPrompt: options.userPrompt,
      schema: options.schema,
      timeoutMs,
      groqClient: options.groqClient,
      geminiClient: options.geminiClient,
      preTransformRaw: options.preTransformRaw,
    });

    return {
      data,
      provider: primaryProvider,
      model: primaryModel,
      fallbackUsed: false,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    primaryErrorReason = `${primaryProvider} (${primaryModel}) failed: ${describeError(error)}`;
    if (!isRetryableOrFallbackError(error)) {
      throw error;
    }
  }

  // Secondary cross-provider fallback
  const secondaryModel = getModelForRoleAndProvider(
    options.role,
    secondaryProvider,
    true,
  );

  let secondaryErrorReason = "";
  try {
    const data = await invokeProvider({
      provider: secondaryProvider,
      model: secondaryModel,
      systemPrompt: options.systemPrompt,
      userPrompt: options.userPrompt,
      schema: options.schema,
      timeoutMs,
      groqClient: options.groqClient,
      geminiClient: options.geminiClient,
      preTransformRaw: options.preTransformRaw,
    });

    return {
      data,
      provider: secondaryProvider,
      model: secondaryModel,
      fallbackUsed: true,
      fallbackReason: primaryErrorReason,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    secondaryErrorReason = `${secondaryProvider} (${secondaryModel}) failed: ${describeError(error)}`;
  }

  if (process.env.DISABLE_DETERMINISTIC_FALLBACK === "true") {
    throw new Error(
      `Both LLM providers failed and deterministic fallback is disabled. ${primaryErrorReason} | ${secondaryErrorReason}`,
    );
  }

  const data = options.deterministicGenerator();
  return {
    data,
    provider: "deterministic-fallback",
    model: "local-synthesizer",
    fallbackUsed: true,
    fallbackReason: `${primaryErrorReason} | ${secondaryErrorReason}`,
    durationMs: Date.now() - startedAt,
  };
}
