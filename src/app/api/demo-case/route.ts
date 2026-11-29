import { guarded } from "@/server/limits";
import { createDemoCaseHandler } from "@/server/demoCaseHandler";
import { demoCases } from "@/server/demoCases";
import { getCaseOwnerForSession } from "@/server/session";

export const maxDuration = 15;

export const POST = createDemoCaseHandler({ getCaseOwnerForSession, guarded, createDemoCase: demoCases });
