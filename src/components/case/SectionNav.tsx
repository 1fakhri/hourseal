"use client";
import { useEffect, useState } from "react";
import { t } from "@/i18n";

/**
 * The report's documents as a tab row of in-page anchors (v3 `.tabs`, report-in.html): the one in view is underlined in
 * ink (aria-current). It follows the reader: an IntersectionObserver watches a band across the screen's upper third,
 * and each time a section crosses it the current one is the last section begun above it (the first at the page's
 * top). A tap sets it at once. On a phone
 * the row scrolls sideways with its scrollbar hidden (report.css). Each anchor lands under the case head through the
 * page's one scroll offset (html.has-topbar / has-mstep), never a margin of its own.
 */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [on, setOn] = useState(items[0]?.id);
  const key = items.map((i) => i.id).join(" ");
  useEffect(() => {
    const ids = key.split(" ");
    const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    // the current one: the last section whose top has passed the band's lower edge (40 % down the screen); above them
    // all (the page's top), the first. Read when a section crosses the band, so it holds between sections too.
    const pick = () => {
      const line = window.innerHeight * 0.4;
      const past = els.filter((el) => el.getBoundingClientRect().top <= line);
      setOn((past.at(-1) ?? els[0]).id);
    };
    const io = new IntersectionObserver(pick, { rootMargin: "-30% 0px -60% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [key]);
  return (
    <nav aria-label={t.report.nav.label} className="tabs section-nav">
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} aria-current={i.id === on ? "true" : undefined} className={i.id === on ? "on" : undefined} onClick={() => setOn(i.id)}>
          {i.label}
        </a>
      ))}
    </nav>
  );
}
