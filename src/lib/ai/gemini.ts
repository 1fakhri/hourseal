import "server-only";
// Gemini providers (one per model in GEMINI_MODELS, tried in order) with structured JSON output.
// The SDK's own retries are off: a 429 or 503 should move on to the next model, not wait.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { DEFAULTS, type Provider } from "./extract";
import { GEMINI_RESPONSE_SCHEMA } from "./schema";

/** One deadline for a call: runExtraction's own timeout and the X-Server-Timeout the SDK sends Gemini (U6 item 1). */
export const PROVIDER_TIMEOUT_MS = DEFAULTS.timeoutMs;

export function parseModelList(list: string): string[] {
  return [...new Set(list.split(",").map((s) => s.trim()).filter(Boolean))];
}

export function geminiProviders(apiKey: string, models: string[], client?: Pick<GoogleGenAI, "models">): Provider[] {
  const httpOptions = { timeout: PROVIDER_TIMEOUT_MS, retryOptions: { attempts: 1 } };
  const ai = client ?? new GoogleGenAI({ apiKey, httpOptions });
  return models.map((model) => ({
    name: "gemini" as const,
    model,
    async generate(prompt, signal) {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt.user }] }],
        config: {
          systemInstruction: prompt.system,
          responseMimeType: "application/json",
          responseJsonSchema: GEMINI_RESPONSE_SCHEMA,
          temperature: 0.1,
          maxOutputTokens: 8192,
          // Minimum thinking: extraction needs none, and it costs latency. The default models accept
          // MINIMAL (checked live 2026-12-08; gemini-3.7-flash, 3.8-flash and 4-hydrogen answer 400 to it);
          // gemini-3.5-flash-lite rejects thinkingBudget: 0.
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          abortSignal: signal,
          httpOptions,
        },
      });
      const text = res.text;
      if (!text) throw new Error("empty response");
      return text;
    },
  }));
}
