import { env } from "@/server/env";
import { createPurgeDemoHandler } from "@/server/purgeDemoHandler";
import { purgeDemoStore } from "@/server/purgeDemoStore";

export const maxDuration = 60;

export const GET = createPurgeDemoHandler({ store: purgeDemoStore, secret: () => env.CRON_SECRET });
