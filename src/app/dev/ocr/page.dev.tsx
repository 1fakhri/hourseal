import { notFound } from "next/navigation";
import OcrDemo from "./OcrDemo";

// Dev/test harness for the on-device OCR path. Routed only outside production (see pageExtensions
// in next.config.ts); the guard is a second line of defence.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <OcrDemo />;
}
