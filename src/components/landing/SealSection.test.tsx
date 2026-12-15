// Ruling R2: "Check the sample seal" in the seal section opens the permanent sample pack's verify page, one click.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { t } from "@/i18n";
import { SAMPLE_VERIFY_ID } from "@/lib/sample";
import { SealSection } from "./SealSection";

describe("SealSection (R2)", () => {
  it("links the sample seal from the RFC 3161 row, once", () => {
    render(<SealSection />);
    const links = screen.getAllByRole("link", { name: t.landing.seal.sample });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", `/verify/${SAMPLE_VERIFY_ID}`);
    expect(links[0]).toHaveClass("link");
    const row = links[0].closest("div")!;
    expect(within(row).getByText(t.landing.seal.specs[0].term)).toBeInTheDocument();
  });

  it("the sample id is a verify slug", () => {
    expect(SAMPLE_VERIFY_ID).toMatch(/^[A-Za-z0-9_-]{22,}$/);
  });
});
