import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  callStructuredLLM,
  type GeminiLikeClient,
  type GroqLikeClient,
} from "@/lib/llm";

const TestSchema = z.object({
  summary: z.string().min(1),
  count: z.number().int().nonnegative(),
});

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

function makeHttpError(status: number, message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

describe("hybrid LLM wrapper & 429 fallback", () => {
  it("uses primary Groq directly without invoking Gemini when Groq succeeds", async () => {
    const groqCreate = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({ summary: "Groq strategy ready", count: 3 }),
          },
        },
      ],
    });
    const geminiGen = vi.fn();

    const groqClient: GroqLikeClient = {
      chat: { completions: { create: groqCreate } },
    };
    const geminiClient: GeminiLikeClient = {
      models: { generateContent: geminiGen },
    };

    const result = await callStructuredLLM({
      role: "mastermind",
      preferProvider: "groq",
      systemPrompt: "System",
      userPrompt: "User",
      schema: TestSchema,
      groqClient,
      geminiClient,
      deterministicGenerator: () => ({ summary: "fallback", count: 0 }),
    });

    expect(result.provider).toBe("groq");
    expect(result.fallbackUsed).toBe(false);
    expect(result.data).toEqual({ summary: "Groq strategy ready", count: 3 });
    expect(groqCreate).toHaveBeenCalledTimes(1);
    expect(geminiGen).not.toHaveBeenCalled();
  });

  it("falls back from primary Groq (HTTP 429) to Gemini and sets fallbackUsed: true", async () => {
    const groqCreate = vi
      .fn()
      .mockRejectedValue(makeHttpError(429, "Rate limit exceeded"));
    const geminiGen = vi.fn().mockResolvedValue({
      text: '```json\n{"summary":"Gemini rescued 429","count":4}\n```',
    });

    const result = await callStructuredLLM({
      role: "mastermind",
      preferProvider: "groq",
      systemPrompt: "System",
      userPrompt: "User",
      schema: TestSchema,
      groqClient: { chat: { completions: { create: groqCreate } } },
      geminiClient: { models: { generateContent: geminiGen } },
      deterministicGenerator: () => ({ summary: "deterministic", count: 0 }),
    });

    expect(result.provider).toBe("gemini");
    expect(result.fallbackUsed).toBe(true);
    expect(result.fallbackReason).toContain("429");
    expect(result.data).toEqual({ summary: "Gemini rescued 429", count: 4 });
    expect(groqCreate).toHaveBeenCalledTimes(1);
    expect(geminiGen).toHaveBeenCalledTimes(1);
  });

  it("falls back from primary Gemini (HTTP 429) to Groq and sets fallbackUsed: true", async () => {
    const geminiGen = vi
      .fn()
      .mockRejectedValue(makeHttpError(429, "Resource exhausted"));
    const groqCreate = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: "<think>reasoning</think>{\"summary\":\"Groq rescued Gemini\",\"count\":7}",
          },
        },
      ],
    });

    const result = await callStructuredLLM({
      role: "workhorse",
      preferProvider: "gemini",
      systemPrompt: "System",
      userPrompt: "User",
      schema: TestSchema,
      groqClient: { chat: { completions: { create: groqCreate } } },
      geminiClient: { models: { generateContent: geminiGen } },
      deterministicGenerator: () => ({ summary: "deterministic", count: 0 }),
    });

    expect(result.provider).toBe("groq");
    expect(result.fallbackUsed).toBe(true);
    expect(result.fallbackReason).toContain("429");
    expect(result.data).toEqual({ summary: "Groq rescued Gemini", count: 7 });
    expect(geminiGen).toHaveBeenCalledTimes(1);
    expect(groqCreate).toHaveBeenCalledTimes(1);
  });

  it("invokes deterministic synthesizer when both providers fail or keys are missing", async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const deterministicGenerator = vi.fn(() => ({
      summary: "Synthesized locally",
      count: 1,
    }));

    const result = await callStructuredLLM({
      role: "critic",
      preferProvider: "groq",
      systemPrompt: "System",
      userPrompt: "User",
      schema: TestSchema,
      deterministicGenerator,
    });

    expect(result.provider).toBe("deterministic-fallback");
    expect(result.model).toBe("local-synthesizer");
    expect(result.fallbackUsed).toBe(true);
    expect(result.data).toEqual({ summary: "Synthesized locally", count: 1 });
    expect(deterministicGenerator).toHaveBeenCalledTimes(1);
  });

  it("throws when both providers fail and DISABLE_DETERMINISTIC_FALLBACK === 'true'", async () => {
    process.env.DISABLE_DETERMINISTIC_FALLBACK = "true";

    const groqCreate = vi
      .fn()
      .mockRejectedValue(makeHttpError(429, "Groq rate limited"));
    const geminiGen = vi
      .fn()
      .mockRejectedValue(makeHttpError(503, "Gemini unavailable"));
    const deterministicGenerator = vi.fn(() => ({
      summary: "Should not run",
      count: 0,
    }));

    await expect(
      callStructuredLLM({
        role: "mastermind",
        preferProvider: "groq",
        systemPrompt: "System",
        userPrompt: "User",
        schema: TestSchema,
        groqClient: { chat: { completions: { create: groqCreate } } },
        geminiClient: { models: { generateContent: geminiGen } },
        deterministicGenerator,
      }),
    ).rejects.toThrow(/deterministic fallback is disabled/i);

    expect(deterministicGenerator).not.toHaveBeenCalled();
  });
});
