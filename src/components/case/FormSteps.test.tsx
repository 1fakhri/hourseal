import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NOT_FOUND } from "@/lib/playbooks/render";
import { FormSteps } from "./FormSteps";

const form = (optional: boolean) => ({
  id: "portal",
  title: "Portal",
  steps: [{ title: "Suspect details", fields: [{ label: "Suspect bank", value: NOT_FOUND, missing: true, ...(optional ? { optional: true } : {}) }] }],
});

describe("FormSteps", () => {
  it("tints a missing required value and asks the user to check the receipt", () => {
    render(<FormSteps form={form(false)} />);
    const row = screen.getByText("Suspect bank").closest("li")!;
    expect(row).toHaveAttribute("data-missing", "required");
    expect(row.className).toMatch(/bg-check-wash/);
    expect(screen.getByText("Not found — check your receipt")).toBeInTheDocument();
  });

  it("an optional value that is not there is not flagged (a UPI-only case has no suspect bank)", () => {
    render(<FormSteps form={form(true)} />);
    const row = screen.getByText("Suspect bank").closest("li")!;
    expect(row).toHaveAttribute("data-missing", "optional");
    expect(row.className).not.toMatch(/bg-check-wash/);
    expect(screen.getByText("Not on your receipt or chat — leave it empty")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });
});
