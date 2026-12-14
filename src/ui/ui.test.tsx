import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StatusBadge } from "./StatusBadge";
import { Copyable } from "./Copyable";
import { Button, buttonClass } from "./Button";
import { Icon } from "./Icon";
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

describe("v3 buttons and icons", () => {
  it("maps the variants to the mockup classes", () => {
    expect(buttonClass({ variant: "primary" })).toContain("btn-primary");
    expect(buttonClass({ variant: "ink" })).toContain("btn-ink");
    expect(buttonClass({ variant: "quiet" })).toContain("btn-quiet");
    expect(buttonClass({ variant: "line" })).toContain("btn-line");
    expect(buttonClass({ variant: "text" })).toContain("textbtn");
    expect(buttonClass({ variant: "primary", size: "lg" })).toContain("btn-lg");
    expect(buttonClass({ variant: "primary", size: "sm" })).toContain("btn-sm");
  });

  it("draws our own icon: decorative, 1.75 stroke", () => {
    const { container } = render(<Icon name="check" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg.getAttribute("stroke-width")).toBe("1.75");
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("names an icon that carries meaning", () => {
    render(<Icon name="alert" label="Warning" size={16} />);
    const svg = screen.getByRole("img", { name: "Warning" });
    expect(svg).not.toHaveAttribute("aria-hidden");
    expect(svg).toHaveAttribute("width", "16");
  });
});
