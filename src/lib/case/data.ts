// What the core-loop screens keep on the device for one case (IndexedDB slots), and the helpers that read
// it. Nothing here is sent anywhere: the server only ever sees the tokenized request and the manifest.
import type { ExtractionInput, ExtractionResult } from "@/lib/ai/schema";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import type { Manifest } from "@/lib/pack/manifest";
import { chronologyContext, eventText, type ChronologyEvent } from "@/lib/playbooks/render";

const timelineOf = (events: Array<ChronologyEvent & { actor: string }>, country: string) => {
  const ctx = chronologyContext(events, country);
  return events.map((e) => ({ at: e.at, actor: e.actor, summary: eventText(e, ctx) }));
};
import type { CaseMeta, RenderedPlaybook } from "@/lib/playbooks/types";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { displayTimeline, type ReviewField } from "@/lib/review/buildFields";
import { normalizeReviewState, type ReviewState } from "@/lib/review/model";
import { getJson, listFiles, type LocalCase, type LocalFile } from "@/lib/store/db";

export type ChatSlot = {
  fileId: string;
  messages: ChatMessage[];
  senders: string[];
  dateOrder: "dmy" | "mdy";
  /** the export's dates read either way: the user picks the order */
  ambiguous: boolean;
  orderChosen: boolean;
  /** the real name of the sender the user marked as the victim; unset (or "", saved before S2b) = not chosen yet: the
   *  chat is not read until they choose (lib/case/victim) */
  victim?: string;
  mediaCount: number;
};

export type ReceiptSlot = {
  fileId: string;
  fields: ReceiptFields;
  /** the size of the image OCR read (bounding boxes are in these pixels) */
  width: number;
  height: number;
  /** OCR could not read it: the file stays as evidence, with no fields */
  failed?: true;
};

export type ExtractionSlot = {
  result: ExtractionResult;
  /** the tokenized input as sent (device only): the review recomputes the rules' payments from it when needed */
  input?: ExtractionInput;
  at: string;
  ms: number;
  windowed: boolean;
  kept: number;
  total: number;
  /** the files this extraction used: adding or removing one asks for a new extraction */
  fileIds: string[];
};

export type PackRecord = {
  version: number;
  packId: string;
  slug: string;
  tsa: string;
  tsaTime: string;
  tsr: string;
  sha256: string;
  manifest: Manifest;
  fieldsSalt: string; // device only: recomputes fieldsSha256 with the fields below (printed in the PDF)
  fileIds: string[];
  fields: ReviewField[];
  rendered: RenderedPlaybook;
  sealedAt: string; // device clock
};

export type CaseData = {
  files: LocalFile[];
  chat?: ChatSlot;
  receipts: ReceiptSlot[];
  extraction?: ExtractionSlot;
  map: TokenMap;
  review: ReviewState;
  fields?: ReviewField[];
  packs: PackRecord[];
};

export async function loadCaseData(caseId: string): Promise<CaseData> {
  const [files, chat, receipts, extraction, map, review, fields, packs] = await Promise.all([
    listFiles(caseId),
    getJson<ChatSlot>(caseId, "chat"),
    getJson<ReceiptSlot[]>(caseId, "receipts"),
    getJson<ExtractionSlot>(caseId, "extraction"),
    getJson<TokenMap>(caseId, "tokenMap"),
    getJson<ReviewState>(caseId, "review"),
    getJson<ReviewField[]>(caseId, "fields"),
    getJson<PackRecord[]>(caseId, "packs"),
  ]);
  return {
    files,
    chat,
    receipts: receipts ?? [],
    extraction,
    map: map ?? new Map(),
    review: normalizeReviewState(review),
    fields,
    packs: packs ?? [],
  };
}

/** The receipts in the order their files were added (the first is the one sent with the AI request). */
export function orderedReceipts(d: Pick<CaseData, "files" | "receipts">): ReceiptSlot[] {
  const at = new Map(d.files.map((f) => [f.id, f.addedAt]));
  return d.receipts.filter((r) => at.has(r.fileId)).sort((a, b) => at.get(a.fileId)!.localeCompare(at.get(b.fileId)!));
}

/** The extraction still matches the files on the device (none added or removed since). */
export function extractionCurrent(d: Pick<CaseData, "files" | "extraction">): boolean {
  if (!d.extraction) return false;
  const now = d.files.map((f) => f.id).sort().join(",");
  return [...d.extraction.fileIds].sort().join(",") === now;
}

/** The latest sealed pack, when it covers exactly the files on the device now. */
export function currentPack(d: Pick<CaseData, "files" | "packs">): PackRecord | undefined {
  const last = d.packs.at(-1);
  if (!last) return undefined;
  const now = d.files.map((f) => f.id).sort().join(",");
  return [...last.fileIds].sort().join(",") === now ? last : undefined;
}

/** What a seal prints from the details: each detail's value (and its machine code), by id. Confirm marks don't count. */
const printed = (fields: ReviewField[]) =>
  fields
    .map((f) => `${f.id}\u0000${f.value}\u0000${f.code ?? ""}`)
    .sort()
    .join("\u0001");

/** The details changed after this pack was sealed (the story was edited, a number fixed, a suspect taken out). */
export function fieldsChangedSince(pack: Pick<PackRecord, "fields">, fields: ReviewField[] | undefined): boolean {
  return !!fields && printed(pack.fields) !== printed(fields);
}

export function caseMetaOf(c: LocalCase, extraction: ExtractionSlot | undefined, map: TokenMap, chat?: ChatSlot): CaseMeta {
  const first = chat?.messages.find((m) => !m.system)?.at;
  return {
    country: c.country,
    role: c.role,
    tz: c.tz,
    openedAt: c.openedAt,
    ...(c.scamAt ? { scamAt: c.scamAt } : {}),
    ...(c.calledAt ? { calledAt: c.calledAt } : {}),
    ...(first ? { chatStart: first } : {}),
    ...(extraction
      ? { timeline: timelineOf(displayTimeline(extraction.result, map).events, c.country) }
      : {}),
  };
}

/**
 * The public origin verify links are built from: NEXT_PUBLIC_SITE_URL when set; else the origin the user opened the
 * app on (the deployed domain, e.g. hourseal.vercel.app; local development stays local); else, off the
 * browser, the Vercel production domain. A deployed build never links to localhost.
 */
export function siteOrigin(): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (site) return site;
  if (typeof window !== "undefined") return window.location.origin;
  const prod = process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return prod ? `https://${prod}` : "https://hourseal.vercel.app";
}

export const verifyUrlOf = (slug: string) => `${siteOrigin()}/verify/${slug}`;

/** "hourseal.vercel.app/verify/HN_S_v…": the link as shown next to its Copy button (the full link is copied). */
export function shortVerifyUrl(url: string): string {
  const m = /^https?:\/\/([^/]+)\/verify\/(.+)$/.exec(url);
  if (!m) return url.replace(/^https?:\/\//, "");
  return `${m[1]}/verify/${m[2].length > 8 ? `${m[2].slice(0, 6)}…` : m[2]}`;
}
