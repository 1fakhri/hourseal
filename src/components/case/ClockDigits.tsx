import { Fragment } from "react";

/**
 * A clock reading such as "41:12" in the display face's tabular figures. The colon sits in its own span (`data-colon`)
 * so its spacing can be tuned per face; Anek Latin's colon is already narrow (0.22 em against 0.51 em digits), so it
 * needs no pull-in (the old mono face did), and no glyph overlaps another. The text stays "41:12" for copy and screen
 * readers. A reading without a colon ("1 h 23 m") is unchanged.
 */
export function ClockDigits({ text }: { text: string }) {
  return (
    <>
      {text.split(":").map((part, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span data-colon>
              :
            </span>
          )}
          {part}
        </Fragment>
      ))}
    </>
  );
}
