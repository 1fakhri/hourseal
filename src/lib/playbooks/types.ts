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

export type FormField = {
  label: string;
  from: FieldKey | Template;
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
  letters: Array<{ id: string; title: string; body: Template }>;
  deadlines: Array<{
    id: string;
    label: string;
    labelFallback?: string; // used when the start time is the stand-in (calledAt missing)
    rule: DeadlineRule;
    from?: "openedAt" | "scamAt" | "calledAt";
  }>;
  uploadLimitBytes: number;
  verifyNote: string;
};

export type TimelineEvent = { at: string; actor: string; summary: string };
export type CaseMeta = {
  country: CountryCode;
  role: "victim" | "family";
  tz: string;
  openedAt: string; // ISO
  scamAt?: string; // ISO
  calledAt?: string; // ISO: set when the user taps "I've called 1930"
  timeline?: TimelineEvent[]; // from the extraction
};

export type RenderedLine = { text: string; missing: boolean; note?: string };
export type RenderedField = { label: string; value: string; missing: boolean; help?: string; note?: string; optional?: boolean };
export type RenderedForm = {
  id: string;
  title: string;
  notes?: string[];
  steps: Array<{ title: string; fields: RenderedField[] }>;
};
export type RenderedPlaybook = {
  id: CountryCode;
  channelName: string;
  callCard?: { number: "1930"; lines: RenderedLine[] };
  forms: RenderedForm[];
  letters: Array<{ id: string; title: string; text: string; missing: boolean }>;
  deadlines: Array<{ id: string; label: string; due: string; approx?: boolean }>; // due is an ISO instant
  uploadLimitBytes: number;
  verifyNote: string;
};
