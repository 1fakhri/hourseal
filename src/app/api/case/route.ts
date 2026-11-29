import { guarded } from "@/server/limits";
import { createCaseHandler } from "@/server/caseHandler";
import { createCase } from "@/server/cases";
import { getCaseOwnerForSession } from "@/server/session";

export const maxDuration = 15;

export const POST = createCaseHandler({ getCaseOwnerForSession, guarded, createCase });
