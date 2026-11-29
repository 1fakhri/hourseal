import { notFound } from "next/navigation";
import OcrDemo from "./OcrDemo";

// Dev/test harness for the on-device OCR path. Not available in production builds of the real site.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <OcrDemo />;
}
