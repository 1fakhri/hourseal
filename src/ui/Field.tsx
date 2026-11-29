import { useId, type ReactNode } from "react";

export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

export function Field({
  label,
  help,
  error,
  children,
}: {
  label: string;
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
      <label htmlFor={id} className="text-[17px] font-semibold leading-[26px] text-ink">
        {label}
      </label>
      {help && (
        <p id={helpId} className="text-small text-ink-secondary">
          {help}
        </p>
      )}
      {typeof children === "function" ? children(props) : children}
      {error && (
        <p id={errorId} role="alert" className="text-small font-medium text-mismatch">
          {error}
        </p>
      )}
    </div>
  );
}
