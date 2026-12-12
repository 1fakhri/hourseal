import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "./cn";

/**
 * A question with radio answers (handoff "Radio choice", taste-6 ruling 6): a fieldset whose legend is the question,
 * then one flush column of radio rows at the content edge. The legend is a question (`.q`: the display face at h3
 * size), marked up as an h2 unless `legendAs` says otherwise.
 * `error` shows under the rows (icon + text) and marks every ring red.
 */
export function ChoiceGroup({
  legend,
  legendAs: Legend = "h2",
  hint,
  error,
  errorId,
  className,
  children,
}: {
  legend: ReactNode;
  legendAs?: "h2" | "h3" | "span";
  hint?: ReactNode;
  error?: string;
  errorId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={cn("m-0 min-w-0 border-0 p-0", className)}>
      <legend className="p-0">
        <Legend className="q">{legend}</Legend>
      </legend>
      {hint && <p className="mt-1 text-small text-ink-2">{hint}</p>}
      <div className="choices mt-2">{children}</div>
      {error && (
        <p id={errorId} className="mt-1 flex items-center gap-2 text-small font-medium text-red">
          <WarningOctagon size={20} aria-hidden="true" className="shrink-0" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * One answer: a sentence with a radio (a native input, visually hidden, inside the label), Mukta 500 18/26. The ring
 * fills with ink when chosen; hover gives it a halo; focus outlines the row. `hint` is a second line in ink-2 (the
 * channel under a country). Amounts inside `children` go in `<span className="n">` for tabular figures.
 */
export function Choice({
  children,
  hint,
  invalid = false,
  className,
  ...input
}: { children: ReactNode; hint?: ReactNode; invalid?: boolean; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children">) {
  const uid = useId();
  return (
    <label className={cn("choice", className)} data-invalid={invalid || undefined}>
      <input
        {...input}
        type="radio"
        aria-labelledby={hint ? `${uid}-t` : undefined}
        aria-describedby={cn(hint ? `${uid}-d` : undefined, input["aria-describedby"]) || undefined}
      />
      <span className="choice-dot" aria-hidden="true" />
      <span className="min-w-0">
        <span id={`${uid}-t`}>{children}</span>
        {hint && (
          <span id={`${uid}-d`} className="choice-hint">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}
