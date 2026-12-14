import { HOURGLASS, MARK_PATH } from "@/lib/seal/shape";

/**
 * The HourSeal mark (design-direction-v3 §1): a wax seal pressed from a fixed seed, the hourglass in its middle.
 * "brand": the petrol blob with a white hourglass, on white. "reverse": a white blob with a petrol hourglass, for the
 * petrol field. The same drawing is the favicon (app/icon.svg). Decorative: the wordmark or the link's label names it.
 */
export function LogoMark({ size = 28, tone = "brand" }: { size?: number; tone?: "brand" | "reverse" }) {
  const [blob, glass] = tone === "brand" ? ["#0c5563", "#ffffff"] : ["#ffffff", "#0c5563"];
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} aria-hidden="true" focusable="false" className="mark shrink-0">
      <path className="mk" d={MARK_PATH} fill={blob} />
      <path className="mk-g" d={HOURGLASS} fill={glass} />
    </svg>
  );
}
