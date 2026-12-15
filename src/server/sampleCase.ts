import "server-only";
/**
 * Ruling R2: the case that holds the permanent sample pack (lib/sample SAMPLE_VERIFY_ID). It is a sample (demo) case,
 * so the daily demo purge (purgeDemoHandler) would delete it and its pack after 7 days; the purge keeps it. Server
 * only: the case id never reaches a page (the case's row is readable only by its anonymous owner anyway).
 */
export const SAMPLE_CASE_ID = "fd7c1dd5-c42b-445a-ba83-4044f03f1e3b";

/** Demo cases the purge never deletes. */
export const KEPT_DEMO_CASES: readonly string[] = [SAMPLE_CASE_ID];
