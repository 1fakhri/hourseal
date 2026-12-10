// Amounts in the model's free text (tactic, narrative, timeline summaries) in one format per currency, as the app
// itself shows them: INR "₹2,40,000" (Indian grouping), IDR "Rp 150.000.000" (dots). The model mixes "Rs 2,40,000" with
// "₹49,999.00" in one text (U7 N3), so this is done after it answers rather than trusted to the prompt. Format only:
// the digits are re-grouped, never changed; a non-zero decimal part is kept, and anything not clearly an amount
// (including an Indonesian decimal comma) is left as written.

// Only a valid grouping is read as one number: Western (1,500,000), Indian (2,40,000) or ungrouped digits. Anything
// else ("5000,6000", "1,2", "12,34") is left as written, so two numbers are never merged into one.
const INR = /(?<![\p{L}\p{N}])(?:Rs\.?|INR|₹)\s?(\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)(\.\d+)?(?!\d|,\d)/gu;
const IDR = /(?<![\p{L}\p{N}])(?:Rp\.?|IDR)\s?(\d+(?:\.\d{3})*)(?![,.]?\d)/gu;

function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  return digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + digits.slice(-3);
}

export function formatAmountsInText(text: string): string {
  return text
    .replace(INR, (_m, int: string, dec?: string) => {
      const digits = int.replace(/,/g, "").replace(/^0+(?=\d)/, "");
      const keep = dec && /[1-9]/.test(dec) ? dec : "";
      return `₹${groupIndian(digits)}${keep}`;
    })
    .replace(IDR, (_m, num: string) => {
      const digits = num.replace(/\./g, "").replace(/^0+(?=\d)/, "");
      return `Rp ${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
    });
}
