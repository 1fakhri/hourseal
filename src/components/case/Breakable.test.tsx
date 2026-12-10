// U6 item 5: an identifier shows with break opportunities (<wbr>) at its natural points; its text and what Copy puts
// on the clipboard are exactly the value, with no zero-width character.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Breakable } from "./Breakable";
import { FormSteps } from "./FormSteps";

const ZW = /[\u200B-\u200D\u2060\uFEFF\u00AD]/;

describe("Breakable", () => {
  it("a UPI ID: a break opportunity after each . and the @, the text unchanged", () => {
    const { container } = render(
      <span data-testid="v">
        <Breakable value="secure.helpdesk.mh@okaxis" />
      </span>,
    );
    const v = screen.getByTestId("v");
    expect(v.textContent).toBe("secure.helpdesk.mh@okaxis");
    expect(v.textContent).not.toMatch(ZW);
    expect(container.querySelectorAll("wbr")).toHaveLength(3);
    expect(v.innerHTML).toBe("secure.<wbr>helpdesk.<wbr>mh@<wbr>okaxis");
  });

  it("a form value is shown with its break points and copied exactly", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const value = "secure.helpdesk.mh@okaxis";
    const { container } = render(<FormSteps form={{ id: "portal", title: "Portal", steps: [{ title: "Suspect details", fields: [{ label: "Suspect UPI ID 1", value, missing: false }] }] }} />);
    expect(container.querySelectorAll("li wbr").length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: /Copy/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(value));
    expect((writeText.mock.calls[0] as unknown as [string])[0]).not.toMatch(ZW);
  });
});
