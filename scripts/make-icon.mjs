// Writes src/app/icon.svg: the v3 mark (lib/seal/shape: the petrol blob pressed from MARK_SEED, a white hourglass) as a
// standalone favicon. Run: node scripts/make-icon.mjs (Node 23.6+ strips the types of the imported .ts)
import { writeFileSync } from "node:fs";
import { HOURGLASS, MARK_PATH } from "../src/lib/seal/shape.ts";

const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">` +
  `<path d="${MARK_PATH}" fill="#0c5563"/><path d="${HOURGLASS}" fill="#ffffff"/></svg>\n`;
writeFileSync(new URL("../src/app/icon.svg", import.meta.url), svg);
console.log("icon.svg", svg.length, "bytes");
