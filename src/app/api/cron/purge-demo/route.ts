import { createPurgeDemoHandler } from "@/server/purgeDemoHandler";
import { purgeDemoStore } from "@/server/purgeDemoStore";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export const GET = createPurgeDemoHandler({ store: purgeDemoStore, secret: () => process.env.CRON_SECRET });
