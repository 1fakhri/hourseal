import { useId, type ReactNode } from "react";
import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";

export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

/**
 * The text input look: 52 px, a 1.5 px outline (the only thin outline in the system), brand on focus, red when invalid.
 * For `<input>`, `<select>` and `<textarea>`.
 */
export const inputClass = "input";

/**
 * A labelled control: the label above (`question`: set as a form question), an optional help line, the control, then
 * the error (icon + text) under it.
 */
export function Field({
  label,
  help,
  error,
  question = false,
  children,
}: {
  label: string;
  /** the label is a form question, set like a ChoiceGroup legend (`.q`) */
  question?: boolean;
  help?: string;
  error?: string;
  children: ReactNode | ((props: FieldControlProps) => ReactNode);
}) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [help && helpId, error && errorId].filter(Boolean).join(" ") || undefined;
  const props: FieldControlProps = {
    id,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={question ? "q" : "text-[17px] font-semibold leading-[26px] text-ink"}>
        {label}
      </label>
      {help && (
        <p id={helpId} className="-mt-1 text-small text-ink-2">
          {help}
        </p>
      )}
      {typeof children === "function" ? children(props) : children}
      {error && (
        <p id={errorId} role="alert" className="flex items-center gap-2 text-small font-medium text-red">
          <WarningOctagon size={20} aria-hidden="true" className="shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
