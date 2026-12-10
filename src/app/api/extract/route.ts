import { env } from "@/server/env";
import { createExtractHandler } from "@/server/extractHandler";
import { guarded } from "@/server/limits";
import { getCaseOwnerForSession } from "@/server/session";
import { geminiProviders, parseModelList } from "@/lib/ai/gemini";
import { groqProvider } from "@/lib/ai/groq";
import type { Provider } from "@/lib/ai/extract";

// New providers start only within the 20 s budget, each call times out at 12 s, then rules: under
// 32 s, plus the session, limiter and body read. Vercel Hobby with Fluid compute allows up to 300 s.
export const maxDuration = 40;

let providers: Provider[] | undefined;

export const POST = createExtractHandler({
  getCaseOwnerForSession,
  guarded,
  // Built on first use: env is read at request time, never at build time. Groq only with a key.
  providers: () =>
    (providers ??= [
      ...geminiProviders(env.GEMINI_API_KEY, parseModelList(env.GEMINI_MODELS)),
      ...(env.GROQ_API_KEY ? [groqProvider(env.GROQ_API_KEY)] : []),
    ]),
});
