import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { buttonClass } from "@/ui/Button";
import { ActionBar } from "./ActionBar";

vi.mock("next/link", () => ({ default: ({ href, ...p }: { href: string }) => <a href={href} {...p} /> }));

// Task 9a, carried item 10: a count of 0 is a count, never a stray "0" in the row; Back as a link is the quiet button.
describe("ActionBar", () => {
  it("a count of 0 sits in its note, never as a bare 0 in the row", () => {
    const { container } = render(<ActionBar count={0} primary={<button type="button">Go</button>} />);
    const row = container.querySelector(".actionbar-row")!;
    const bare = [...row.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    expect(bare.map((n) => n.textContent)).toEqual([]);
    expect(row.querySelector(".count")).toHaveTextContent(/^0$/);
  });

  it("no count: no note at all", () => {
    const { container } = render(<ActionBar primary={<button type="button">Go</button>} />);
    expect(container.querySelector(".count")).toBeNull();
  });

  it("Back as a link has the quiet button's classes (buttonClass)", () => {
    const { getByRole } = render(<ActionBar back={{ label: "Back", href: "/case/c1" }} primary={<button type="button">Go</button>} />);
    expect(getByRole("link", { name: "Back" }).className).toBe(buttonClass({ variant: "quiet" }));
  });

  // V3 final review (parked minor, fixed after): on a sample case the phone-only "Call 1930" in the bar says it is a sample
  it("a phone note sits above the row, its own line, never inside the row", () => {
    const { container } = render(<ActionBar phoneNote="This is a sample case." primary={<button type="button">Go</button>} />);
    const note = container.querySelector(".actionbar-note")!;
    expect(note).toHaveTextContent("This is a sample case.");
    expect(container.querySelector(".actionbar-row .actionbar-note")).toBeNull();
  });

  it("no phone note: no note line", () => {
    const { container } = render(<ActionBar primary={<button type="button">Go</button>} />);
    expect(container.querySelector(".actionbar-note")).toBeNull();
  });
});
