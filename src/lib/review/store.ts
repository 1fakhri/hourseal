import { getJson, saveJson } from "@/lib/store/db";
import type { ReviewField } from "./buildFields";

export const saveFields = (caseId: string, fields: ReviewField[]) => saveJson(caseId, "fields", fields);
export const getFields = (caseId: string) => getJson<ReviewField[]>(caseId, "fields");
