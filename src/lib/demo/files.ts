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
