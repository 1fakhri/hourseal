"use client";
import { useEffect, useState, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import { CaseSeal } from "@/components/seal/CaseSeal";
import { useReducedMotion } from "@/ui/client";
import { StepList } from "./step";

const k = t.pack;

/** Marks pressed by the end of each step (hashing, the timestamp authority, sealed), and the time each mark takes. */
const PRESS = [
  { upto: 32, ms: 19 },
  { upto: 63, ms: 80 },
  { upto: 64, ms: 19 },
] as const;

/** The pressed edge comes in over the circle (seal.css `seal-edge-in`), then the whole seal holds a moment. */
const EDGE_MS = 200;
const HOLD_MS = 450;

/**
 * How many of the seal's 64 marks are pressed while sealing (direction §7): one at a time in hash order, quickly while
 * the files are hashed, then slowly while the timestamp authority answers, never past what the real step has reached;
 * the last mark once sealed. Under reduced motion each step's marks show at once.
 */
function usePress(step: number, failed: boolean): number {
  const reduce = useReducedMotion();
  const { upto, ms } = PRESS[Math.min(Math.max(step, 0), 2)];
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduce || failed || n >= upto) return;
    const id = window.setTimeout(() => setN((x) => Math.min(upto, x + 1)), ms);
    return () => window.clearTimeout(id);
  }, [n, upto, ms, reduce, failed]);
  return reduce ? Math.max(n, upto) : n;
}

/**
 * The sealing page (sealing.html): "Sealing your evidence", the three steps on rules (Hashing your files, Contacting the
 * timestamp authority, Sealed) and what a timestamp authority is; beside them the 260 px seal pressing mark by mark
 * from the fingerprint as it is made, in ink (it holds, in petrol, only once sealed). `hash`: the fingerprint once the
 * files are hashed (until then the marks are even). `children`: what went wrong, with Try again.
 */
export function SealProgress({
  step,
  failed,
  hash,
  files,
  onPressed,
  children,
}: {
  step: number;
  failed?: boolean;
  hash?: string;
  files: number;
  /** once sealed and the seal is whole: all 64 marks, the edge pressed, held a moment (at once under reduced motion) */
  onPressed?: () => void;
  children?: ReactNode;
}) {
  const upto = usePress(step, !!failed);
  const reduce = useReducedMotion();
  const whole = step >= 2 && upto >= 64 && !failed;
  useEffect(() => {
    if (!whole || !onPressed) return;
    if (reduce) return onPressed();
    const id = window.setTimeout(onPressed, EDGE_MS + HOLD_MS);
    return () => window.clearTimeout(id);
  }, [whole, reduce, onPressed]);
  return (
    <div className="sealing">
      <div className="sealing-main">
        <h1 className="app-h1">{k.sealing}</h1>
        <p className="app-lead">{k.sealingLead}</p>
        <StepList
          label={k.progressLabel}
          steps={k.steps}
          current={step}
          failed={failed}
          states={{ done: t.evidence.extract.done, current: t.evidence.extract.current, upcoming: t.evidence.extract.upcoming }}
          meta={[fmt(files === 1 ? k.hashMeta.one : k.hashMeta.many, { n: files }), undefined, undefined]}
        />
        {children}
        <p className="small sealing-note">{k.explainer}</p>
      </div>
      <figure className="sealing-seal">
        <CaseSeal hash={hash ?? "8".repeat(64)} size={260} upto={upto} animate="press" />
        <figcaption className="small">{k.pressing}</figcaption>
      </figure>
    </div>
  );
}
