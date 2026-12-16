import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/i18n";
import { BareShell, CaseSkeleton } from "@/components/case/CaseChrome";
import { EvidenceRoute } from "./EvidenceScreen";

export const metadata: Metadata = { title: t.evidence.title, robots: { index: false, follow: false } };

// The case and its files live on this device (IndexedDB): the server renders the shell; the client reads the id from
// the URL (so a step opened from another shows at once) and does the rest.
export default function Page() {
  return (
    <Suspense
      fallback={
        <BareShell>
          <CaseSkeleton />
        </BareShell>
      }
    >
      <EvidenceRoute />
    </Suspense>
  );
}
