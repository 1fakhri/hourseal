import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/i18n";
import { CaseLayout, CaseSkeleton, ClockSkeleton } from "@/components/case/CaseChrome";
import { ComingNext } from "@/components/case/ComingNext";

// Placeholder until Task 10b builds this step; keeps the progress-rail links from 404ing.
export const metadata: Metadata = { title: t.caseHome.comingNext.titles.evidence, robots: { index: false, follow: false } };

export default function Page({ params }: PageProps<"/case/[id]/evidence">) {
  return (
    <Suspense
      fallback={
        <CaseLayout clock={<ClockSkeleton />}>
          <CaseSkeleton />
        </CaseLayout>
      }
    >
      {params.then(({ id }) => (
        <ComingNext id={id} step="evidence" />
      ))}
    </Suspense>
  );
}
