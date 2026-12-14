"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { t } from "@/i18n";
import { Icon } from "@/ui/Icon";
import { InView } from "./InView";

const k = t.landing.report;
type Item = { title: string; body: string };

function Checklist({ items }: { items: readonly Item[] }) {
  return (
    <ul className="checklist">
      {items.map((item) => (
        <li key={item.title}>
          <Icon name="check" />
          <span>
            <b>{item.title}</b>
            {item.body}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The report: every answer the form asks for, in its order. The country tabs (Radix) swap the product crop and what you
 * get: India shows the cybercrime.gov.in answers with the first lines of the bank letter on A4 beside them; Indonesia
 * shows the IASC answers. The tab list sits on the right column, over the panels, as in the mockup.
 */
export function ReportSection() {
  return (
    <section className="section" data-section="report" aria-labelledby="h-report">
      <div className="hs-wrap">
        <div className="sec-head">
          <h2 className="h2" id="h-report">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <p className="lead">{k.lead}</p>
        </div>
        <Tabs.Root defaultValue="in" className="report-grid">
          <Tabs.List className="country-switch" aria-label={k.country}>
            <Tabs.Trigger value="in">{k.india}</Tabs.Trigger>
            <Tabs.Trigger value="id">{k.indonesia}</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="in" className="report-panel">
            <div className="report-stage">
              <InView className="shot">
                {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
                <img src="/landing/report-portal.png" width={784} height={760} alt={k.inShotAlt} loading="lazy" decoding="async" />
              </InView>
              <article className="a4" aria-label={k.letter.label}>
                <div className="a4-head">
                  <span>{k.letter.head}</span>
                  <span>{k.letter.page}</span>
                </div>
                <p>
                  {k.letter.to}
                  <br />
                  {k.letter.toWhom}
                </p>
                <p className="subj">{k.letter.subject}</p>
                <p>{k.letter.body}</p>
                <p className="small a4-note">{k.letter.note}</p>
              </article>
            </div>
            <div className="report-side">
              <Checklist items={k.inList} />
            </div>
          </Tabs.Content>
          <Tabs.Content value="id" className="report-panel">
            <div className="report-stage">
              <div className="shot">
                {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
                <img src="/landing/report-iasc.png" width={784} height={760} alt={k.idShotAlt} loading="lazy" decoding="async" />
              </div>
            </div>
            <div className="report-side">
              <Checklist items={k.idList} />
            </div>
          </Tabs.Content>
        </Tabs.Root>
      </div>
    </section>
  );
}
