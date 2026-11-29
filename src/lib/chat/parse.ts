export type ChatMessage = {
  id: string; // "m<line>"
  line: number;
  at: string; // ISO with offset
  sender: string;
  text: string;
  attachments: string[];
  system: boolean;
};

export type ParseOptions = { tz: string; dateOrder?: "dmy" | "mdy" };
export type ParseResult = {
  messages: ChatMessage[];
  format: "android" | "ios";
  dateOrder: "dmy" | "mdy";
  ambiguous: boolean;
  senders: string[];
};

const DATE = String.raw`(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4})`;
const TIME = String.raw`(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:[\s\u202f\u00a0]*([ap]\.?m\.?))?`;
const ANDROID = new RegExp(String.raw`^${DATE},?\s+${TIME}\s*-\s(.*)$`, "i");
const IOS = new RegExp(String.raw`^\[${DATE},?\s+${TIME}\]\s(.*)$`, "i");

const ATTACH = [
  /<attached:\s*([^>]+)>/gi,
  /(\S.*?)\s\(file attached\)/gi,
  /<(Media (?:omitted|tidak disertakan))>/gi,
];

// Headers are matched against a bounded prefix only (keeps matching linear on huge lines);
// the body is taken from the full line.
const HEADER_PREFIX = 300;

type Raw = {
  line: number;
  a: number;
  b: number;
  y: number;
  h: number;
  mi: number;
  s: number;
  ap: string;
  rest: string;
  text: string;
};

function offsetMs(utc: number, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(utc));
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second"));
  return asUtc - Math.floor(utc / 1000) * 1000;
}

const pad = (n: number) => String(n).padStart(2, "0");

function toIso(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): string {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = offsetMs(wall, tz);
  off = offsetMs(wall - off, tz);
  const sign = off < 0 ? "-" : "+";
  const abs = Math.abs(off) / 60000;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function parseWhatsAppExport(text: string, opts: ParseOptions): ParseResult {
  const lines = text.replace(/^\uFEFF/, "").replace(/[\u200e\u200f]/g, "").split(/\r\n|\n|\r/);
  const raws: Raw[] = [];
  let format: "android" | "ios" | null = null;

  lines.forEach((ln, i) => {
    let m: RegExpExecArray | null = null;
    const head = ln.length > HEADER_PREFIX ? ln.slice(0, HEADER_PREFIX) : ln;
    if (format !== "android") {
      m = IOS.exec(head);
      if (m && !format) format = "ios";
    }
    if (!m && format !== "ios") {
      m = ANDROID.exec(head);
      if (m && !format) format = "android";
    }
    if (m) {
      let a = Number(m[1]);
      const b = Number(m[2]);
      const c = Number(m[3]);
      let y = c;
      if (m[1].length === 4) {
        // yyyy-mm-dd style: treat as y, month, day -> order a=day via swap
        y = a;
        a = c;
      }
      if (y < 100) y += 2000;
      raws.push({
        line: i + 1, a, b, y,
        h: Number(m[4]), mi: Number(m[5]), s: Number(m[6] ?? 0),
        ap: (m[7] ?? "").toLowerCase().replace(/\./g, ""),
        rest: m[8] + (ln.length > HEADER_PREFIX ? ln.slice(HEADER_PREFIX) : ""), text: "",
      });
    } else if (raws.length) {
      raws[raws.length - 1].text += "\n" + ln;
    }
  });

  let dateOrder: "dmy" | "mdy" = opts.dateOrder ?? "dmy";
  let ambiguous = false;
  if (!opts.dateOrder) {
    if (raws.some((r) => r.a > 12)) dateOrder = "dmy";
    else if (raws.some((r) => r.b > 12)) dateOrder = "mdy";
    else ambiguous = true;
  }

  const senders: string[] = [];
  const messages: ChatMessage[] = raws.map((r) => {
    const [day, mon] = dateOrder === "dmy" ? [r.a, r.b] : [r.b, r.a];
    let h = r.h;
    if (r.ap === "pm" && h < 12) h += 12;
    if (r.ap === "am" && h === 12) h = 0;
    const idx = r.rest.indexOf(": ");
    const system = idx < 0;
    const sender = system ? "" : r.rest.slice(0, idx).trim();
    const body = (system ? r.rest : r.rest.slice(idx + 2)) + r.text;
    if (sender && !senders.includes(sender)) senders.push(sender);
    const attachments: string[] = [];
    if (!system) {
      for (const re of ATTACH) for (const mm of body.matchAll(re)) attachments.push(mm[1].trim());
    }
    return {
      id: `m${r.line}`,
      line: r.line,
      at: toIso(r.y, mon, day, h, r.mi, r.s, opts.tz),
      sender,
      text: body,
      attachments,
      system,
    };
  });

  return { messages, format: format ?? "android", dateOrder, ambiguous, senders };
}
