"use client";
// The case's seal, beside every in-case screen (taste-9 rulings 1 to 3). From 1080 px the right rail holds the seal and
// its one-line status, sticky, and nothing else: no receipt or chat clips (they went stale once the user had answered
// and cropped badly). Under 1080 the same seal is a 40 px mark beside the step tabs. Before sealing it is the full
// generic rosette in faint ink, one band darkening per finished step (evidence, check, report); sealed, the real rosette
// drawn from the manifest hash in full ink. It reads only what the screen already holds and changes nothing.
// Decorative for assistive tech (aria-hidden): the steps and the sealed state are also in the page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fmt, t } from "@/i18n";
import type { CaseData, PackRecord } from "@/lib/case/data";
import { currentPack } from "@/lib/case/data";
import type { LocalCase } from "@/lib/store/db";
import { Rosette } from "@/components/seal/Rosette";
import { PREVIEW_SEED, rosette, rosetteRings } from "@/lib/seal/rosette";
import { stepIndex } from "./ProgressRail";
import { cn } from "@/ui/cn";

const k = t.caseRail;

/** The element the case layout keeps for the rail (null: this layout has none, or it is not mounted yet). */
export const RailTarget = createContext<HTMLElement | null>(null);

/** The phone's seal mark beside the step tabs: its element, and the setter the step bar's slot registers with. */
export const MarkTarget = createContext<{ el: HTMLElement | null; set: (el: HTMLElement | null) => void }>({ el: null, set: () => {} });

/** Renders `children` into the case layout's rail. Nothing where the layout has no rail. */
export function InRail({ children }: { children: ReactNode }) {
  const el = useContext(RailTarget);
  return el ? createPortal(children, el) : null;
}

/** The step bar's place for the seal mark (shown under 1080 px only). */
export function MarkSlot() {
  const { set } = useContext(MarkTarget);
  return <span ref={set} className="steps-seal" aria-hidden="true" />;
}

/** "DigiCert" from the TSA's certificate name ("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1"). */
export function tsaShort(tsa: string): string {
  if (/digicert/i.test(tsa)) return "DigiCert";
  if (/freetsa/i.test(tsa)) return "FreeTSA";
  return tsa.split(/[\s,]/)[0] || tsa;
}

/** The steps a seal waits on (evidence, check, report): how many are finished at the case's status. */
const STEPS_TO_SEAL = 3;
export function stepsDone(status: LocalCase["status"]): number {
  return Math.max(0, Math.min(STEPS_TO_SEAL, stepIndex(status)));
}

/**
 * Something drawn once per session per case (`key`): true the first time (draw it in), false after (static). Read once,
 * when the rail mounts; `mark` records it once it has been drawn.
 */
function useOnce(key: string, count = 1): [number, () => void] {
  const [before] = useState(() => {
    try {
      return Number(sessionStorage.getItem(key) ?? 0) || 0;
    } catch {
      return count; // no storage: never animate twice, so never animate
    }
  });
  const mark = useCallback(() => {
    try {
      if (Number(sessionStorage.getItem(key) ?? 0) < count) sessionStorage.setItem(key, String(count));
    } catch {
      /* private mode: nothing to remember */
    }
  }, [key, count]);
  return [before, mark];
}

/** The faint full rosette under the bands (about 15 % ink) and a finished band, darker; sealed is full ink (Rosette). */
const PREVIEW = { faint: 0.15, done: 0.6 };
const INK = { ink: "#0F5C5A", ink2: "#8FB3AA" };

/**
 * The seal before sealing (taste-9 ruling 2): the whole generic rosette (PREVIEW_SEED, never user data) at about 15 %
 * ink, never a hollow ring; each finished step darkens one band, outside in. A band darkens in (drawn) the first time it
 * shows in a session, then stays still on every later screen. Under 120 px the small "stamp" drawing, split the same way.
 */
function SealProgress({ c, size }: { c: LocalCase; size: number }) {
  const done = stepsDone(c.status);
  const rings = useMemo(() => rosetteRings(rosette(PREVIEW_SEED, { variant: size >= 120 ? "full" : "stamp", size })), [size]);
  const [drawnBefore, mark] = useOnce(`hs-seal-rings:${c.id}:${size >= 120 ? "rail" : "mark"}`, done);
  useEffect(() => {
    const id = window.setTimeout(mark, 1600);
    return () => window.clearTimeout(id);
  }, [mark]);
  const band = (ring: (typeof rings)[number], key: string, opacity: number, draw: boolean) => {
    const first = ring[0]?.delay ?? 0;
    return (
      <g key={key} opacity={opacity} data-draw={draw || undefined}>
        {ring.map((p, j) => (
          <path
            key={j}
            d={p.d}
            fill="none"
            stroke={INK[p.ink]}
            strokeWidth={p.width}
            strokeLinecap="round"
            pathLength={draw ? 1 : undefined}
            style={draw ? ({ "--d": `${(p.delay - first).toFixed(3)}s` } as CSSProperties) : undefined}
          />
        ))}
      </g>
    );
  };
  return (
    <svg viewBox="-500 -500 1000 1000" width={size} height={size} className="seal-progress" aria-hidden="true" focusable="false" data-rings={done}>
      {rings.map((ring, i) => band(ring, `f${i}`, PREVIEW.faint, false))}
      {rings.slice(0, done).map((ring, i) => (
        <g key={`d${i}`} data-ring={i + 1}>
          {band(ring, "b", PREVIEW.done, i >= drawnBefore)}
        </g>
      ))}
    </svg>
  );
}

/** The seal at `size`: the real rosette once sealed, else the seal building band by band. */
export function SealMark({ c, pack, size, animate = false }: { c: LocalCase; pack: PackRecord | undefined; size: number; animate?: boolean }) {
  if (pack) return <Rosette hash={pack.sha256} variant={size >= 120 ? "full" : "stamp"} size={size} animate={animate} />;
  return <SealProgress c={c} size={size} />;
}

/**
 * The rail (from 1080 px): the seal and its one-line status, nothing else (taste-9 ruling 1), and the same seal as a
 * 40 px mark beside the step tabs under 1080 (ruling 3). `data`: the case's device data as the screen holds it (for the
 * sealed pack; undefined while it loads). `seal`: "hero" on the Sealed page (240 px). `justSealed`: the seal draws in
 * once.
 */
export function EvidenceRail({
  c,
  data,
  pack: packIn,
  seal = "slot",
  justSealed = false,
}: {
  c: LocalCase;
  data: Pick<CaseData, "files" | "packs"> | undefined;
  pack?: PackRecord;
  seal?: "slot" | "hero";
  justSealed?: boolean;
}) {
  const pack = packIn ?? (data ? currentPack(data) : undefined);
  const hero = seal === "hero";
  const { el: markEl } = useContext(MarkTarget);
  return (
    <>
      <InRail>
        <div className="rail" data-testid="evidence-rail">
          <div className={cn("rail-seal", hero && "rail-seal-hero")} data-rail-seal={pack ? "sealed" : "open"}>
            <SealMark c={c} pack={pack} size={hero ? 240 : 200} animate={justSealed} />
            <p className="rail-seal-line">{pack ? fmt(k.sealed, { tsa: tsaShort(pack.tsa) }) : fmt(k.progress, { n: stepsDone(c.status), total: STEPS_TO_SEAL })}</p>
          </div>
        </div>
      </InRail>
      {markEl && createPortal(<SealMark c={c} pack={pack} size={40} />, markEl)}
    </>
  );
}
