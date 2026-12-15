import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { DB_NAME, DB_STORES, DB_VERSION } from "./schema";

export type LocalCase = {
  id: string;
  country: "in" | "id";
  role: "victim" | "family";
  tz: string;
  openedAt: string;
  scamAt?: string;
  /** where scamAt came from: the user, the start page default ("now"), the confirmed receipt, or a demo case */
  scamAtSource?: "user" | "default" | "receipt" | "demo";
  calledAt?: string; // set when the user taps "I've called 1930"; the 24 h portal deadline counts from it
  iascFiled?: number[]; // Indonesia: the IASC forms the user marked filed (1-based), a done flag each (UI gate 2, M14)
  isDemo: boolean;
  status: "evidence" | "review" | "report" | "sealed";
};

export type LocalFile = {
  id: string;
  caseId: string;
  kind: "chat_export" | "receipt" | "screenshot";
  name: string;
  mime: string;
  size: number;
  sha256: string;
  blob: Blob;
  addedAt: string;
};

// "chat" (the parsed export and who the victim is) and "review" (the user's edits and confirmations) were
// added for the core-loop screens (Task 10b); both stay on the device like every other slot.
export type SlotKey = "fields" | "extraction" | "tokenMap" | "receipts" | "rendered" | "packs" | "chat" | "review";

type Slot = { caseId: string; key: SlotKey; value: unknown; isMap: boolean };

interface GHDB extends DBSchema {
  cases: { key: string; value: LocalCase };
  files: { key: string; value: LocalFile; indexes: { caseId: string } };
  slots: { key: [string, string]; value: Slot };
}

let dbp: Promise<IDBPDatabase<GHDB>> | null = null;
function db() {
  // the name and stores: schema.ts (the e2e helpers read the same declaration)
  dbp ??= openDB<GHDB>(DB_NAME, DB_VERSION, {
    upgrade(d) {
      for (const st of DB_STORES) {
        const store = d.createObjectStore(st.name, { keyPath: st.keyPath as string | string[] });
        if ("index" in st) (store as unknown as IDBObjectStore).createIndex(st.index, st.index);
      }
    },
  });
  return dbp;
}

export async function saveCase(c: LocalCase): Promise<void> {
  await (await db()).put("cases", c);
}
export async function getCase(id: string): Promise<LocalCase | undefined> {
  return (await db()).get("cases", id);
}
export async function listCases(): Promise<LocalCase[]> {
  const all = await (await db()).getAll("cases");
  return all.sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}
export async function addFile(f: LocalFile): Promise<void> {
  await (await db()).put("files", f);
}
/** Removes one file (a wrong drop, before it was sealed). */
export async function deleteFile(id: string): Promise<void> {
  await (await db()).delete("files", id);
}
export async function listFiles(caseId: string): Promise<LocalFile[]> {
  const all = await (await db()).getAllFromIndex("files", "caseId", caseId);
  return all.sort((a, b) => a.addedAt.localeCompare(b.addedAt));
}

export async function saveJson<T>(caseId: string, key: SlotKey, value: T): Promise<void> {
  const isMap = value instanceof Map;
  const stored = isMap ? Array.from((value as Map<unknown, unknown>).entries()) : value;
  await (await db()).put("slots", { caseId, key, value: stored, isMap });
}
export async function getJson<T>(caseId: string, key: SlotKey): Promise<T | undefined> {
  const s = await (await db()).get("slots", [caseId, key]);
  if (!s) return undefined;
  return (s.isMap ? new Map(s.value as [unknown, unknown][]) : s.value) as T;
}

export async function deleteCase(caseId: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(["cases", "files", "slots"], "readwrite");
  await tx.objectStore("cases").delete(caseId);
  const files = tx.objectStore("files");
  for (const k of await files.index("caseId").getAllKeys(caseId)) await files.delete(k);
  const slots = tx.objectStore("slots");
  for (const k of await slots.getAllKeys()) if (k[0] === caseId) await slots.delete(k);
  await tx.done;
}
