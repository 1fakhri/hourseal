import { describe, expect, it } from "vitest";
import { ThinkingLevel } from "@google/genai";
import { geminiProviders, parseModelList } from "./gemini";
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
    expect(config.httpOptions).toMatchObject({ timeout: 10_000, retryOptions: { attempts: 1 } });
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
    expect(parseModelList(env.GEMINI_MODELS)).toEqual(["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite"]);
  });
});
