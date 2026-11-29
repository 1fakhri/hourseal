// The sample files of a demo case, fetched from /demo/* as File objects (same path as a real upload).
import { DEMO_FILES } from "./start";

export async function fetchDemoFiles(country: "in" | "id"): Promise<File[]> {
  return Promise.all(
    DEMO_FILES[country].map(async (n) => {
      const res = await fetch(`/demo/${n}`);
      if (!res.ok) throw new Error("demo file missing");
      return new File([await res.blob()], n, { type: n.endsWith(".zip") ? "application/zip" : "image/png" });
    }),
  );
}
