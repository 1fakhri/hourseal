// V3 final fix F2: the Check's last click when "The numbers" is the last page (a case whose chat names no scammer
// detail beyond the receipt's payee, so there is no "Who you paid" page). The click confirms the numbers AND leaves for
// the report: the answers saved must carry that confirmation, and the report waits until every question is answered,
// read from those answers, whichever page is last. The beats and the pairing are untouched (H-1).
import { describe, expect, it } from "vitest";
import { buildBeats, checkPages, chooseAmount, chooseMismatch } from "./beats";
import { finishCheck } from "./checkFinish";
import { emptyReviewState, type ReviewInputs, type ReviewState } from "./model";
import { india, indonesia } from "./testkit";

/** The India sample with no scammer detail beyond the receipt's payee: the mismatch page, then the numbers, last. */
function indiaNoSuspects(): ReviewInputs {
  const inp = india("rules");
  const f = inp.receipts[0].fields;
  // the receipt names the payee the chat does, so no "is this the one you paid?" question is left
  const receipts = [{ ...inp.receipts[0], fields: { ...f, payee: { ...f.payee!, value: "rbi.safecustody@oksbi" } } }];
  return { ...inp, x: { ...inp.x, suspects: [] }, receipts };
}

/** The Indonesia sample with no scammer detail at all: the numbers page alone. */
function indonesiaNoSuspects(): ReviewInputs {
  const inp = indonesia("rules");
  return { ...inp, x: { ...inp.x, suspects: [] } };
}

const answerMismatches = (inputs: ReviewInputs, s: ReviewState) => {
  for (const m of buildBeats(inputs, s).mismatches) s = chooseMismatch(s, m, "receipt");
  return s;
};

describe("finishCheck: the numbers are the last page", () => {
  it("the fixtures: India has the mismatch then the numbers; Indonesia has the numbers alone (no Who you paid page)", () => {
    expect(checkPages(buildBeats(indiaNoSuspects(), emptyReviewState()))).toEqual(["mismatch", "numbers"]);
    expect(checkPages(buildBeats(indonesiaNoSuspects(), emptyReviewState()))).toEqual(["numbers"]);
  });

  it("India, every difference answered: the click's confirmation is in the answers saved, and the report follows", () => {
    const inputs = indiaNoSuspects();
    const s = answerMismatches(inputs, emptyReviewState());
    expect(buildBeats(inputs, s).done.numbers).toBe(false);
    const out = finishCheck(inputs, s, { confirm: true });
    expect(out.to).toBe("report");
    // the answers saved carry the confirmation: read again, the numbers are done
    expect(out.state.confirmed.length).toBeGreaterThan(s.confirmed.length);
    expect(buildBeats(inputs, out.state).done.numbers).toBe(true);
    expect(buildBeats(inputs, out.state).ready).toBe(true);
    // and the fields saved beside them are the ones those answers build
    expect(out.fields).toEqual(buildBeats(inputs, out.state).view.fields);
  });

  it("India, a difference unanswered (a fresh load of ?q=numbers): no report; the first question still open, the confirmation kept", () => {
    const inputs = indiaNoSuspects();
    const out = finishCheck(inputs, emptyReviewState(), { confirm: true });
    expect(out.to).toBe("mismatch");
    expect(buildBeats(inputs, out.state).done.numbers).toBe(true);
  });

  it("Indonesia, the numbers alone: confirming them is every answer, and the report follows", () => {
    const inputs = indonesiaNoSuspects();
    let s = emptyReviewState();
    // the amountless transfer ("Sudah saya transfer.") is answered on the page before its primary can be pressed
    for (const r of buildBeats(inputs, s).numbers.filter((x) => x.ask && x.ask.chosen === null && !x.ask.removed)) s = chooseAmount(s, r, r.ask!.choices[0]);
    const out = finishCheck(inputs, s, { confirm: true });
    expect(out.to).toBe("report");
    expect(buildBeats(inputs, out.state).done.numbers).toBe(true);
  });

  it("the numbers already confirmed (Back, then the primary again): the answers are kept as they are", () => {
    const inputs = indiaNoSuspects();
    const once = finishCheck(inputs, answerMismatches(inputs, emptyReviewState()), { confirm: true }).state;
    const again = finishCheck(inputs, once, { confirm: true });
    expect(again.state).toBe(once);
    expect(again.to).toBe("report");
  });

  it("no confirmation in the click (the Who you paid page's primary): the gate reads the answers as they are", () => {
    const inputs = india("rules");
    const out = finishCheck(inputs, emptyReviewState(), { confirm: false });
    expect(out.state).toEqual(emptyReviewState());
    expect(out.to).toBe("mismatch");
  });
});
