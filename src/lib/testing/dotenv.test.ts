import { describe, expect, it } from "vitest";
import { parseDotEnv } from "./dotenv";

describe("parseDotEnv", () => {
  it("reads plain, quoted and exported values, and leaves the rest alone", () => {
    const text = [
      "# a comment",
      "GEMINI_API_KEY=plain-value",
      'export GEMINI_MODELS="a,b"  ',
      "  OTHER = 'single quoted'\r",
      "TRAILING=value # a note",
      'HASHED="keeps # inside quotes"',
      "EMPTY=",
      "not a line",
    ].join("\n");
    expect(parseDotEnv(text)).toEqual({
      GEMINI_API_KEY: "plain-value",
      GEMINI_MODELS: "a,b",
      OTHER: "single quoted",
      TRAILING: "value",
      HASHED: "keeps # inside quotes",
      EMPTY: "",
    });
  });
});
