import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon";
import { cn } from "./cn";

/**
 * A question with radio answers (v3 `.choice-set`): a fieldset whose legend is the question, then the answers as
 * full-width rows with an inset radio. The legend is a question (`.q`), marked up as an h2 unless `legendAs` says
 * otherwise. `error` shows under the rows (icon + text) and marks every radio red.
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
      {hint && <p className="hint">{hint}</p>}
      <div className="choice-set">{children}</div>
      {error && (
        <p id={errorId} className="field-error">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * One answer: a full-width row (60 px, 64 px on a phone) with an inset radio (a native input, visually hidden, inside
 * the label). The row takes a 2 px ink ring and the radio fills when chosen; focus outlines the row. `hint` is the
 * quieter second part ("The 1930 helpline and cybercrime.gov.in"). Amounts inside `children` go in `<span className="n">`.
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
      <span className="rd" aria-hidden="true" />
      <span className="min-w-0">
        <span id={`${uid}-t`} className="c-main">
          {children}
        </span>
        {hint && (
          <span id={`${uid}-d`} className="c-sub">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}
