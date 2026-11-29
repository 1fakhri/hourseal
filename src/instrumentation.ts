import { loadEnv } from "@/server/env";

/** Runs once at server start (Next 16 instrumentation). A bad env fails the boot instead of the first request. */
export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    loadEnv();
  }
}
