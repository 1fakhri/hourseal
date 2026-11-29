import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { loadEnv, ENV_PLACEHOLDERS } from "./env";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abcd1234.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-real-value",
  SUPABASE_SERVICE_ROLE_KEY: "service-real-value",
  SUPABASE_DB_URL: "postgresql://u:p@host:6543/postgres",
  GEMINI_API_KEY: "real-gemini-value",
};

describe("loadEnv", () => {
  it("rejects a missing GEMINI_API_KEY", () => {
    const { GEMINI_API_KEY: _omit, ...rest } = valid;
    void _omit;
    expect(() => loadEnv(rest)).toThrow(/GEMINI_API_KEY/);
  });

  it("rejects an empty value", () => {
    expect(() => loadEnv({ ...valid, GEMINI_API_KEY: "" })).toThrow(/GEMINI_API_KEY/);
  });

  it("rejects a value equal to .env.example", () => {
    expect(() =>
      loadEnv({ ...valid, GEMINI_API_KEY: ENV_PLACEHOLDERS.GEMINI_API_KEY }),
    ).toThrow(/GEMINI_API_KEY/);
  });

  it("accepts a full valid env and applies defaults", () => {
    const env = loadEnv(valid);
    expect(env.GEMINI_API_KEY).toBe("real-gemini-value");
    expect(env.GEMINI_MODELS).toBe("gemini-3.5-flash-lite,gemini-4-hydrogen,gemini-3.1-flash-lite");
    expect(env.TSA_PRIMARY).toBe("https://freetsa.org/tsr");
    expect(env.TSA_FALLBACK).toBe("http://timestamp.digicert.com");
    expect(env.GROQ_API_KEY).toBeUndefined();
  });

  it("treats a placeholder GROQ_API_KEY as an error when set", () => {
    expect(() => loadEnv({ ...valid, GROQ_API_KEY: ENV_PLACEHOLDERS.GROQ_API_KEY })).toThrow(/GROQ_API_KEY/);
  });

  it("keeps the placeholder constants in sync with .env.example", () => {
    const text = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
    for (const [k, v] of Object.entries(ENV_PLACEHOLDERS)) {
      expect(text).toContain(`${k}=${v}`);
    }
  });
});

describe("instrumentation register()", () => {
  it("throws at boot on a bad env and passes on a good one", async () => {
    const { register } = await import("../instrumentation");
    const saved = { ...process.env };
    try {
      vi.stubEnv("NEXT_RUNTIME", "nodejs");
      vi.stubEnv("GEMINI_API_KEY", "");
      expect(() => register()).toThrow(/GEMINI_API_KEY/);
      for (const [k, v] of Object.entries(valid)) vi.stubEnv(k, v);
      expect(() => register()).not.toThrow();
    } finally {
      vi.unstubAllEnvs();
      Object.assign(process.env, saved);
    }
  });
});
