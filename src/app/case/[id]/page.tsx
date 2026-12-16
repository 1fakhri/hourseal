import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/i18n";
import { BareShell, CaseSkeleton } from "@/components/case/CaseChrome";
import { CaseHomeRoute } from "./CaseHome";

export const metadata: Metadata = { title: t.caseHome.title, robots: { index: false, follow: false } };

// The case lives on this device (IndexedDB): the server renders the shell; the client reads the id and loads the case.
export default function CasePage() {
  return (
    <Suspense
      fallback={
        <BareShell>
          <CaseSkeleton />
        </BareShell>
      }
    >
      <CaseHomeRoute />
    </Suspense>
  );
}
