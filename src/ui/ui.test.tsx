import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StatusBadge } from "./StatusBadge";
import { Copyable } from "./Copyable";
import { Button } from "./Button";
import { Field } from "./Field";

describe("StatusBadge", () => {
  it.each([
    ["ok", "Matches"],
    ["mismatch", "Does not match"],
    ["needs-check", "Check this"],
    ["info", "Note"],
  ] as const)("renders icon and text for %s", (status, label) => {
    const { container } = render(<StatusBadge status={status} label={label} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("Copyable", () => {
  it('shows "Copied" after click', async () => {
    const user = userEvent.setup();
    const writeText = (v: string) => Promise.resolve(void v);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<Copyable value="UTR123456789" mono label="UTR" />);
    expect(screen.getByText("UTR123456789")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /copy utr/i }));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });
});

describe("Button", () => {
  it("is disabled and busy while loading", () => {
    render(<Button loading>Save</Button>);
    const b = screen.getByRole("button");
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("aria-busy", "true");
  });
});

describe("Field", () => {
  it("links label, help and error to the control", () => {
    render(
      <Field label="Amount" help="In rupees" error="Enter a number">
        {(p) => <input {...p} />}
      </Field>,
    );
    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toMatch(/\S/);
    expect(screen.getByText("Enter a number")).toBeInTheDocument();
  });
});
