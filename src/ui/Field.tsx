import { useId, type ReactNode } from "react";
import { Icon } from "./Icon";

export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

/**
 * The text input look (v3 `.input`): 52 px, radius 10, an inset 1 px line-2 border, the petrol focus ring, red when
 * invalid. For `<input>`, `<select>` and `<textarea>`.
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
      <label htmlFor={id} className={question ? "q" : "field-label"}>
        {label}
      </label>
      {help && (
        <p id={helpId} className="hint -mt-1">
          {help}
        </p>
      )}
      {typeof children === "function" ? children(props) : children}
      {error && (
        <p id={errorId} role="alert" className="field-error">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </div>
  );
}
