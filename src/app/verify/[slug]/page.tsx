import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@supabase/supabase-js";
import { t } from "@/i18n";
import { SkipLink } from "@/components/app/AppShell";
import { AppTopBar } from "@/components/app/AppTopBar";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { ButtonLink } from "@/ui/ButtonLink";
import { SLUG_RE } from "@/lib/verify/match";
import { toPublicPack, type PublicPack } from "@/lib/verify/pack";
import { SAMPLE_FILES, SAMPLE_VERIFY_ID } from "@/lib/sample";
import { VerifyDrop } from "./VerifyDrop";

const k = t.verify;

// A public page reached by an unguessable link: keep it out of search and do not leak the link as a referrer.
export const metadata: Metadata = {
  title: k.metaTitle,
  description: k.metaDescription,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The public check (build/mockups-v3 verify-*.html): the app's top bar with "Sealed evidence check" and "How the seal
 * works" (the landing's seal section), one 960 px column, then the plain legal line (SiteFooter). No case, no rail.
 */
export default function VerifyPage({ params }: PageProps<"/verify/[slug]">) {
  return (
    <div className="app">
      <SkipLink />
      <AppTopBar
        title={k.headerLabel}
        right={
          <Link href="/#seal" className="plain hide-m">
            {k.howLink}
          </Link>
        }
      />
      <main id="main" tabIndex={-1} className="verify-main">
        <Suspense fallback={<Skeleton />}>
          <Loaded params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

async function Loaded({ params }: { params: PageProps<"/verify/[slug]">["params"] }) {
  const { slug } = await params;
  const pack = await loadPack(slug);
  // the sample case's pack offers its own files to drop (public/sample, the sealed bytes)
  return pack ? <VerifyDrop pack={pack} sample={slug === SAMPLE_VERIFY_ID ? SAMPLE_FILES : undefined} /> : <NotFoundState />;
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

/** Static shapes of the title, the lead and the record's well while the record loads (no spinner). */
function Skeleton() {
  return (
    <div aria-busy="true" aria-label={k.loading} className="verify-skeleton">
      <div className="gh-skeleton sk-h1" />
      <div className="gh-skeleton sk-lead" />
      <div className="sk-well" />
    </div>
  );
}

function NotFoundState() {
  return (
    <div className="verify-missing">
      <h1 className="app-h1">{k.notFound.title}</h1>
      <p className="app-lead">{k.notFound.body}</p>
      <ButtonLink href="/">
        {k.notFound.cta}
      </ButtonLink>
    </div>
  );
}
