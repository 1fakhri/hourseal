"use client";
import { leadBold } from "@/components/case/step";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowClockwise, WarningOctagon, WifiSlash } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { DemoStartError, startDemoCase, type DemoFail } from "@/lib/demo/start";
import { useHydrated } from "@/components/case/hooks";
import { Button } from "@/ui/Button";

const d = t.demo;
const TILES = [
  { country: "in", title: d.inTitle, desc: d.inDesc, channel: d.inChannel },
  { country: "id", title: d.idTitle, desc: d.idDesc, channel: d.idChannel },
] as const;

/**
 * The two demo cases, one per row between rules: the case's title (a question-sized heading), what happens in it, the
 * channel it reports to, and its own "Start this case" button (one tap starts it, as before).
 */
export function DemoChooser() {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState<"in" | "id" | null>(null);
  const [failed, setFailed] = useState<{ kind: DemoFail; country: "in" | "id" } | null>(null);
  const lock = useRef(false);

  async function start(country: "in" | "id") {
    if (lock.current) return;
    lock.current = true;
    setBusy(country);
    setFailed(null);
    try {
      const id = await startDemoCase(country);
      router.push(`/case/${id}/evidence?demo=1`);
    } catch (e) {
      setFailed({ kind: e instanceof DemoStartError ? e.kind : "server", country });
      setBusy(null);
      lock.current = false;
    }
  }

  return (
    <div className="flex flex-col">
      <ul className="flex flex-col border-b border-line">
        {TILES.map((tile) => (
          <li key={tile.country} className="grid gap-x-10 gap-y-4 border-t border-line py-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
            <div className="flex max-w-[600px] flex-col gap-1">
              <h2 id={`demo-${tile.country}-t`} className="q">
                {tile.title}
              </h2>
              <p id={`demo-${tile.country}-d`}>{tile.desc}</p>
              <p className="text-small text-ink-2">{tile.channel}</p>
            </div>
            {/* the button's name starts with the case's title ("The demo case in India, …"), then the action */}
            <Button
              variant="secondary"
              disabled={!hydrated || busy !== null}
              onClick={() => start(tile.country)}
              loading={busy === tile.country}
              aria-labelledby={`demo-${tile.country}-t demo-${tile.country}-a`}
              aria-describedby={`demo-${tile.country}-d`}
              className="w-full sm:w-auto sm:justify-self-start"
            >
              <span id={`demo-${tile.country}-a`}>{busy === tile.country ? d.starting : d.go}</span>
            </Button>
          </li>
        ))}
      </ul>

      {!hydrated && (
        <p role="status" className="mt-4 text-small text-ink-2">
          {d.slow}
        </p>
      )}
      <noscript>
        <p className="mt-4 font-semibold text-ink">{d.noscript}</p>
      </noscript>

      {failed && (
        <div role="alert" className="mt-6 flex flex-col items-start gap-3">
          <p className="flex items-start gap-2 text-ink">
            {failed.kind === "offline" ? (
              <WifiSlash size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-red" />
            ) : (
              <WarningOctagon size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-red" />
            )}
            <span>{leadBold(d.errors[failed.kind])}</span>
          </p>
          <Button variant="secondary" onClick={() => start(failed.country)} disabled={busy !== null}>
            <ArrowClockwise size={20} aria-hidden="true" />
            {d.errors.retry}
          </Button>
        </div>
      )}

      <p className="mt-6 text-small text-ink-2">{d.note}</p>
    </div>
  );
}
