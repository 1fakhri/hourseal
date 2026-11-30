export type Status = "ok" | "mismatch" | "needs-check";
/** `other`: on a mismatch, the other source's value it was compared with (the chat's amount or time), as written. */
export type CheckResult = { status: Status; reason?: string; notes?: string[]; other?: string };
