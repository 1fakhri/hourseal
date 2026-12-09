import { describe, expect, it, vi } from "vitest";
import { RateLimiterMemory } from "rate-limiter-flexible";
import { createGuard, LIMITS } from "@/server/limits";
import { createDemoCaseHandler, DEMO_MAX_BODY_BYTES, type DemoCaseDeps } from "@/server/demoCaseHandler";

const USER = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "22222222-2222-4222-8222-222222222222";

function make(over: Partial<DemoCaseDeps> = {}) {
  const create = vi.fn<DemoCaseDeps["createDemoCase"]>(async () => NEW_ID);
  const log = vi.fn();
  const deps: DemoCaseDeps = {
    getCaseOwnerForSession: async () => ({ userId: USER, ownedCase: async () => null }),
    guarded: createGuard((o) => new RateLimiterMemory(o)),
    createDemoCase: create,
    log,
    ...over,
  };
  return { POST: createDemoCaseHandler(deps), create, log };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/demo-case", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/demo-case", () => {
  it("creates a demo case owned by the caller, is_demo decided by the server", async () => {
    const { POST, create } = make();
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: NEW_ID });
    expect(create).toHaveBeenCalledWith(USER, "in");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("every call makes a new case (the store is asked each time)", async () => {
    const { POST, create } = make();
    await POST(post({ country: "id" }));
    await POST(post({ country: "id" }));
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("401 without a session, before anything else", async () => {
    const { POST, create } = make({ getCaseOwnerForSession: async () => null });
    expect((await POST(post({ country: "in" }))).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it("400 for a bad body: unknown country, extra keys (is_demo, owner), not JSON, wrong content type", async () => {
    const { POST, create } = make();
    expect((await POST(post({ country: "us" }))).status).toBe(400);
    expect((await POST(post({ country: "in", is_demo: false }))).status).toBe(400);
    expect((await POST(post({ country: "in", owner: USER }))).status).toBe(400);
    expect((await POST(post("nope"))).status).toBe(400);
    expect((await POST(post({ country: "in" }, { "content-type": "text/plain" }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("413 for a body over the cap", async () => {
    const { POST } = make();
    const res = await POST(post({ country: "in", pad: "x".repeat(DEMO_MAX_BODY_BYTES) }));
    expect(res.status).toBe(413);
  });

  it("429 after the per-session budget; refused requests are refunded", async () => {
    const { POST } = make();
    for (let i = 0; i < LIMITS.demo.session; i++) expect((await POST(post({ country: "in" }))).status).toBe(200);
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(429);
    const bad = make();
    for (let i = 0; i < LIMITS.demo.session + 5; i++) await bad.POST(post({ country: "zz" }));
    expect((await bad.POST(post({ country: "in" }))).status).toBe(200);
  });

  it("limits per IP across sessions", async () => {
    let n = 0;
    const { POST } = make({ getCaseOwnerForSession: async () => ({ userId: `s${n++}`, ownedCase: async () => null }) });
    const h = { "x-real-ip": "1.2.3.4" };
    // clientIp ignores forwarding headers outside Vercel, so all requests share the "unknown" bucket
    for (let i = 0; i < LIMITS.demo.ip; i++) expect((await POST(post({ country: "in" }, h))).status).toBe(200);
    expect((await POST(post({ country: "in" }, h))).status).toBe(429);
  });

  it("500 with a generic message when the store fails; nothing about the request is logged", async () => {
    const { POST, log } = make({ createDemoCase: async () => { throw new Error("secret db detail"); } });
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json()) + JSON.stringify(log.mock.calls);
    expect(text).not.toContain("secret db detail");
    expect(text).not.toContain(USER);
  });
});

describe("L-N4 (gate 2): failures match /api/case", () => {
  it("a failed insert is not refunded (the insert ran: the attempt counts)", async () => {
    const { POST } = make({ createDemoCase: async () => { throw new Error("db"); } });
    for (let i = 0; i < LIMITS.demo.session; i++) expect((await POST(post({ country: "in" }))).status).toBe(500);
    expect((await POST(post({ country: "in" }))).status).toBe(429);
  });

  it("503 when the limiter store fails after the session lookup", async () => {
    const real = createGuard((o) => new RateLimiterMemory(o));
    const guarded = Object.assign(async () => { throw new Error("pool"); }, { pre: real.pre }) as unknown as DemoCaseDeps["guarded"];
    const { POST, create } = make({ guarded });
    expect((await POST(post({ country: "in" }))).status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("L8: per-IP charge before the session lookup", () => {
  it("an IP over the pre-auth budget is refused (429) without any session lookup", async () => {
    const lookup = vi.fn(async () => null);
    const { POST } = make({ getCaseOwnerForSession: lookup });
    for (let i = 0; i < 300; i++) await POST(post({ country: "in" }));
    lookup.mockClear();
    const res = await POST(post({ country: "in" }));
    expect(res.status).toBe(429);
    expect(lookup).not.toHaveBeenCalled();
  });
});
