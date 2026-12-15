"use client";
// The review state of one case, shared by the Check step and the report's story card: the inputs the fields are
// built from, the user's answers, and a commit that saves both the answers and the fields the report reads.
import { useMemo, useState } from "react";
import { orderedReceipts, type CaseData } from "@/lib/case/data";
import { applyReview, type ReviewInputs, type ReviewState } from "@/lib/review/model";
import { saveFields } from "@/lib/review/store";
import { saveJson, type LocalCase } from "@/lib/store/db";

export function useReviewInputs(c: LocalCase, data: CaseData): ReviewInputs | null {
  const x = data.extraction;
  const messages = useMemo(() => data.chat?.messages ?? [], [data.chat]);
  return useMemo(() => {
    if (!x) return null;
    const receipts = orderedReceipts(data).filter((s) => !s.failed && x.fileIds.includes(s.fileId));
    return {
      x: x.result,
      ...(x.input ? { input: x.input } : {}),
      receipts: receipts.map((s) => ({ fileId: s.fileId, fields: s.fields })),
      map: data.map,
      opts: { tz: c.tz, country: c.country, messages },
    };
  }, [x, data, c.tz, c.country, messages]);
}

export function useReviewState(caseId: string, initial: ReviewState, inputs: ReviewInputs | null) {
  const [state, setState] = useState<ReviewState>(initial);
  const [saveError, setSaveError] = useState(false);
  /** Shows `next` and saves it with the fields it builds; false when the device store refused (the error is shown). */
  async function commit(next: ReviewState): Promise<boolean> {
    setState(next);
    setSaveError(false);
    if (!inputs) return true;
    try {
      await saveJson(caseId, "review", next);
      await saveFields(caseId, applyReview(inputs, next).fields);
      return true;
    } catch {
      setSaveError(true);
      return false;
    }
  }
  return { state, commit, saveError, setSaveError };
}
