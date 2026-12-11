// U10 item 1 (mock-judge round 2, fix item 2): on the India sample the tester marked "Rathore" (a name only the AI
// found) and "Mumbai Cyber Cell" (the name the scammer claimed) as the scammer's, but the portal's "Suspect details"
// listed only "Name the suspect used: Rohan Verma", the receipt's payee name. Every name or organisation the user
// confirmed as the scammer's reaches the report: the receipt's payee name first, then the others in the order the case
// found them, once each. A name marked "Not the scammer's", and the victim's own name, never do.
import { describe, expect, it } from "vitest";
import type { ExtractionResult } from "@/lib/ai/schema";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { applyReview, type ReviewInputs, type ReviewState } from "./model";
import { buildBeats, chooseSuspect } from "./beats";
import { finish, india, indonesia, meta } from "./testkit";

type Suspect = ExtractionResult["suspects"][number];

const tokenOf = (i: ReviewInputs, value: string) => [...i.map].find(([, e]) => e.value === value)![0];
const msgId = (i: ReviewInputs, text: string) => i.opts.messages!.find((m) => m.text.includes(text))!.id;

/**
 * The India sample as the tester's run had it: the model also listed "Rathore" (the "Inspector Rathore" of the first
 * message), unsure, so the screen asked about it ("The AI was not sure about this one").
 */
function withRathore(order: (s: Suspect[]) => Suspect[] = (s) => s): ReviewInputs {
  const i = india("gemini");
  const rathore: Suspect = { token: tokenOf(i, "Rathore"), kind: "NAME", sourceIds: [msgId(i, "Inspector Rathore")], needsReview: true };
  return { ...i, x: { ...i.x, suspects: order([...i.x.suspects, rathore]) } };
}

const render = (i: ReviewInputs, s: ReviewState): RenderedPlaybook => renderPlaybook(indiaPlaybook, applyReview(i, s).fields, meta("in", i.opts.tz));
const suspectStep = (r: RenderedPlaybook) => r.forms[0].steps.find((s) => s.title === "Suspect details")!.fields;
const names = (r: RenderedPlaybook) => suspectStep(r).filter((f) => f.label.startsWith("Name the suspect used"));

describe("U10 item 1: every name the user marked as the scammer's reaches the India suspect fields", () => {
  it("baseline: the screen asks about Rathore, and Mumbai Cyber Cell is in the list found in the chat", () => {
    const i = withRathore();
    const rows = buildBeats(i, finish(i)).suspects.filter((r) => r.field.key === "suspect.name");
    expect(rows.map((r) => [r.field.value, r.check, r.choice])).toEqual([
      ["Mumbai Cyber Cell", false, "scammer"],
      ["Rathore", true, "scammer"],
    ]);
  });

  it("Rathore and Mumbai Cyber Cell marked the scammer's: both appear with Rohan Verma, one row each, the receipt's name first", () => {
    const i = withRathore();
    const r = render(i, finish(i));
    expect(names(r).map((f) => [f.label, f.value])).toEqual([
      ["Name the suspect used 1", "Rohan Verma"],
      ["Name the suspect used 2", "Mumbai Cyber Cell"],
      ["Name the suspect used 3", "Rathore"],
    ]);
    for (const f of names(r)) expect(f.missing).toBe(false);
    // the victim's own name is never a suspect's
    expect(suspectStep(r).map((f) => f.value).join("\n")).not.toContain("Meera Iyer");
  });

  it("a name marked 'Not the scammer's' never appears; the others still do", () => {
    const i = withRathore();
    let s = finish(i);
    const row = buildBeats(i, s).suspects.find((r) => r.field.value === "Rathore")!;
    s = chooseSuspect(s, row, "not");
    const r = render(i, s);
    expect(names(r).map((f) => f.value)).toEqual(["Rohan Verma", "Mumbai Cyber Cell"]);
    // (the chronology still quotes the chat's own words, "Inspector Rathore from Mumbai Cyber Cell": that is the message)
    expect(suspectStep(r).map((f) => f.value).join("\n")).not.toContain("Rathore");
    // and the claimed organisation too, when that is the one the user ruled out
    const mcc = buildBeats(i, s).suspects.find((x) => x.field.value === "Mumbai Cyber Cell")!;
    const r2 = render(i, chooseSuspect(s, mcc, "not"));
    expect(names(r2).map((f) => [f.label, f.value])).toEqual([["Name the suspect used", "Rohan Verma"]]);
  });

  it("the receipt's payee name comes first even when the case found the chat's names before it, and a name is listed once", () => {
    // the chat's names ahead of the receipt's, and the receipt's payee named in the chat as well
    const i0 = withRathore((s) => [...s.filter((x) => x.kind === "NAME" && !x.sourceIds.includes("receipt.payeeName")), ...s.filter((x) => !(x.kind === "NAME" && !x.sourceIds.includes("receipt.payeeName")))]);
    const rohan = tokenOf(i0, "Rohan Verma");
    const i: ReviewInputs = { ...i0, x: { ...i0.x, suspects: [{ token: rohan, kind: "NAME", sourceIds: [msgId(i0, "Inspector Rathore")] }, ...i0.x.suspects] } };
    const r = render(i, finish(i));
    expect(names(r).map((f) => f.value)).toEqual(["Rohan Verma", "Mumbai Cyber Cell", "Rathore"]);
  });

  it("Indonesia has no single-name field: each IASC form's holder name stays its own receipt's, never a chat name", () => {
    const i = indonesia("gemini");
    const r = renderPlaybook(indonesiaPlaybook, applyReview(i, finish(i)).fields, meta("id", i.opts.tz));
    const holders = r.forms.map((f) => f.steps.flatMap((s) => s.fields).find((x) => x.label.startsWith("Nama Pemilik Rekening"))!.value);
    expect(holders).toEqual(["PT Layanan Nasabah", "PT Verifikasi Aman"]);
  });
});
