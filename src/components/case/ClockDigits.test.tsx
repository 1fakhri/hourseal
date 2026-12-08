import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ClockDigits } from "./ClockDigits";

describe("ClockDigits (F5 M11)", () => {
  it('reads "47:00": the colon sits in its own pulled-in span, the text stays whole', () => {
    const { container } = render(<span>{<ClockDigits text="47:00" />}</span>);
    expect(container.textContent).toBe("47:00");
    const colon = container.querySelector("[data-colon]");
    expect(colon?.textContent).toBe(":");
    expect(colon?.className).toMatch(/-?mx-\[-0\.\d+em\]/);
  });

  it("leaves a reading without a colon as it is", () => {
    const { container } = render(<span>{<ClockDigits text="1 h 23 m" />}</span>);
    expect(container.textContent).toBe("1 h 23 m");
    expect(container.querySelector("[data-colon]")).toBeNull();
  });
});
