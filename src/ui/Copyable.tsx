"use client";
import { cn } from "./cn";
import { CopyButton } from "./CopyButton";

/** A value the user copies, with the one copy pattern beside it. `mono`: a standalone identifier (UTR, UPI ID, hash). */
export function Copyable({ value, mono = false, label }: { value: string; mono?: boolean; label?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className={cn("select-all wrap-any", mono && "mono text-[16px]")}>{value}</span>
      <CopyButton text={value} what={label} />
    </span>
  );
}
