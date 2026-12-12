import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/i18n";
import { CaseLayout, CaseSkeleton, ClockSkeleton } from "@/components/case/CaseChrome";
import { ReviewScreen } from "./ReviewScreen";

export const metadata: Metadata = { title: t.review.title, robots: { index: false, follow: false } };

// The case and its files live on this device (IndexedDB): the server renders the shell; the client does the rest.
export default function Page({ params }: PageProps<"/case/[id]/review">) {
  return (
    <Suspense
      fallback={
        <CaseLayout rail clock={<ClockSkeleton />} wide>
          <CaseSkeleton />
        </CaseLayout>
      }
    >
      {params.then(({ id }) => (
        <ReviewScreen id={id} />
      ))}
    </Suspense>
  );
}
