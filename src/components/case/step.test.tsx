import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { CaseDataProvider, useCaseData } from "./step";

vi.mock("@/lib/case/data", async (orig) => ({ ...(await orig<typeof import("@/lib/case/data")>()), loadCaseData: vi.fn(() => new Promise(() => {})) }));

// Task 1 fix round 1, finding 2: the case shell loads the case's data once and the screen reads and writes that same copy,
// so a save on the screen (the victim picked, the sample files added) reaches the top bar's case name.
describe("useCaseData inside the case shell", () => {
  const handle = { state: "loading", retry: () => {}, set: () => {} } as const;
  const wrap = (caseId: string) =>
    function Wrap({ children }: { children: ReactNode }) {
      return (
        <CaseDataProvider caseId={caseId} handle={handle}>
          {children}
        </CaseDataProvider>
      );
    };

  it("returns the shell's handle for the same case (no second load)", async () => {
    const { loadCaseData } = await import("@/lib/case/data");
    vi.mocked(loadCaseData).mockClear();
    const { result } = renderHook(() => useCaseData("c1"), { wrapper: wrap("c1") });
    expect(result.current).toBe(handle);
    expect(loadCaseData).not.toHaveBeenCalled();
  });

  it("loads its own copy for another case", async () => {
    const { loadCaseData } = await import("@/lib/case/data");
    vi.mocked(loadCaseData).mockClear();
    const { result } = renderHook(() => useCaseData("c2"), { wrapper: wrap("c1") });
    expect(result.current).not.toBe(handle);
    expect(loadCaseData).toHaveBeenCalledWith("c2");
  });
});
