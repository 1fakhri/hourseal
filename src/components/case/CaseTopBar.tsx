"use client";
import Link from "next/link";
import { t } from "@/i18n";
import type { LocalCase } from "@/lib/store/db";
import { RootClass } from "@/ui/client";
import { Brand } from "@/components/app/AppTopBar";
import { Icon } from "@/ui/Icon";
import { PieClock } from "./PieClock";

/**
 * A case screen's top bar: the brand, the case's name and where it reports ("Meera's case  India, 1930"), the "Sample
 * case" tag on a sample case, then the pie clock, "My cases" and the close button. On a tablet (721 to 900) the mark
 * without the wordmark and no "My cases", so the name keeps its room; on a phone: the mark, the "Sample case" tag on a
 * sample case, the clock and the close button.
 */
export function CaseTopBar({ c, name }: { c: Pick<LocalCase, "country" | "isDemo" | "scamAt" | "openedAt">; name: string }) {
  return (
    // topbar-sample: on the narrowest phones the tag takes the mark's place (shell.css), so the bar fits at 320 px
    <header className={c.isDemo ? "topbar topbar-sample" : "topbar"}>
      {/* the page's scroll offset clears this sticky bar (base.css html.has-topbar) */}
      <RootClass name="has-topbar" />
      <div className="topbar-in">
        <Brand />
        <span className="divider" aria-hidden="true" />
        <span className="case-name">
          {name} <span>{t.shell.country[c.country]}</span>
        </span>
        {/* at every width: on a phone the only "Sample case" on every screen (V3 final fix F3) */}
        {c.isDemo && <span className="sample-tag">{t.shell.sampleTag}</span>}
        <div className="topbar-right">
          <PieClock c={c} />
          {/* the close button goes to the same place: on a phone and a tablet it is the only way there in the bar */}
          <Link href="/cases" className="plain hide-m hide-t">
            {t.app.myCases}
          </Link>
          <Link href="/cases" className="iconbtn" aria-label={t.shell.close}>
            <Icon name="close" />
          </Link>
        </div>
      </div>
    </header>
  );
}
