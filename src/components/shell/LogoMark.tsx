import { Rosette } from "@/components/seal/Rosette";
import { MARK_SEED } from "@/lib/seal/rosette";

/**
 * The HourSeal mark: the rosette's own line work (fixed seed, 6 lobed lines and a border), unfilled, with the
 * hourglass in negative space. Brand ink, no tile behind it. The same drawing is the favicon (app/icon.svg).
 * Decorative: the wordmark (or the link's label) carries the name.
 */
export function LogoMark({ size = 34 }: { size?: number }) {
  return <Rosette hash={MARK_SEED} variant="mark" size={size} className="shrink-0" />;
}
