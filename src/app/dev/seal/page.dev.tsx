import { notFound } from "next/navigation";
import SealDemo from "./SealDemo";

// Dev harness for the live sealing path. Routed only outside production (see pageExtensions in next.config.ts).
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SealDemo />;
}
