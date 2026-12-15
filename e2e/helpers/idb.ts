import type { Page } from "@playwright/test";
import { DB_NAME, DB_STORES, DB_VERSION } from "../../src/lib/store/schema";

/**
 * The one way the specs reach the device database (IndexedDB) of the page's origin: its name, version and stores come
 * from the app (src/lib/store/schema.ts), never written here. Values cross as structured JSON (no Blob: a file's bytes
 * come back through fileBytes).
 */
type Db = { name: string; version: number; stores: typeof DB_STORES };
const DB: Db = { name: DB_NAME, version: DB_VERSION, stores: DB_STORES };
type Store = (typeof DB_STORES)[number]["name"];

/** One record (`key` a case id, or [caseId, key] for a slot), or null when there is none (or no database yet). */
export async function idbGet<T = Record<string, unknown>>(page: Page, store: Store, key: IDBValidKey): Promise<T | null> {
  const got = await page.evaluate(
    ([db, s, k]) =>
      new Promise<unknown>((res, rej) => {
        const req = indexedDB.open(db.name);
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(s)) return res(null);
          const get = d.transaction(s).objectStore(s).get(k);
          get.onsuccess = () => res(get.result ?? null);
          get.onerror = () => rej(get.error);
        };
      }),
    [DB, store, key as string | string[]] as const,
  );
  return got as T | null;
}

/** Writes records in one transaction, making the app's stores first when this origin has no database yet. */
export async function idbPut(page: Page, puts: { store: Store; value: object }[]): Promise<void> {
  await page.evaluate(
    ([db, list]) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open(db.name, db.version);
        req.onupgradeneeded = () => {
          const d = req.result;
          for (const st of db.stores) {
            if (d.objectStoreNames.contains(st.name)) continue;
            const os = d.createObjectStore(st.name, { keyPath: st.keyPath as string | string[] });
            if ("index" in st) os.createIndex(st.index, st.index);
          }
        };
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction([...new Set(list.map((p) => p.store))], "readwrite");
          for (const p of list) tx.objectStore(p.store).put(p.value);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    [DB, puts] as const,
  );
}

/** The ids of a case's files on the device. */
export async function fileIds(page: Page, caseId: string): Promise<string[]> {
  return page.evaluate(
    ([db, id]) =>
      new Promise<string[]>((res, rej) => {
        const req = indexedDB.open(db.name);
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction("files").objectStore("files").index("caseId").getAllKeys(id);
          all.onsuccess = () => res(all.result.map(String));
          all.onerror = () => rej(all.error);
        };
      }),
    [DB, caseId] as const,
  );
}

/** A file's bytes as stored on the device, by the case and the file's name. */
export async function fileBytes(page: Page, caseId: string, name: string): Promise<Buffer> {
  const b64 = await page.evaluate(
    ([db, id, n]) =>
      new Promise<string>((res, rej) => {
        const req = indexedDB.open(db.name);
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction("files").objectStore("files").index("caseId").getAll(id);
          all.onsuccess = async () => {
            const f = (all.result as Array<{ name: string; blob: Blob }>).find((x) => x.name === n);
            if (!f) return rej(new Error("no such file"));
            const bytes = new Uint8Array(await f.blob.arrayBuffer());
            let bin = "";
            for (const x of bytes) bin += String.fromCharCode(x);
            res(btoa(bin));
          };
          all.onerror = () => rej(all.error);
        };
      }),
    [DB, caseId, name] as const,
  );
  return Buffer.from(b64, "base64");
}

/** Every file of a case as stored on the device, ready for setInputFiles (the sample case's files are made in the browser). */
export async function caseFiles(page: Page, caseId: string): Promise<Array<{ name: string; mimeType: string; buffer: Buffer }>> {
  const all = await page.evaluate(
    ([db, id]) =>
      new Promise<Array<{ name: string; b64: string }>>((res, rej) => {
        const req = indexedDB.open(db.name);
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction("files").objectStore("files").index("caseId").getAll(id);
          get.onsuccess = async () => {
            const out: Array<{ name: string; b64: string }> = [];
            for (const f of get.result as Array<{ name: string; blob: Blob }>) {
              const bytes = new Uint8Array(await f.blob.arrayBuffer());
              let bin = "";
              for (const x of bytes) bin += String.fromCharCode(x);
              out.push({ name: f.name, b64: btoa(bin) });
            }
            res(out);
          };
          get.onerror = () => rej(get.error);
        };
      }),
    [DB, caseId] as const,
  );
  return all.map((f) => ({
    name: f.name,
    mimeType: f.name.endsWith(".zip") ? "application/zip" : f.name.endsWith(".txt") ? "text/plain" : "image/png",
    buffer: Buffer.from(f.b64, "base64"),
  }));
}
