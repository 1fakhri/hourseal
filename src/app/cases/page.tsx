import type { Metadata } from "next";
import { t } from "@/i18n";
import { CasesList } from "./CasesList";

export const metadata: Metadata = { title: t.cases.title, robots: { index: false, follow: false } };

/** My cases (build/mockups-v3 cases.html): CasesList draws the app shell, since its top bar follows the list. */
export default function CasesPage() {
  return <CasesList />;
}
