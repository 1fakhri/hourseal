// Shapes for /api/extract: the tokenized request, the model output and the result returned to the
// device. The zod schemas are the source of truth; GEMINI_RESPONSE_SCHEMA mirrors their structure
// with the JSON Schema keywords Gemini's structured output supports. Array bounds are left out of
// it on purpose: nested minItems/maxItems make Gemini refuse the schema ("too many states"); the
// zod parse afterwards enforces them, plus lengths, patterns and token shapes.
import { z } from "zod";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import { TOKEN_KINDS, TOKEN_SRC } from "@/lib/privacy/tokens";

/** Scam types shared by both playbooks (India and Indonesia). */
export const SCAM_TYPES = [
  "digital_arrest",
  "fake_bank_cs",
  "fake_courier",
  "investment",
  "job_task",
  "loan_app",
  "family_impersonation",
  "marketplace",
  "other",
] as const;
export type ScamType = (typeof SCAM_TYPES)[number];

export const RECEIPT_KEYS = [
  "amount",
  "currency",
  "time",
  "ref",
  "payee",
  "payer",
  "bank",
  "account",
  "payeeName",
  "payerName",
  "payerBank",
  "payerAccount",
] as const satisfies readonly (keyof ReceiptFields)[];
export type ReceiptKey = (typeof RECEIPT_KEYS)[number];

export const ACTORS = ["victim", "scammer", "bank", "other"] as const;
// CASE: a slash-style case number is still listed for the user to decide (the scammer writes the chat, so the
// tokenizer's reading of it decides nothing; the review asks, preselecting "Not the scammer's")
export const SUSPECT_KINDS = ["UPI", "ACC", "PH", "NAME", "CASE"] as const;
export const CURRENCIES = ["INR", "IDR"] as const;

/** Every token kind tokenize() emits, and the one token pattern `[KIND-n]` (defined in src/lib/privacy/tokens). */
export { TOKEN_KINDS, TOKEN_SRC };
const TOKEN_RE = new RegExp(`^${TOKEN_SRC}$`);

export const MAX_CHAT_CHARS = 12_000;
/** Model timelines are cut to this many events (the prompt asks for at most this many). */
export const MAX_MODEL_TIMELINE = 15;

/**
 * How far a chat amount may be from a receipt's and still be that receipt's payment when nothing but the receipt pairs
 * them: 0.1% of the receipt, at least one unit of the currency. ₹49,999 vs ₹50,000 pairs (a typo or a rounded figure);
 * ₹10,000 vs ₹49,999 never does. Used by the review's receipt pairing (pairReceipt, buildFields.ts).
 */
export const RECEIPT_TOLERANCE = 0.001;
export function closeToReceipt(v: string, receipt: string): boolean {
  const a = Math.round(Number(v) * 100);
  const b = Math.round(Number(receipt) * 100);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(100, Math.abs(b) * RECEIPT_TOLERANCE);
}
const MAX_RECEIPT_CHARS = 200;

// ---- request ----

const receiptShape = Object.fromEntries(
  RECEIPT_KEYS.map((k) => [k, z.string().max(MAX_RECEIPT_CHARS).optional()]),
) as Record<ReceiptKey, z.ZodOptional<z.ZodString>>;

export const ExtractionRequest = z
  .object({
    caseId: z.uuid(),
    country: z.enum(["in", "id"]),
    chat: z.string().max(MAX_CHAT_CHARS),
    receipt: z.object(receiptShape).strict(),
    // the sender token the user confirmed as "me" (optional; never treated as a suspect)
    victimSender: z.string().max(40).optional(),
  })
  .strict()
  .refine((r) => r.chat.trim() !== "" || Object.values(r.receipt).some((v) => v && v.trim() !== ""), {
    message: "empty",
  });
export type ExtractionRequest = z.infer<typeof ExtractionRequest>;
export type ExtractionInput = Pick<ExtractionRequest, "country" | "chat"> & {
  receipt: Partial<Record<ReceiptKey, string>>;
  victimSender?: string;
};

// ---- output ----

const Token = z.string().regex(TOKEN_RE);
const tokenOf = (...kinds: string[]) =>
  Token.refine((t) => kinds.some((k) => t.startsWith(`[${k}-`)), { message: "token kind" });
const SourceIds = z.array(z.string().max(40)).min(1).max(20);
const At = z.string().min(1).max(40);

export const ModelOutput = z.object({
  scamType: z.enum(SCAM_TYPES),
  tactic: z.string().min(1).max(400),
  timeline: z
    .array(
      z.object({
        at: At,
        actor: z.enum(ACTORS),
        summary: z.string().min(1).max(400),
        sourceIds: SourceIds,
      }),
    )
    .max(80),
  payments: z
    .array(
      z.object({
        amount: z.string().regex(/^\d{1,13}(?:\.\d{1,2})?$/),
        currency: z.enum(CURRENCIES),
        at: At.optional(),
        toToken: tokenOf("UPI", "ACC", "PH", "CASE").optional(),
        refToken: tokenOf("REF", "UTR", "ACC").optional(),
        sourceIds: SourceIds,
        // a victim-reported payment the deterministic rules found and the model left out (extract.ts): the victim
        // keeps or removes it
        needsReview: z.literal(true).optional(),
      }),
    )
    .max(20),
  suspects: z
    .array(
      z
        .object({
          token: Token,
          kind: z.enum(SUSPECT_KINDS),
          sourceIds: SourceIds,
          // first introduced by the victim's own messages: shown for the user to confirm or remove
          needsReview: z.literal(true).optional(),
        })
        .refine((s) => s.token.startsWith(`[${s.kind}-`), { message: "token kind" }),
    )
    .max(30),
  narrative: z.string().min(1).max(3000),
});
export type ModelOutput = z.infer<typeof ModelOutput>;

/** The rules protect up to this many of the victim's own chat payments (server-computed, not model output: H-1, S2b). */
export const MAX_RULE_PAYMENTS = 60;
/** "How much did you send here?" offers at most this many amounts, largest first (re-check X2). */
export const MAX_AMOUNT_CHOICES = 12;
const Amount = ModelOutput.shape.payments.element.shape.amount;
/**
 * A payment the deterministic rules read (rulesExtract). Only the rules set these extra fields; a model's output is
 * parsed as ModelOutput, which drops them, and the review reads them only from rules rows (composePayments):
 * - `amountBorrowed`: the victim's "paid" message states no amount, so the amount is another message's (the latest
 *   request before it); the review asks the victim how much they sent, offering `amountChoices`;
 * - `amountChoices`: the amounts the requests before it name (since the victim's previous payment), the borrowed first;
 * - `part`: a second (third …) amount the same message names ("₹20,000 and then ₹5,000 more"): always asked.
 */
export const RulePayment = ModelOutput.shape.payments.element.extend({
  amountBorrowed: z.literal(true).optional(),
  amountChoices: z.array(Amount).max(MAX_AMOUNT_CHOICES).optional(),
  part: z.number().int().min(1).max(20).optional(),
});
export type RulePayment = z.infer<typeof RulePayment>;

export const PROVIDERS = ["gemini", "groq", "rules"] as const;
export const ExtractionResult = ModelOutput.extend({
  // a rules result's own payments (up to MAX_RULE_PAYMENTS from the chat plus the receipt's); a model's stay at 20
  payments: z.array(RulePayment).max(MAX_RULE_PAYMENTS + 1),
  // a rules chronology quotes the chat: `quoted` and the sender's token `by` are set by rulesExtract only (a model's
  // output is parsed as ModelOutput, which drops them); the renderer writes the attribution from them (L-N1)
  timeline: z
    .array(
      ModelOutput.shape.timeline.element.extend({
        quoted: z.literal(true).optional(),
        by: z.string().regex(new RegExp(`^${TOKEN_SRC}$`)).optional(),
      }),
    )
    .max(80),
  provider: z.enum(PROVIDERS),
  // receipt identifier fields that were not tokens and so were not sent to the AI (route sets it)
  droppedFields: z.array(z.enum(RECEIPT_KEYS)).optional(),
  // the model's scam type differs from the deterministic rules' guess: the victim checks it (extract.ts)
  scamTypeReview: z.literal(true).optional(),
  // the deterministic rules' victim-reported chat payments (set by runExtraction on a model's result; a model's output
  // is parsed as ModelOutput, which drops it): each is the only source of its own payment row (composePayments, H-1)
  rulePayments: z.array(RulePayment).max(MAX_RULE_PAYMENTS).optional(),
  // the chat has more victim payments than MAX_RULE_PAYMENTS: the Check screen says so (S2b item 4)
  rulePaymentsOver: z.literal(true).optional(),
});
export type ExtractionResult = z.infer<typeof ExtractionResult>;

// ---- Gemini structured output (subset of JSON Schema) ----

const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
const sourceIdsJson = {
  type: "array",
  description: 'Ids of the supporting chat messages ("m12") or receipt fields ("receipt.amount").',
  items: { type: "string" },
};

export const GEMINI_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    scamType: { type: "string", enum: [...SCAM_TYPES] },
    tactic: str("One sentence: how the scammer pressured the victim."),
    timeline: {
      type: "array",
      description: "At most 15 key events, in time order.",
      items: {
        type: "object",
        properties: {
          at: str("ISO 8601 time of the source message, with offset."),
          actor: { type: "string", enum: [...ACTORS] },
          summary: str("One factual sentence."),
          sourceIds: sourceIdsJson,
        },
        required: ["at", "actor", "summary", "sourceIds"],
        propertyOrdering: ["at", "actor", "summary", "sourceIds"],
      },
    },
    payments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          amount: str('Digits with an optional 2-digit decimal part, no separators ("50000").'),
          currency: { type: "string", enum: [...CURRENCIES] },
          at: str("ISO 8601 time of the payment, if known."),
          toToken: str("Token of the receiving UPI ID, account or phone, if known."),
          refToken: str("Token of the UTR / reference number, if known."),
          sourceIds: sourceIdsJson,
        },
        required: ["amount", "currency", "sourceIds"],
        propertyOrdering: ["amount", "currency", "at", "toToken", "refToken", "sourceIds"],
      },
    },
    suspects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          // no "kind": the server derives it from the token prefix
          token: str("A UPI, ACC, PH or NAME token from the data, e.g. [UPI-1]."),
          sourceIds: sourceIdsJson,
        },
        required: ["token", "sourceIds"],
        propertyOrdering: ["token", "sourceIds"],
      },
    },
    narrative: str("3-6 factual sentences in the victim's first person, using tokens for identifiers."),
  },
  required: ["scamType", "tactic", "timeline", "payments", "suspects", "narrative"],
  propertyOrdering: ["scamType", "tactic", "timeline", "payments", "suspects", "narrative"],
} as const;
