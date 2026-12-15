/**
 * The device database's name and stores: the one declaration, read by the app (db.ts) and by the e2e helpers
 * (e2e/helpers/idb.ts), so a spec never names the database itself. Plain data, so a spec can hand it to the page.
 *
 * The name stays "goldenhour" (the old product name): renaming it would silently lose every case already saved on a
 * phone.
 */
export const DB_NAME = "goldenhour";
export const DB_VERSION = 1;
export const DB_STORES = [
  { name: "cases", keyPath: "id" },
  { name: "files", keyPath: "id", index: "caseId" },
  { name: "slots", keyPath: ["caseId", "key"] },
] as const;
