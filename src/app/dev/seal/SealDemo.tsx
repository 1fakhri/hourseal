"use client";
import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { buildManifest } from "@/lib/pack/manifest";
import { buildPdf } from "@/lib/pack/pdf";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { sha256Hex } from "@/lib/evidence/hash";
import { verifyTimestamp } from "@/lib/tsa/verify";
import type { LocalFile } from "@/lib/store/db";
import type { ReviewField } from "@/lib/review/buildFields";

// Live check of the sealing path, run in the browser: a real anonymous session, a real case row,
// POST /api/seal (real TSA), verifyTimestamp in the browser, get_public_pack(slug), buildPdf with the
// fonts from /fonts. Shows statuses, latencies and lengths only, never the manifest or the token.
type Line = { step: string; status: string; ms?: number; note?: string };

const fields: ReviewField[] = [
  { id: "payment.amount", key: "payment.amount", label: "Amount", value: "50000", source: { kind: "user" }, status: "ok", confirmed: true },
  { id: "payment.ref", key: "payment.ref", label: "UTR", value: "418297365012", source: { kind: "user" }, status: "ok", confirmed: true },
];

async function file(caseId: string, kind: LocalFile["kind"], blob: Blob, addedAt: string): Promise<LocalFile> {
  return { id: crypto.randomUUID(), caseId, kind, name: "demo", mime: blob.type, size: blob.size, sha256: await sha256Hex(blob), blob, addedAt };
}

export default function SealDemo() {
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false);
  const add = (l: Line) => setLines((xs) => [...xs, l]);

  const run = async () => {
    setLines([]);
    setDone(false);
    try {
      const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
      let t = performance.now();
      const { error: aErr } = await sb.auth.signInAnonymously();
      add({ step: "anonymous session", status: aErr ? `error ${aErr.status}` : "ok", ms: Math.round(performance.now() - t) });
      if (aErr) return;
      const cRes = await fetch("/api/case", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ country: "in" }),
        credentials: "same-origin",
      });
      const c = (await cRes.json().catch(() => ({}))) as { id?: string };
      add({ step: "case row", status: cRes.ok ? "ok" : `error ${cRes.status}` });
      if (!cRes.ok || !c.id) return;
      const caseId = c.id;

      const png = await (await fetch("/demo/in-receipt.png")).blob();
      const chat = new Blob(["20/11/2026, 21:41 - Demo: demo chat"], { type: "text/plain" });
      const files = [await file(caseId, "chat_export", chat, "2026-11-20T17:00:00.000Z"), await file(caseId, "receipt", png, "2026-11-20T17:01:00.000Z")];

      const seal = async (version: number, prevPackId: string | null, label: string) => {
        const { manifest, sha256, fieldsSalt } = await buildManifest({ caseId, version, prevPackId, files, fields, playbookId: "in", sealedAtClient: new Date().toISOString() });
        const t0 = performance.now();
        const res = await fetch("/api/seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ caseId, manifest, sha256 }) });
        const body = await res.json().catch(() => ({}));
        add({ step: label, status: String(res.status), ms: Math.round(performance.now() - t0), note: res.ok ? `slug length ${body.slug?.length}, tsa ${body.tsa}, version ${body.version}` : undefined });
        return { res, body, manifest, sha256, fieldsSalt };
      };

      const v1 = await seal(1, null, "seal v1");
      if (!v1.res.ok) return;
      t = performance.now();
      const v = await verifyTimestamp(v1.body.tsr, v1.sha256);
      add({ step: "verifyTimestamp in browser", status: v.ok ? "ok" : `fail: ${v.reason}`, ms: Math.round(performance.now() - t), note: v.tsa });
      const tampered = await verifyTimestamp(v1.body.tsr, v1.sha256.replace(/^./, (x) => (x === "0" ? "1" : "0")));
      add({ step: "verifyTimestamp, other hash", status: tampered.ok ? "ok (WRONG)" : "refused (expected)" });

      const anon = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { isSingleton: false, auth: { persistSession: false } });
      const { data: pub, error: pErr } = await anon.rpc("get_public_pack", { slug: v1.body.slug });
      const row = Array.isArray(pub) ? pub[0] : pub;
      add({ step: "get_public_pack(slug), signed out", status: pErr ? `error ${pErr.code}` : row ? "row" : "none", note: row ? `hash matches: ${row.manifest_sha256 === v1.sha256}, tsr matches: ${row.tsr === v1.body.tsr}` : undefined });
      if (row) {
        const again = await verifyTimestamp(row.tsr, row.manifest_sha256);
        add({ step: "verify the public row", status: again.ok ? "ok" : `fail: ${again.reason}` });
      }

      await seal(1, null, "seal v1 again (expect 409)");
      const v2 = await seal(2, v1.body.packId, "seal v2 -> v1");

      const last = v2.res.ok ? v2 : v1;
      t = performance.now();
      const pdf = await buildPdf({
        caseMeta: { country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: new Date().toISOString() },
        rendered: renderPlaybook(indiaPlaybook, fields, { country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: new Date().toISOString() }),
        files,
        manifest: last.manifest,
        seal: { slug: last.body.slug, tsa: last.body.tsa, tsaTime: last.body.tsaTime, version: last.body.version, verifyUrl: `${location.origin}/verify/${last.body.slug}`, tsr: last.body.tsr },
        fields,
        fieldsSalt: last.fieldsSalt,
      });
      add({ step: "buildPdf in browser", status: pdf.type, ms: Math.round(performance.now() - t), note: `${pdf.size} bytes` });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(pdf);
      a.download = "evidence-pack.pdf";
      a.textContent = "download the PDF";
      a.dataset.testid = "pdf-link";
      document.getElementById("pdf")?.replaceChildren(a);
    } catch (e) {
      add({ step: "error", status: e instanceof Error ? e.name : "error" });
    } finally {
      setDone(true);
    }
  };

  return (
    <main className="p-6 font-mono text-sm">
      <h1 className="mb-2 text-lg">Seal harness (dev only, live: creates an anonymous user, a case and packs)</h1>
      <button type="button" data-testid="run" className="rounded border px-3 py-1" onClick={run}>
        run
      </button>
      <ol data-testid="lines" className="mt-4 space-y-1">
        {lines.map((l, i) => (
          <li key={i}>
            {l.step}: {l.status}
            {l.ms !== undefined ? ` (${l.ms} ms)` : ""}
            {l.note ? ` · ${l.note}` : ""}
          </li>
        ))}
      </ol>
      <div id="pdf" className="mt-4" />
      {done && <p data-testid="done">done</p>}
    </main>
  );
}
