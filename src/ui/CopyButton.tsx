"use client";
import { useEffect, useRef, useState } from "react";
import { fmt, t } from "@/i18n";
import { cn } from "./cn";
import { Icon } from "./Icon";

/**
 * The one copy pattern (v3 `.textbtn` / the summary rows' `.act`): a text action in ink, the copy icon, then a label that
 * says what is copied ("Copy the script"). On click it writes `text` to the clipboard; the icon becomes a check and the
 * label "Copied", still in ink (no green in HourSeal's own UI), for 2 s, and a polite live region announces
 * "Copied {what}". `label` is the visible label (default "Copy"); `what` names the thing: for screen readers after a
 * bare "Copy" ("Copy" + " UTR" reads "Copy UTR"), and in the announcement. At least 48 px tall on a phone (R8).
 */
export function CopyButton({
  text,
  label = t.app.copy,
  what,
  className,
  disabled,
  describedBy,
  testId,
}: {
  /** the text to copy, or a function that reads it at click time */
  text: string | (() => string);
  label?: string;
  what?: string;
  className?: string;
  /** a copy that must wait (the letter, until its story is read): say why with `describedBy` */
  disabled?: boolean;
  describedBy?: string;
  testId?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <button
        type="button"
        onClick={copy}
        disabled={disabled}
        aria-describedby={describedBy}
        data-testid={testId}
        data-done={copied || undefined}
        className={cn("copy", className)}
      >
        <Icon name={copied ? "check" : "copy"} size={16} />
        <span className="copy-label">{copied ? t.app.copied : label}</span>
        {what && !copied && label === t.app.copy && (
          <>
            {" "}
            <span className="sr-only">{what}</span>
          </>
        )}
      </button>
      {/* a sibling, so the button's own name never takes the announcement in ("Copied Copied UTR") */}
      <span aria-live="polite" className="sr-only">
        {copied ? (what ? fmt(t.app.copiedWhat, { what }) : t.app.copied) : ""}
      </span>
    </>
  );
}
