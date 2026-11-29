import "server-only";
// Groq provider (JSON mode). Only constructed when GROQ_API_KEY is set; skipped otherwise.
import Groq from "groq-sdk";
import type { Provider } from "./extract";
import { PROVIDER_TIMEOUT_MS } from "./gemini";
import { GEMINI_RESPONSE_SCHEMA } from "./schema";

export const GROQ_MODEL = "openai/gpt-oss-20b";

export function groqProvider(apiKey: string): Provider {
  const groq = new Groq({ apiKey, maxRetries: 0, timeout: PROVIDER_TIMEOUT_MS });
  // JSON mode does not take a schema, so the schema goes into the instructions (output is still
  // validated with zod afterwards, like every provider's).
  const schemaNote = `\n\nReturn one JSON object matching this JSON Schema:\n${JSON.stringify(GEMINI_RESPONSE_SCHEMA)}`;
  return {
    name: "groq",
    model: GROQ_MODEL,
    async generate(prompt, signal) {
      const res = await groq.chat.completions.create(
        {
          model: GROQ_MODEL,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: prompt.system + schemaNote },
            { role: "user", content: prompt.user },
          ],
        },
        { signal },
      );
      const text = res.choices[0]?.message?.content;
      if (!text) throw new Error("empty response");
      return text;
    },
  };
}
