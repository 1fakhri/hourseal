import type { Metadata } from "next";
import { Suspense } from "react";
import { createClient } from "@supabase/supabase-js";
import { SealCheck, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import { Panel } from "@/ui/Panel";
import { SLUG_RE } from "@/lib/verify/match";
import { toPublicPack, type PublicPack } from "@/lib/verify/pack";
import { VerifyDrop } from "./VerifyDrop";

// A public page reached by an unguessable link: keep it out of search and do not leak the link as a referrer.
export const metadata: Metadata = {
  title: "Check sealed evidence",
  description: "Drop the original files to check they are unchanged since they were sealed with an independent timestamp.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyPage({ params }: PageProps<"/verify/[slug]">) {
  return (
    <Shell>
      <Suspense fallback={<Skeleton />}>
        <Loaded params={params} />
      </Suspense>
    </Shell>
  );
}

async function Loaded({ params }: { params: PageProps<"/verify/[slug]">["params"] }) {
  const { slug } = await params;
  const pack = await loadPack(slug);
  return pack ? <VerifyDrop pack={pack} /> : <NotFoundState />;
}

/** One row by slug through the public RPC (the table is not readable by anon). null: unknown or unreadable. */
async function loadPack(slug: string): Promise<PublicPack | null> {
  if (!SLUG_RE.test(slug)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("get_public_pack", { slug });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) return null;
  return toPublicPack(row);
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex w-full max-w-[720px] items-center gap-2 px-5 py-4 md:px-8">
          <ShieldCheck size={24} weight="regular" aria-hidden="true" className="text-accent-ink" />
          <span className="font-semibold tracking-tight">GoldenHour</span>
          <span className="text-small text-ink-muted">/ Sealed evidence check</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-6 px-5 pb-16 pt-8 md:px-8 md:pt-12">
        {children}
      </main>
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the sealed record" className="flex flex-col gap-6">
      <div className="h-10 w-3/4 rounded-control bg-subtle" />
      <div className="h-44 rounded-panel border border-line bg-surface" />
      <div className="h-48 rounded-panel border border-dashed border-line bg-subtle" />
    </div>
  );
}

function NotFoundState() {
  return (
    <Panel className="flex flex-col items-start gap-4">
      <span className="grid size-12 place-items-center rounded-full bg-check-wash text-check">
        <SealCheck size={24} aria-hidden="true" />
      </span>
      <h1>We can&apos;t find that sealed pack</h1>
      <p className="text-ink-secondary">
        The link may be incomplete or mistyped. Open it again from the message or the PDF you were sent, and make
        sure the whole address is copied. If it still doesn&apos;t work, ask the person who sent it to share the link
        again.
      </p>
    </Panel>
  );
}
