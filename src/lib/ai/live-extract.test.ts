// Live smoke run of the real extraction against Gemini. Skipped unless LIVE_GEMINI=1:
//   LIVE_GEMINI=1 npx vitest run src/lib/ai/live-extract.test.ts
// Reads GEMINI_API_KEY and GEMINI_MODELS from .env.local (or the environment). Prints only which model
// answered, each attempt's outcome and how long it took: never the key, the chat or the model's output.
// LIVE_GEMINI_EACH=1 also calls every model on its own once (4 more calls per fixture). On the free tier (20 requests
// a day per model) that spends a fifth of a model's day on one run: leave it off on a recording day.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runExtraction, type AttemptLog } from "./extract";
import { geminiProviders, parseModelList } from "./gemini";
import { ExtractionResult } from "./schema";
import { tokenizedFixture } from "./__fixtures__/fixtureChat";
import { loadEnv } from "@/server/env";
import { parseDotEnv } from "@/lib/testing/dotenv";

const LIVE = process.env.LIVE_GEMINI === "1";

function localEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...process.env };
  const file = resolve(process.cwd(), ".env.local");
  if (!existsSync(file)) return out;
  // quotes and a leading `export` are stripped, so a quoted key is not sent with its quotes (it would read as http_400)
  const fromFile = parseDotEnv(readFileSync(file, "utf8"));
  for (const k of ["GEMINI_API_KEY", "GEMINI_MODELS"] as const) if (!out[k] && fromFile[k]) out[k] = fromFile[k];
  return out;
}

function settings() {
  const e = localEnv();
  const key = e.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY missing");
  // the app's own default list unless GEMINI_MODELS is set
  const models = parseModelList(e.GEMINI_MODELS ?? loadEnv({ ...stubRequired, GEMINI_API_KEY: "g" }).GEMINI_MODELS);
  return { key, models };
}
const stubRequired = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abcd1234.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "a",
  SUPABASE_SERVICE_ROLE_KEY: "s",
  SUPABASE_DB_URL: "postgresql://u:p@host:6543/postgres",
};

const FIXTURES = [
  { name: "android-in.txt" as const, country: "in" as const, receipt: { amount: "49999", currency: "INR" } },
  { name: "android-id.txt" as const, country: "id" as const, receipt: { amount: "2500000", currency: "IDR" } },
];

describe.skipIf(!LIVE)("live Gemini extraction (LIVE_GEMINI=1)", () => {
  for (const f of FIXTURES) {
    it(`${f.name}: the provider chain answers with a model`, { timeout: 60_000 }, async () => {
      const { key, models } = settings();
      const { chat } = tokenizedFixture(f.name);
      const attempts: AttemptLog[] = [];
      const t0 = Date.now();
      const { result, model } = await runExtraction({ country: f.country, chat, receipt: f.receipt }, geminiProviders(key, models), {
        log: (l) => attempts.push(l),
      });
      const ms = Date.now() - t0;
      process.stdout.write(`${JSON.stringify({ fixture: f.name, answeredBy: model, provider: result.provider, totalMs: ms, attempts })}\n`);
      expect(ExtractionResult.safeParse(result).success).toBe(true);
      expect(result.provider).toBe("gemini");
    });
  }

  it.skipIf(process.env.LIVE_GEMINI_EACH !== "1")("each model on its own", { timeout: 180_000 }, async () => {
    const { key, models } = settings();
    for (const f of FIXTURES) {
      const { chat } = tokenizedFixture(f.name);
      for (const m of models) {
        const attempts: AttemptLog[] = [];
        await runExtraction({ country: f.country, chat, receipt: f.receipt }, geminiProviders(key, [m]), { log: (l) => attempts.push(l) });
        process.stdout.write(`${JSON.stringify({ fixture: f.name, model: m, attempt: attempts.find((a) => a.provider === "gemini") })}\n`);
      }
    }
  });
});
