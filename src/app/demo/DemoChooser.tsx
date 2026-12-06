"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowClockwise, ArrowRight, Flask, WarningOctagon, WifiSlash } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { DemoStartError, startDemoCase, type DemoFail } from "@/lib/demo/start";
import { useHydrated } from "@/components/case/hooks";
import { Button, buttonClass } from "@/ui/Button";
import { cn } from "@/ui/cn";

const d = t.demo;
const TILES = [
  { country: "in", mark: "IN", title: d.inTitle, desc: d.inDesc },
  { country: "id", mark: "ID", title: d.idTitle, desc: d.idDesc },
] as const;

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
    <div className="flex flex-col gap-6">
      <ul className="grid gap-4 md:grid-cols-2">
        {TILES.map((tile) => (
          <li key={tile.country} className="flex">
            <button
              type="button"
              data-control-border
              disabled={!hydrated || busy !== null}
              onClick={() => start(tile.country)}
              aria-busy={busy === tile.country}
              className={cn(
                "group flex w-full flex-col items-start gap-4 rounded-panel border border-line-strong bg-surface p-5 text-left transition-colors duration-150 md:p-6",
                "hover:border-accent-ink hover:bg-accent-wash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink",
                "disabled:cursor-not-allowed disabled:opacity-70",
                busy === tile.country && "border-accent-ink bg-accent-wash",
              )}
            >
              <span aria-hidden="true" className="mono rounded-full border border-line px-2 py-0.5 text-caption font-semibold text-ink-secondary">
                {tile.mark}
              </span>
              <span className="flex flex-col gap-1.5">
                <span className="text-[19px] font-semibold leading-[28px] text-ink">{tile.title}</span>
                <span className="text-small text-ink-secondary">{tile.desc}</span>
              </span>
              {/* the whole tile is the button; this is its visible button (the app's secondary look: two choices) */}
              <span className={cn(buttonClass({ variant: "secondary" }), "mt-auto w-full group-hover:bg-subtle sm:w-auto")}>
                {busy === tile.country ? d.starting : d.go}
                <ArrowRight size={20} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5" />
              </span>
            </button>
          </li>
        ))}
      </ul>

      {!hydrated && (
        <p role="status" className="text-small text-ink-secondary">
          {d.slow}
        </p>
      )}
      <noscript>
        <p className="rounded-panel border border-mismatch/40 bg-mismatch-wash p-4 text-ink">{d.noscript}</p>
      </noscript>

      {failed && (
        <div role="alert" className="flex items-start gap-3 rounded-panel border border-mismatch/40 bg-mismatch-wash p-4 md:p-5">
          {failed.kind === "offline" ? (
            <WifiSlash size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-mismatch" />
          ) : (
            <WarningOctagon size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-mismatch" />
          )}
          <div className="flex flex-col items-start gap-3">
            <p className="text-ink">{d.errors[failed.kind]}</p>
            <Button variant="secondary" onClick={() => start(failed.country)} disabled={busy !== null}>
              <ArrowClockwise size={20} aria-hidden="true" />
              {d.errors.retry}
            </Button>
          </div>
        </div>
      )}

      <p className="flex max-w-none items-start gap-2 border-t border-line pt-6 text-small text-ink-secondary">
        <Flask size={20} aria-hidden="true" className="shrink-0 text-accent-ink" />
        {d.note}
      </p>
    </div>
  );
}
