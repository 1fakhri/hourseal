// Test-only: seals real packs through the real /api/seal flow with a real anonymous Supabase session,
// then cleans up with the service role. Never imported by app code.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildManifest, newFieldsSalt } from "../../src/lib/pack/manifest";

const envFile = resolve(__dirname, "../../.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const hasSealEnv = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

export type FixtureFile = { kind: "receipt" | "screenshot" | "chat_export"; mime: string; bytes: Buffer };
export type SealedPack = { slug: string; version: number; packId: string; tsaTime: string; tsa: string };

export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Small deterministic fixtures. `edited` has the same length as `receipt` with one byte changed. */
export function fixtureFiles() {
  const receipt = Buffer.from("Receipt fixture: paid 4,999 to a stranger. ".repeat(8));
  const edited = Buffer.from(receipt);
  edited[10] ^= 0x01;
  const chat = Buffer.from("12/11/2026, 10:02 - Scammer: send the money now\n".repeat(5));
  const later = Buffer.from("Second screenshot, added in version two.\n".repeat(6));
  return { receipt, edited, chat, later };
}

/** The page's UTC time format, computed independently for the assertions. */
export function utcText(iso: string): string {
  const s = new Date(iso).toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${s} UTC`;
}

export class Sealer {
  private admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  private userId = "";
  private caseId = "";
  private cookie = "";
  private baseURL = "";

  async start(baseURL: string) {
    this.baseURL = baseURL;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInAnonymously();
    if (error || !data.session) throw new Error("anonymous sign-in failed");
    this.userId = data.session.user.id;
    // clients cannot insert into cases (migration 0005): the service role creates the row for this user
    const { data: c, error: ce } = await this.admin.from("cases").insert({ owner: this.userId, country: "in" }).select("id").single();
    if (ce || !c) throw new Error("case insert failed");
    this.caseId = c.id;
    // @supabase/ssr cookie format: "base64-" + base64url(JSON session), chunked at 3180 characters
    const key = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
    const value = "base64-" + Buffer.from(JSON.stringify(data.session)).toString("base64url");
    const chunks = value.match(/.{1,3180}/g)!;
    this.cookie = (chunks.length === 1 ? [`${key}=${value}`] : chunks.map((ch, i) => `${key}.${i}=${ch}`)).join("; ");
  }

  async seal(files: FixtureFile[], version: number, prevPackId: string | null): Promise<SealedPack> {
    const { manifest, sha256: digest } = await buildManifest({
      caseId: this.caseId,
      version,
      prevPackId,
      files: files.map((f, i) => ({
        id: `f${i}`,
        kind: f.kind,
        mime: f.mime,
        size: f.bytes.length,
        sha256: sha256(f.bytes),
        addedAt: `2026-11-29T10:0${i}:00.000Z`,
      })),
      fields: [],
      playbookId: "in",
      sealedAtClient: new Date().toISOString(),
      fieldsSalt: newFieldsSalt(),
    });
    const res = await fetch(`${this.baseURL}/api/seal`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: this.cookie },
      body: JSON.stringify({ caseId: this.caseId, manifest, sha256: digest }),
    });
    if (!res.ok) throw new Error(`seal failed: ${res.status}`);
    const j = (await res.json()) as SealedPack;
    return { slug: j.slug, version: j.version, packId: j.packId, tsaTime: j.tsaTime, tsa: j.tsa };
  }

  /** Corrupts the stored time-stamp token of a pack (test-only), so the page must refuse to confirm it. */
  async tamperTsr(slug: string) {
    const { data } = await this.admin.from("packs").select("tsr").eq("public_slug", slug).single();
    const tsr = data!.tsr as string;
    const i = tsr.length - 80;
    const flipped = tsr.slice(0, i) + (tsr[i] === "A" ? "B" : "A") + tsr.slice(i + 1);
    await this.admin.from("packs").update({ tsr: flipped }).eq("public_slug", slug);
  }

  async cleanup() {
    if (this.caseId) {
      const { data } = await this.admin.from("packs").select("id").eq("case_id", this.caseId).order("version", { ascending: false });
      for (const p of data ?? []) await this.admin.from("packs").delete().eq("id", p.id);
      await this.admin.from("cases").delete().eq("id", this.caseId);
    }
    if (this.userId) await this.admin.auth.admin.deleteUser(this.userId);
  }
}
