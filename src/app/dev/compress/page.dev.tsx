import { notFound } from "next/navigation";
import CompressDemo from "./CompressDemo";

// Dev/test harness for compressImage. Routed only outside production (see pageExtensions in next.config.ts).
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CompressDemo />;
}
