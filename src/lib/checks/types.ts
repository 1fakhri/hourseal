export type Status = "ok" | "mismatch" | "needs-check";
export type CheckResult = { status: Status; reason?: string; notes?: string[] };
