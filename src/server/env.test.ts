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
    expect(env.GEMINI_MODELS).toBe("gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.6-flash,gemini-3.1-flash-lite");
    // FreeTSA has refused every request since 6 Dec 2026 ("Error during serial number generation."): DigiCert leads
    expect(env.TSA_PRIMARY).toBe("http://timestamp.digicert.com");
    expect(env.TSA_FALLBACK).toBe("https://freetsa.org/tsr");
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

describe("placeholder detection (L5)", () => {
  it("rejects a value that equals, starts with, or contains the .env.example text, even trimmed or quoted", () => {
    const ph = ENV_PLACEHOLDERS.GEMINI_API_KEY;
    for (const bad of [`${ph} `, `"${ph}"`, `'${ph}'`, `${ph}-2`, `abc${ph}def`, ph.toUpperCase()]) {
      expect(() => loadEnv({ ...valid, GEMINI_API_KEY: bad }), bad).toThrow(/GEMINI_API_KEY/);
    }
  });

  it("rejects the .env.example DB URL with only the password filled in", () => {
    const url = ENV_PLACEHOLDERS.SUPABASE_DB_URL.replace("your-db-password", "s3cretPw");
    expect(() => loadEnv({ ...valid, SUPABASE_DB_URL: url })).toThrow(/SUPABASE_DB_URL/);
  });

  it("accepts a real DB password or key that merely contains test or xxx", () => {
    const url = "postgresql://postgres.abcd1234:pwtestxxx9Z@aws-0-eu.pooler.supabase.com:6543/postgres";
    expect(() => loadEnv({ ...valid, SUPABASE_DB_URL: url, GEMINI_API_KEY: "AIzaTestxxxQ9-real" })).not.toThrow();
  });

  it("returns cleaned values (unquoted, trimmed)", () => {
    const e = loadEnv({ ...valid, GEMINI_API_KEY: ' "real-gemini-value" ', GROQ_API_KEY: "'groq-real-1' " });
    expect(e.GEMINI_API_KEY).toBe("real-gemini-value");
    expect(e.GROQ_API_KEY).toBe("groq-real-1");
    expect(e.NEXT_PUBLIC_SUPABASE_URL).toBe(valid.NEXT_PUBLIC_SUPABASE_URL);
  });

  it("rejects whole-value defaults and your-/changeme prefixes", () => {
    for (const bad of ["changeme", "ChangeMe123", "your-key-here", "xxxxxxxx", "example", "placeholder", "test", "TEST"]) {
      expect(() => loadEnv({ ...valid, GEMINI_API_KEY: bad }), bad).toThrow(/GEMINI_API_KEY/);
    }
  });

  it("applies to optional keys and CRON_SECRET too", () => {
    expect(() => loadEnv({ ...valid, GROQ_API_KEY: "changeme" })).toThrow(/GROQ_API_KEY/);
    expect(() => loadEnv({ ...valid, CRON_SECRET: "changeme".padEnd(40, "q") })).toThrow(/CRON_SECRET/);
  });

  it("refuses a service role key equal to the anon key", () => {
    expect(() => loadEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY })).toThrow(
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
  });

  it("still accepts realistic values", () => {
    expect(() => loadEnv({ ...valid, GEMINI_API_KEY: "AIzaSyB9-kQ2mZpX7aLw0Rt4VcEoNfHj3YdUgIs" })).not.toThrow();
  });
});

describe("CRON_SECRET (L4)", () => {
  const good = "k3Jx9Qm2Vb7Lw5Zp8Rt1Yc4Nf6Hd0UgAe3Si";
  it("is required in production: missing, short or placeholder refuses to start", () => {
    const prod = { ...valid, NODE_ENV: "production" };
    expect(() => loadEnv(prod)).toThrow(/CRON_SECRET/);
    expect(() => loadEnv({ ...prod, CRON_SECRET: "" })).toThrow(/CRON_SECRET/);
    expect(() => loadEnv({ ...prod, CRON_SECRET: "x".repeat(31) })).toThrow(/CRON_SECRET/);
    expect(() => loadEnv({ ...prod, CRON_SECRET: ENV_PLACEHOLDERS.CRON_SECRET })).toThrow(/CRON_SECRET/);
    expect(loadEnv({ ...prod, CRON_SECRET: good }).CRON_SECRET).toBe(good);
  });

  it("a Vercel preview deployment (no crons) does not need it", () => {
    expect(loadEnv({ ...valid, NODE_ENV: "production", VERCEL_ENV: "preview" }).CRON_SECRET).toBeUndefined();
    expect(() => loadEnv({ ...valid, NODE_ENV: "production", VERCEL_ENV: "production" })).toThrow(/CRON_SECRET/);
  });

  it("outside production it may be unset, but a set value must still be valid", () => {
    expect(loadEnv({ ...valid, NODE_ENV: "development" }).CRON_SECRET).toBeUndefined();
    expect(() => loadEnv({ ...valid, NODE_ENV: "development", CRON_SECRET: "short" })).toThrow(/CRON_SECRET/);
  });

  it("is listed in .env.example", () => {
    const text = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
    expect(text).toContain("CRON_SECRET=");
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
