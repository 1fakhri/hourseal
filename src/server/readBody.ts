import "server-only";
// Request bodies are capped while reading (security-recipes §3): Content-Length is checked first,
// then the stream is read with a running byte count and cancelled as soon as it passes the cap,
// before anything is parsed.

export const MAX_BODY_BYTES = 200 * 1024;

export class BodyTooLargeError extends Error {
  constructor() {
    super("body too large");
  }
}

export class BodyInvalidError extends Error {
  constructor() {
    super("body invalid");
  }
}

export async function readBodyCapped(req: Request, maxBytes: number): Promise<string> {
  const declared = req.headers.get("content-length");
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0) throw new BodyInvalidError();
    if (n > maxBytes) throw new BodyTooLargeError();
  }
  if (!req.body) return "";

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new BodyInvalidError();
  }
}
