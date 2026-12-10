import { afterEach, describe, expect, it, vi } from "vitest";
import { ThinkingLevel } from "@google/genai";
import { geminiProviders, parseModelList } from "./gemini";
import { DEFAULTS } from "./extract";
import { GEMINI_RESPONSE_SCHEMA } from "./schema";
import { loadEnv } from "@/server/env";

describe("gemini providers", () => {
  it("asks for structured JSON with minimal thinking and no SDK retries", async () => {
    const calls: Array<{ model: string; config: Record<string, unknown> }> = [];
    const client = {
      models: {
        generateContent: async (req: { model: string; config: Record<string, unknown> }) => {
          calls.push(req);
          return { text: "{}" };
        },
      },
    } as unknown as Parameters<typeof geminiProviders>[2];
    const [a, b] = geminiProviders("k", ["m-1", "m-2"], client);
    expect([a.model, b.model]).toEqual(["m-1", "m-2"]);
    await a.generate({ system: "s", user: "u" }, new AbortController().signal);
    const { config } = calls[0];
    expect(config.responseMimeType).toBe("application/json");
    expect(config.responseJsonSchema).toBe(GEMINI_RESPONSE_SCHEMA);
    expect(config.thinkingConfig).toEqual({ thinkingLevel: ThinkingLevel.MINIMAL });
    expect(config.httpOptions).toMatchObject({ timeout: DEFAULTS.timeoutMs, retryOptions: { attempts: 1 } });
  });

  it("does not ask the model for the suspect kind (derived from the token server-side)", () => {
    const suspect = GEMINI_RESPONSE_SCHEMA.properties.suspects.items;
    expect(Object.keys(suspect.properties)).toEqual(["token", "sourceIds"]);
  });

  it("defaults to the four models that answered live on 2026-12-08, in order", () => {
    const env = loadEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://abcd1234.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "a",
      SUPABASE_SERVICE_ROLE_KEY: "s",
      SUPABASE_DB_URL: "postgresql://u:p@host:6543/postgres",
      GEMINI_API_KEY: "g",
    });
    // U6 fix round 1: 3.1-flash-lite, the fastest to answer on the observed runs, second (the hedge partner)
    expect(parseModelList(env.GEMINI_MODELS)).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-3.6-flash"]);
  });

  // U6 item 1: the SDK sends httpOptions.timeout to Gemini as X-Server-Timeout (seconds), and Gemini answers 504
  // DEADLINE_EXCEEDED up to 1.7 s before it. That deadline is the one runExtraction gives a call. Fix round 1: no
  // model was seen answering after 8.6 s (a model that hung at 9 s hung at 14 s too), so the deadline is the slowest
  // healthy answer plus that early cut and a little margin, not more: a longer one only delays the next model.
  describe("the deadline Gemini is given", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("is the call's own timeout: 11 to 12 s", async () => {
      const seen: Headers[] = [];
      vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
        seen.push(new Headers(init.headers));
        return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "{}" }] } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      });
      const [p] = geminiProviders("test-key", ["m-1"]);
      await p.generate({ system: "s", user: "u" }, new AbortController().signal);
      expect(seen).toHaveLength(1);
      const sent = Number(seen[0].get("x-server-timeout"));
      expect(sent * 1000).toBe(DEFAULTS.timeoutMs);
      expect(sent).toBeGreaterThanOrEqual(11);
      expect(sent).toBeLessThanOrEqual(12);
    });
  });
});
