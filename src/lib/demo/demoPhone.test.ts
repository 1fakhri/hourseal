// U3 (UI gate 2, m19 follow-up): the India demo's phone numbers can never be a real person's. Indian mobile numbers
// start with 6, 7, 8 or 9, so every +91 number in the demo chat starts with 5; the shipped zip holds the fixture.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";

const fixture = readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__/android-in.txt"), "utf8");

describe("India demo phone numbers", () => {
  it("every +91 number in the demo chat is shaped like a mobile that cannot exist (starts with 5)", () => {
    const phones = [...fixture.matchAll(/\+91[\s-]?(\d[\d\s-]{8,}\d)/g)].map((m) => m[1].replace(/\D/g, ""));
    expect(phones.length).toBeGreaterThan(0);
    for (const p of phones) {
      expect(p).toHaveLength(10);
      expect(p[0], p).toBe("5");
    }
  });

  it("the shipped demo zip holds exactly the fixture chat", async () => {
    const zip = await JSZip.loadAsync(readFileSync(resolve(process.cwd(), "public/demo/in-chat.zip")));
    const names = Object.keys(zip.files);
    expect(names).toEqual(["WhatsApp Chat with Rohan Verma.txt"]);
    // line endings aside: a Windows checkout may turn the fixture's LF into CRLF
    const lf = (s: string) => s.replace(/\r\n/g, "\n");
    expect(lf(await zip.file(names[0])!.async("string"))).toBe(lf(fixture));
  });
});
