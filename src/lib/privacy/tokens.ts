// The one definition of a token: `[KIND-n]`, with a counter of 1 to 6 digits (security-recipes §7: one parser for
// one decision). The detector, the tokenizer, the guard, the request/response schemas, the model-output checks,
// the rules engine and the UI all build their token regexes from these constants.
// The kind list is additive: new kinds go at the end, existing ones never change meaning.

// UI gate 2 (M1): CASE (a police case, FIR or complaint number written with slashes, "MCC/2026/11842") and REF (a
// payment reference, in both countries) were added. UTR is no longer emitted (REF replaced it); it stays a kind so a
// token map stored before the change still reads.
export const TOKEN_KINDS = ["UPI", "IFSC", "ACC", "UTR", "PH", "NIK", "EMAIL", "NAME", "OTP", "AADHAAR", "PAN", "CASE", "REF"] as const;
export type Kind = (typeof TOKEN_KINDS)[number];

/** `UPI|IFSC|…` for use inside a group. */
export const TOKEN_KIND_SRC = TOKEN_KINDS.join("|");
/** A token as tokenize() emits it. */
export const TOKEN_SRC = String.raw`\[(?:${TOKEN_KIND_SRC})-\d{1,6}\]`;
/** Anything token-shaped, including kinds we never emit ("[FOO-1]") and long counters: model output naming one is refused. */
export const TOKENISH_SRC = String.raw`\[[A-Za-z]{2,8}-\d+\]`;
/** The largest counter TOKEN_SRC accepts. */
export const MAX_TOKEN_COUNTER = 999_999;
