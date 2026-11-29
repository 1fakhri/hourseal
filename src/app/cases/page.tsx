import type { Metadata } from "next";
import { t } from "@/i18n";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { CasesList } from "./CasesList";

export const metadata: Metadata = { title: t.cases.title, robots: { index: false, follow: false } };

export default function CasesPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Container width="task" className="flex flex-col gap-8 pb-16 pt-8 md:pt-12">
          <CasesList />
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
