import type { Metadata } from "next";
import { Suspense } from "react";
import { createClient } from "@supabase/supabase-js";
import { House, LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";
import { SLUG_RE } from "@/lib/verify/match";
import { toPublicPack, type PublicPack } from "@/lib/verify/pack";
import { VerifyDrop } from "./VerifyDrop";

const k = t.verify;

// A public page reached by an unguessable link: keep it out of search and do not leak the link as a referrer.
export const metadata: Metadata = {
  title: k.metaTitle,
  description: "Drop the original files to check they are unchanged since they were sealed with an independent timestamp.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyPage({ params }: PageProps<"/verify/[slug]">) {
  return (
    <>
      <SiteHeader publicLabel={k.headerLabel} />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Container width="task" className="flex flex-col gap-6 pb-16 pt-6 md:gap-8 md:pt-10">
          <Suspense fallback={<Skeleton />}>
            <Loaded params={params} />
          </Suspense>
        </Container>
      </main>
      <SiteFooter />
    </>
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

function Skeleton() {
  return (
    <div aria-busy="true" aria-label={k.loading} className="flex flex-col gap-6">
      <div className="gh-skeleton h-10 w-3/4 rounded-control" />
      <div className="h-44 rounded-panel border border-line bg-surface" />
      <div className="h-48 rounded-panel border border-dashed border-line bg-subtle" />
    </div>
  );
}

function NotFoundState() {
  return (
    <Panel className="flex flex-col items-start gap-4">
      <span className="grid size-12 place-items-center rounded-full bg-subtle text-ink-secondary">
        <LinkBreak size={24} aria-hidden="true" />
      </span>
      <h1>{k.notFound.title}</h1>
      <p className="text-ink-secondary">{k.notFound.body}</p>
      <ButtonLink href="/" className="w-full sm:w-auto">
        <House size={20} aria-hidden="true" className="shrink-0" />
        {k.notFound.cta}
      </ButtonLink>
    </Panel>
  );
}
