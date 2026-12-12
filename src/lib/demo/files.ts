// The sample files of a demo case as File objects (the same path as a real upload), dated from the case's opening:
// the staged chat export (/demo/*.zip) with its message times moved, and the receipts drawn with their new times
// (lib/demo/timeline). The static files in /demo stay as they are for the e2e "real upload" walks.
import JSZip from "jszip";
import { DEMO_FILES } from "./start";
import { demoReceipts, retimeChat } from "./timeline";

async function retimedZip(name: string, country: "in" | "id", openedAt: string): Promise<File> {
  const res = await fetch(`/demo/${name}`);
  if (!res.ok) throw new Error("demo file missing");
  const src = await JSZip.loadAsync(await res.arrayBuffer());
  const entry = Object.values(src.files).find((f) => !f.dir && f.name.endsWith(".txt"));
  if (!entry) throw new Error("demo chat missing");
  const zip = new JSZip();
  // dated like the export would be, so the file is the same every time this case is loaded
  zip.file(entry.name, retimeChat(await entry.async("string"), country, openedAt), { date: new Date(openedAt), binary: false });
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 }, platform: "UNIX", mimeType: "application/zip" });
  return new File([blob], name, { type: "application/zip" });
}

/** The sample files could not be built (a download failed, or it took longer than DEMO_FILES_TIMEOUT_MS). */
export class DemoFilesError extends Error {
  constructor(cause?: unknown) {
    super("demo files not ready", { cause });
  }
}

/** About 150 KB of samples plus the 600 KB receipt font: 2 to 5 s on a throttled slow phone (4x CPU, 200 KB/s), up
 * to 25 s on a cold first visit there. Past 40 s something is stuck: the screen says so and offers "Try again". */
export const DEMO_FILES_TIMEOUT_MS = 40_000;

/**
 * Adds a demo case's sample files: builds them, then starts the receipt reader download, then adds them. The order
 * matters: the reader is about 6 MB, and started first it held back the receipt font for 10 to 37 s on production
 * (fix-demo-flake). A build that fails or never ends rejects with DemoFilesError (the screen offers "Try again"); one
 * that finishes after the timeout is dropped, so a retry never adds the files twice.
 */
export async function loadSamples({
  build,
  add,
  preload,
  timeoutMs = DEMO_FILES_TIMEOUT_MS,
}: {
  build: () => Promise<File[]>;
  add: (files: File[]) => Promise<void>;
  preload?: () => void;
  timeoutMs?: number;
}): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let files: File[];
  try {
    files = await Promise.race([
      build(),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error("timed out")), timeoutMs);
      }),
    ]);
  } catch (x) {
    throw new DemoFilesError(x);
  } finally {
    clearTimeout(timer);
  }
  preload?.();
  await add(files);
}

export async function fetchDemoFiles(country: "in" | "id", openedAt: string): Promise<File[]> {
  const { drawReceipt } = await import("./receiptImage");
  const receipts = demoReceipts(country, openedAt);
  return Promise.all(
    DEMO_FILES[country].map(async (n) => {
      if (n.endsWith(".zip")) return retimedZip(n, country, openedAt);
      const r = receipts.find((x) => x.name === n);
      if (!r) throw new Error("demo receipt missing");
      return new File([await drawReceipt(r)], n, { type: "image/png" });
    }),
  );
}
