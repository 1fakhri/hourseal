import { describe, expect, it } from "vitest";
import { clientIp } from "./clientIp";

const req = (headers: Record<string, string>) => new Request("http://localhost/api/extract", { method: "POST", headers });

describe("clientIp", () => {
  it("clientIp ignores a client-sent X-Forwarded-For", () => {
    // local: no platform header to trust, so forwarding headers are ignored
    expect(clientIp(req({ "x-forwarded-for": "6.6.6.6, 7.7.7.7" }), {})).toBe("127.0.0.1");
    // Vercel: the platform's x-real-ip wins over whatever the client put in X-Forwarded-For
    expect(clientIp(req({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "198.51.100.4" }), { VERCEL: "1" })).toBe("198.51.100.4");
  });

  it("ignores x-real-ip when not on Vercel", () => {
    expect(clientIp(req({ "x-real-ip": "6.6.6.6" }), {})).toBe("127.0.0.1");
  });

  it("takes the entry TRUSTED_PROXY_HOPS from the right behind our own proxy", () => {
    const r = req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" });
    expect(clientIp(r, { TRUSTED_PROXY_HOPS: "2" })).toBe("203.0.113.9");
    expect(clientIp(r, { TRUSTED_PROXY_HOPS: "1" })).toBe("10.0.0.2");
    // fewer entries than hops: no trustworthy entry
    expect(clientIp(req({ "x-forwarded-for": "6.6.6.6" }), { TRUSTED_PROXY_HOPS: "2" })).toBe("unknown");
  });

  it("refuses malformed values", () => {
    expect(clientIp(req({ "x-real-ip": "not an ip; drop table" }), { VERCEL: "1" })).toBe("unknown");
    expect(clientIp(req({}), { VERCEL: "1" })).toBe("unknown");
    expect(clientIp(req({ "x-real-ip": "2001:db8::1" }), { VERCEL: "1" })).toBe("2001:db8::1");
  });
});
