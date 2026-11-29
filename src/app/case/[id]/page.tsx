import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/i18n";
import { CaseLayout, CaseSkeleton, ClockSkeleton } from "@/components/case/CaseChrome";
import { CaseHome } from "./CaseHome";

export const metadata: Metadata = { title: t.caseHome.title, robots: { index: false, follow: false } };

// The case lives on this device (IndexedDB): the server renders the shell; the client loads the case.
export default function CasePage({ params }: PageProps<"/case/[id]">) {
  return (
    <Suspense
      fallback={
        <CaseLayout clock={<ClockSkeleton />}>
          <CaseSkeleton />
        </CaseLayout>
      }
    >
      {params.then(({ id }) => (
        <CaseHome id={id} />
      ))}
    </Suspense>
  );
}
