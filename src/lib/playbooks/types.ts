import type { FieldKey } from "@/lib/review/buildFields";
import type { CountryCode } from "@/lib/checks/crossChecks";

/**
 * A string with `{token}` references the renderer fills from the confirmed fields:
 *   {payment.amount}      first value, formatted (money / time); {payment.amount*} all values joined
 *   {payment.time|clock}  speakable time ("9:41 PM today")
 *   {suspect.payee}       "UPI ID x / account y" built from suspect.upi + suspect.account (all of them)
 *   {meta.reporter} {meta.today} {meta.timeline}   case metadata
 * `{{double braces}}` are never touched: they are filled after the evidence pack is sealed.
 */
export type Template = string;

/** Instruction text per role: the UI says "you" to the victim and "they" to someone helping. */
export type RoleText = { victim: string; family: string };

export type FormField = {
  label: string;
  /** a value to copy: a field key or a template. Absent for a "Do this" row. */
  from?: FieldKey | Template;
  /** a "Do this" row: an instruction for the user, never a value to copy into the form */
  do?: RoleText;
  /** the same text in every per-account form: the forms after the first point back to Form 1 */
  shared?: boolean;
  help?: string;
  optional?: boolean;
  expand?: boolean; // `from` is a FieldKey: render one field per value (each gets its own copy button)
};
export type FormStep = { title: string; perPayment?: boolean; fields: FormField[] }; // perPayment: repeated once per payment in scope
export type FormDef = {
  id: string;
  title: string;
  perSuspectAccount?: boolean; // one rendered form per victim -> suspect account pair
  notes?: string[];
  steps: FormStep[];
};
export type DeadlineRule = { hours: number } | { workingDays: number };

export type Playbook = {
  id: CountryCode;
  channelName: string;
  callCard?: { number: "1930"; lines: Template[] };
  forms: FormDef[];
  /** lang: the document's language (the chronology for the Indonesian police is written in Indonesian). fillIns: blanks
   * the user always completes by hand (an acknowledgement number, a signature), listed above the letter. */
  letters: Array<{ id: string; title: string; body: Template; lang?: "en" | "id"; fillIns?: string[] }>;
  deadlines: Array<{
    id: string;
    label: string;
    labelFallback?: string; // used when the start time is the stand-in (calledAt missing)
    rule: DeadlineRule;
    from?: "openedAt" | "scamAt" | "calledAt";
  }>;
  uploadLimitBytes: number;
  verifyNote: string;
  /** A line (of the call card or a letter) that names {victim.account}, as it reads when the receipt shows the account
   *  only masked ("XXXX4821"): {last} is its last digits, and a {blank} is the full number for the user to fill in (it is
   *  listed under what the letter needs). Keyed by the line exactly as written above (U5 fix round 1). */
  maskedAccountLines?: Record<Template, string>;
};

export type TimelineEvent = { at: string; actor: string; summary: string };
export type CaseMeta = {
  country: CountryCode;
  role: "victim" | "family";
  tz: string;
  openedAt: string; // ISO
  scamAt?: string; // ISO
  calledAt?: string; // ISO: set when the user taps "I've called 1930"
  chatStart?: string; // ISO: the first message of the WhatsApp export (a fact from the chat, not AI wording)
  timeline?: TimelineEvent[]; // from the extraction
};

export type RenderedLine = { text: string; missing: boolean; note?: string };
/** kind "do": an instruction row (no copy button). sameAs: the same text as that form ("Form 1"). A missing value is "". */
export type RenderedField = {
  label: string;
  value: string;
  missing: boolean;
  help?: string;
  note?: string;
  optional?: boolean;
  kind?: "do";
  sameAs?: string;
  /** empty because the user has not read the AI's story or chronology yet (the screen says so) */
  unread?: boolean;
  /** empty because the user chose to leave their story out */
  leftOut?: boolean;
  /** empty because the receipt shows the account only masked ("XXXXXX7764"): a form needs the full number, so the
   *  screen asks for it with the last digits as a hint, and offers nothing to copy (U5 item 3) */
  masked?: { last: string; role: CaseMeta["role"] };
};
export type RenderedForm = {
  id: string;
  title: string;
  notes?: string[];
  /** `n`: the step's number on the official form (absent in records sealed before it was kept: its place then) */
  steps: Array<{ n?: number; title: string; fields: RenderedField[] }>;
};
export type RenderedPlaybook = {
  id: CountryCode;
  channelName: string;
  callCard?: { number: "1930"; lines: RenderedLine[] };
  forms: RenderedForm[];
  /** text: the document, with a blank (BLANK) for anything not known, never a UI string; needs: what the user must
   * fill in or check, shown above it */
  letters: Array<{ id: string; title: string; text: string; missing: boolean; needs: string[]; lang: "en" | "id" }>;
  /** due is an ISO instant; pending: it has not started yet (24 h from a 1930 call still to come) */
  deadlines: Array<{ id: string; label: string; due: string; approx?: boolean; pending?: true }>;
  uploadLimitBytes: number;
  verifyNote: string;
};
