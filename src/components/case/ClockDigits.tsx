import { Fragment } from "react";

/**
 * A clock reading such as "41:12", with the colon pulled in. The mono colon's side bearings are as wide as a digit's,
 * so at display sizes "41:12" reads as "41 : 12"; negative margins (in em, so every size gets the same look) close
 * the gaps. The text stays "41:12" for copy and screen readers. A reading without a colon ("1 h 23 m") is unchanged.
 */
export function ClockDigits({ text }: { text: string }) {
  return (
    <>
      {text.split(":").map((part, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span data-colon className="mx-[-0.14em]">
              :
            </span>
          )}
          {part}
        </Fragment>
      ))}
    </>
  );
}
