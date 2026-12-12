"use client";
// The case's seal and progress, beside every in-case screen (taste-9 rulings 1 to 3, taste-10 ruling 1). From 1080 px
// the right rail holds, sticky: the seal and its one-line status, then the four steps as a quiet checklist (done, now,
// to do) and the time left in the first hour. No receipt or chat clips (they went stale once the user had answered and
// cropped badly). Under 1080 the same seal is a 40 px mark beside the step tabs. Before sealing it is the full generic
// rosette in faint ink (about 25 %), one band darkening per finished step (evidence, check, report); sealed, the real
// rosette drawn from the manifest hash in full ink. It reads only what the screen already holds and changes nothing.
// The drawings are decorative for assistive tech (aria-hidden): the steps and the sealed state are also in words.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { CaseData, PackRecord } from "@/lib/case/data";
import { currentPack } from "@/lib/case/data";
import type { LocalCase } from "@/lib/store/db";
import { Rosette } from "@/components/seal/Rosette";
import { PREVIEW_SEED, rosette, rosetteRings } from "@/lib/seal/rosette";
import { STEPS, stepStates } from "./ProgressRail";
import { useGoldenHour } from "./GoldenHourClock";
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

/**
 * The steps a seal waits on (evidence, check, report): how many are done, by the step tabs' own rule (stepStates), so
 * the seal, its line and the checklist agree with the tabs on every screen (R6 review I2). `here`: the screen's step.
 */
const STEPS_TO_SEAL = 3;
export function stepsDone(status: LocalCase["status"], here = -1): number {
  return stepStates(status, here)
    .slice(0, STEPS_TO_SEAL)
    .filter((s) => s === "done").length;
}

/** The step screen this is on (its index in STEPS), or -1 (the case home and anything else). */
function useHere(): number {
  const last = usePathname()?.split("/").filter(Boolean).at(-1);
  return STEPS.findIndex((s) => s.path === last);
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

/**
 * The faint full rosette under the bands (about 25 % ink: 15 % read as a broken image, taste-10 ruling 2) and a finished
 * band, darker; sealed is full ink (Rosette).
 */
const PREVIEW = { faint: 0.25, done: 0.65 };
const INK = { ink: "#0F5C5A", ink2: "#8FB3AA" };

/**
 * The seal before sealing (taste-9 ruling 2): the whole generic rosette (PREVIEW_SEED, never user data) at about 25 %
 * ink, never a hollow ring; each finished step darkens one band, outside in. A band darkens in (drawn) the first time it
 * shows in a session, then stays still on every later screen. Under 120 px the small "stamp" drawing, split the same way.
 */
function SealProgress({ c, size }: { c: LocalCase; size: number }) {
  const done = stepsDone(c.status, useHere());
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

/**
 * The seal at `size`: the real rosette once sealed, else the seal building band by band. `pending`: a sealed case whose
 * pack has not loaded yet: an empty place of the same size, never a generic "3 of 3" drawing that then swaps to the real
 * one (R5 review M8).
 */
export function SealMark({
  c,
  pack,
  size,
  animate = false,
  pending = false,
}: {
  c: LocalCase;
  pack: PackRecord | undefined;
  size: number;
  animate?: boolean;
  pending?: boolean;
}) {
  if (pack) return <Rosette hash={pack.sha256} variant={size >= 120 ? "full" : "stamp"} size={size} animate={animate} />;
  if (pending) return <span className="block" style={{ width: size, height: size }} data-seal-pending />;
  return <SealProgress c={c} size={size} />;
}

/**
 * The four steps under the seal (taste-10 ruling 1): a quiet checklist, each step done, now (the screen's own step, or
 * on the case home the step to do next) or to do; then the time left in the first hour, as in the header.
 */
function RailProgress({ c }: { c: LocalCase }) {
  const here = useHere();
  const states = stepStates(c.status, here);
  const { now: tick, g } = useGoldenHour(c);
  const time = !tick
    ? null
    : g.phase === "first"
      ? fmt(k.timeLeft, { time: g.text })
      : fmt(c.scamAt ? k.timeSincePaid : k.timeSinceOpened, { time: g.text });
  return (
    <div className="rail-progress">
      <ol className="rail-steps" aria-label={k.stepsLabel}>
        {STEPS.map((s, i) => {
          const state = states[i];
          return (
            <li key={s.path} data-state={state} aria-current={i === here ? "step" : undefined}>
              <span className="rail-step-icon" aria-hidden="true">
                {state === "done" && <Check size={14} weight="bold" />}
              </span>
              <span className="rail-step-name">{t.caseHome.rail.steps[s.status]}</span>
              <span className="rail-step-state">{k.state[state]}</span>
            </li>
          );
        })}
      </ol>
      {/* the header carries the timer for assistive tech; this is the same reading, seen beside the work. Not on the
          case home, whose hero is the clock itself (R6 review m3) */}
      {time && here >= 0 && (
        <p className="rail-time" aria-hidden="true" data-phase={g.phase}>
          {time}
        </p>
      )}
    </div>
  );
}

/**
 * The rail (from 1080 px): the seal and its one-line status (taste-9 ruling 1), then the steps and the time left
 * (taste-10 ruling 1); and the same seal as a 40 px mark beside the step tabs under 1080 (taste-9 ruling 3). `data`: the case's device data as the screen holds it (for the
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
  // sealed, but its pack not read yet: show no seal and no count until it is (R5 review M8)
  const pending = !pack && !data && c.status === "sealed";
  const hero = seal === "hero";
  const { el: markEl } = useContext(MarkTarget);
  const here = useHere();
  return (
    <>
      <InRail>
        <div className="rail" data-testid="evidence-rail">
          <div className={cn("rail-seal", hero && "rail-seal-hero")} data-rail-seal={pack ? "sealed" : pending ? "pending" : "open"}>
            <SealMark c={c} pack={pack} size={hero ? 240 : 200} animate={justSealed} pending={pending} />
            <p className="rail-seal-line">
              {pack ? fmt(k.sealed, { tsa: tsaShort(pack.tsa) }) : pending ? "\u00a0" : fmt(k.progress, { n: stepsDone(c.status, here), total: STEPS_TO_SEAL })}
            </p>
          </div>
          <RailProgress c={c} />
        </div>
      </InRail>
      {markEl && createPortal(<SealMark c={c} pack={pack} size={40} pending={pending} />, markEl)}
    </>
  );
}
