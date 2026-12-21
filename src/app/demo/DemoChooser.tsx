"use client";
import { leadBold } from "@/components/case/step";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fmt, t } from "@/i18n";
import { DemoStartError, startDemoCase, type DemoFail } from "@/lib/demo/start";
import { useHydrated, useNow } from "@/components/case/hooks";
import { demoTransferClock } from "@/lib/demo/timeline";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";

const d = t.demo;
const c = t.landing.catch;
type Country = "in" | "id";
const TILES = [
  { country: "in", title: d.inTitle, desc: d.inDesc, channel: d.inChannel },
  { country: "id", title: d.idTitle, desc: d.idDesc, channel: d.idChannel },
] as const;

/** A payment app's receipt, its top only (the depicted app's own green "Payment successful"; data-artefact). */
function Stub({ r, lower = false }: { r: { ok: string; amount: string; to: string; sub: string }; lower?: boolean }) {
  return (
    <div data-artefact className={cn("receipt stub", lower && "lower")}>
      <div className="receipt-top">
        <span className="receipt-ok">
          <Icon name="check" size={16} />
          {r.ok}
        </span>
        <span className="receipt-amt">{r.amount}</span>
        <p className="receipt-to">{r.to}</p>
        <p className="receipt-upi">{r.sub}</p>
      </div>
    </div>
  );
}

/** Each sample case's own files, cropped: India's receipt and the chat line that disagrees with it; Indonesia's two receipts. */
function Art({ country }: { country: Country }) {
  // the bubble's time is the time the sample chat will show for a case opened now (a fixed 10:05 PM disagreed with it);
  // nothing until the page runs here (the server's clock is not the visitor's moment)
  const now = useNow(60_000);
  if (country === "in")
    return (
      <div className="dc-art" role="img" aria-label={d.art.in.label}>
        <Stub r={d.art.in} />
        <div data-artefact className="chat stub-chat">
          <div className="chat-body">
            <div className="bub out">
              {c.mineBefore} {c.chat} {fmt(c.mineAfter, { utr: d.art.utr })}
              <time>{now ? demoTransferClock("in", new Date(now).toISOString()) : "\u00a0"}</time>
            </div>
          </div>
        </div>
      </div>
    );
  return (
    <div className="dc-art" role="img" aria-label={d.art.idLabel}>
      <Stub r={d.art.id[0]} />
      <Stub r={d.art.id[1]} lower />
    </div>
  );
}

/** Under the busy button: the phase it is in, and after 12 s that it is still working (mounted while busy). */
function Progress({ phase }: { phase: "case" | "open" }) {
  const [slow, setSlow] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // on a phone the button sits at the bottom of the screen: the line under it is brought into view
    ref.current?.scrollIntoView?.({ block: "nearest" });
    const id = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(id);
  }, []);
  return (
    <p ref={ref} data-progress={slow ? "slow" : phase} aria-live="polite" className="text-[15px]">
      {slow ? d.progress.slow : d.progress[phase]}
    </p>
  );
}

/**
 * The two sample cases (build/mockups-v3 demo.html): a card each, its own files cropped above, then the case's title,
 * what happens in it, the channel it reports to, and its own ink "Start this case" (one tap starts it). The screen's
 * one petrol fill is the top bar's "I just got scammed". A case that fails to start says why in its own card, with
 * Try again.
 */
export function DemoChooser() {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState<Country | null>(null);
  const [phase, setPhase] = useState<"case" | "open">("case");
  const [failed, setFailed] = useState<{ kind: DemoFail; country: Country } | null>(null);
  const lock = useRef(false);

  async function start(country: Country) {
    if (lock.current) return;
    lock.current = true;
    setBusy(country);
    setPhase("case");
    setFailed(null);
    try {
      const id = await startDemoCase(country);
      setPhase("open");
      router.push(`/case/${id}/evidence?demo=1`);
    } catch (e) {
      setFailed({ kind: e instanceof DemoStartError ? e.kind : "server", country });
      setBusy(null);
      lock.current = false;
    }
  }

  return (
    <>
      <div className="demo-grid">
        {TILES.map((tile) => (
          <article key={tile.country} aria-labelledby={`demo-${tile.country}-t`} className="demo-card">
            <Art country={tile.country} />
            <div className="dc-body">
              <h2 id={`demo-${tile.country}-t`}>{tile.title}</h2>
              <p id={`demo-${tile.country}-d`}>{tile.desc}</p>
              <p className="chan">{tile.channel}</p>
              {/* the button's name starts with the case's title ("A digital-arrest scam in India, …"), then the action */}
              <Button
                variant="ink"
                disabled={!hydrated || busy !== null}
                onClick={() => start(tile.country)}
                loading={busy === tile.country}
                aria-labelledby={`demo-${tile.country}-t demo-${tile.country}-a`}
                aria-describedby={`demo-${tile.country}-d`}
              >
                <span id={`demo-${tile.country}-a`}>{busy === tile.country ? d.starting : d.go}</span>
              </Button>
              {busy === tile.country && <Progress phase={phase} />}
              {failed?.country === tile.country && (
                <div role="alert" className="notice red">
                  <Icon name="alert" />
                  <div className="flex flex-col items-start gap-3">
                    <p>{leadBold(d.errors[failed.kind])}</p>
                    <Button variant="quiet" size="sm" onClick={() => start(tile.country)} disabled={busy !== null}>
                      {d.errors.retry}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      {!hydrated && (
        <p role="status" className="notice demo-after">
          {d.slow}
        </p>
      )}
      <noscript>
        <p className="notice demo-after">{d.noscript}</p>
      </noscript>

      <p className="small demo-after">{d.note}</p>
    </>
  );
}
