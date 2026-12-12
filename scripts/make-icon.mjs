// Writes src/app/icon.svg: the logo mark (lib/seal/rosette "mark") as a standalone favicon. Run: node scripts/make-icon.mjs (Node 23.6+ strips the types of the imported .ts)
import { writeFileSync } from "node:fs";
import { rosette } from "../src/lib/seal/rosette.ts";

const m = rosette("00", { variant: "mark", size: 32 });
const paths = m.paths.map((p) => `<path d="${p.d}" stroke-width="${p.width}"/>`).join("");
const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-500 -500 1000 1000">` +
  `<mask id="h" maskUnits="userSpaceOnUse" x="-500" y="-500" width="1000" height="1000"><rect x="-500" y="-500" width="1000" height="1000" fill="#fff"/><path d="${m.hourglass}" fill="#000"/></mask>` +
  `<g mask="url(#h)" fill="none" stroke="#0F5C5A" stroke-linecap="round">${paths}</g></svg>\n`;
writeFileSync(new URL("../src/app/icon.svg", import.meta.url), svg);
console.log("icon.svg", svg.length, "bytes");
