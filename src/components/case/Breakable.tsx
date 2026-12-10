import { Fragment } from "react";
import { breakSegments } from "@/lib/case/breaks";

/**
 * An identifier (a UPI ID, an e-mail, a URL, a reference) with a break opportunity after each "@", ".", "/", "-" or "_"
 * (U6 item 5): a narrow line breaks there first, and only a piece still longer than the line breaks anywhere (the
 * element's own overflow-wrap). <wbr> adds no character: the text, a copy and a seal are exactly the value.
 */
export function Breakable({ value }: { value: string }) {
  const segs = breakSegments(value);
  return (
    <>
      {segs.map((s, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {s}
        </Fragment>
      ))}
    </>
  );
}
