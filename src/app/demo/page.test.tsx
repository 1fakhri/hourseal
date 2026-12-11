// U9 item 4 (mock-judge round 1, fix item 7): /demo says what you walk away with. The hands-on tester: "The /demo page
// itself does not state what HourSeal produces, only 'Try the demo case'".
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import DemoPage from "./page";

// the page's own copy only: the shell and the chooser have their own tests
vi.mock("@/components/shell/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/shell/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("./DemoChooser", () => ({ DemoChooser: () => null }));

describe("/demo (U9)", () => {
  it("says, under the lead, what you get: each country's report filled in and a sealed pack anyone can check", () => {
    render(<DemoPage />);
    const line = screen.getByText(/^In a few minutes/);
    expect(line).toHaveTextContent("1930");
    expect(line).toHaveTextContent("cybercrime.gov.in");
    expect(line).toHaveTextContent("IASC");
    expect(line).toHaveTextContent(/sealed evidence pack anyone can check/);
    // right after the lead, in its style
    const lead = screen.getByText(/^Pick a scam\./);
    expect(lead.nextElementSibling).toBe(line);
    expect(line.className).toBe(lead.className);
  });
});
