// The demo case's evidence, dated from the moment the case was opened, so the golden-hour clock agrees with the
// files: the (first) payment was 12 minutes before the case opened and the chat starts about 40 minutes before.
// Only the timestamps (and the Indonesian reference numbers, which encode the transfer time) change; every message
// and receipt line is otherwise the staged sample, including the planted ₹49,999 (receipt) vs ₹50,000 (chat)
// mismatch and the Indonesian two-transfers-to-two-accounts story. Pure: the browser builds the files from this.
import { formatClock, formatWhen } from "@/lib/case/format";
import { wallToUtc, zoneOffsetMs } from "@/lib/checks/crossChecks";

type Country = "in" | "id";
const TZ: Record<Country, string> = { in: "Asia/Kolkata", id: "Asia/Jakarta" };
const MIN = 60_000;
const PAID_BEFORE_OPEN = 12 * MIN;

/**
 * Piecewise-linear map from the staged chat's original wall times to an offset from the (first) payment. Between
 * anchors the original spacing is kept or compressed; the next-morning messages of the staged chat land a few
 * minutes after the payment, still before the case was opened.
 */
const ANCHORS: Record<Country, Array<[orig: string, offsetMs: number]>> = {
  in: [
    ["2026-11-20T21:38:00", -26 * MIN], // the chat opens
    ["2026-11-20T22:05:00", 1 * MIN], // "I have transferred ₹50,000 just now": a minute after the receipt
    ["2026-11-20T22:10:00", 6 * MIN],
    ["2026-11-21T09:15:00", 9 * MIN],
    ["2026-11-21T09:16:00", 10 * MIN],
  ],
  id: [
    ["2026-11-20T21:10:00", -(31 * MIN + 35_000)], // same spacing up to the first transfer (21:41:35 on the receipt)
    ["2026-11-20T21:42:00", 25_000],
    ["2026-11-20T21:48:00", 4 * MIN],
    ["2026-11-20T21:56:00", 7 * MIN], // the second transfer (21:56:04 on its receipt)
    ["2026-11-20T21:57:00", 8 * MIN],
    ["2026-11-21T08:10:00", 10 * MIN],
  ],
};

function wallMs(iso: string, tz: string): number {
  const [d, t] = iso.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi, s] = t.split(":").map(Number);
  return wallToUtc(y, mo, da, h, mi, s, tz);
}

/** The (first) payment's instant: 12 minutes before the case opened (on the minute in India, the receipt has no seconds). */
export function demoPaidAt(country: Country, openedAt: string): string {
  const open = Date.parse(openedAt);
  const ms = country === "in" ? Math.floor(open / MIN) * MIN - PAID_BEFORE_OPEN : Math.floor((open - PAID_BEFORE_OPEN) / 1000) * 1000;
  return new Date(ms).toISOString();
}

/** An original staged wall time (ms) mapped to its new instant, from the payment instant `paid`. */
function mapTime(orig: number, country: Country, paid: number): number {
  const a = ANCHORS[country].map(([o, off]) => [wallMs(o, TZ[country]), off] as const);
  if (orig <= a[0][0]) return paid + a[0][1] - (a[0][0] - orig);
  for (let i = 1; i < a.length; i++) {
    const [o0, f0] = a[i - 1];
    const [o1, f1] = a[i];
    if (orig <= o1) return paid + f0 + ((orig - o0) * (f1 - f0)) / (o1 - o0);
  }
  const [oz, fz] = a[a.length - 1];
  return paid + fz + (orig - oz);
}

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };
function wallOf(ms: number, tz: string): Wall {
  const w = new Date(ms + zoneOffsetMs(ms, tz));
  return { y: w.getUTCFullYear(), mo: w.getUTCMonth() + 1, d: w.getUTCDate(), h: w.getUTCHours(), mi: w.getUTCMinutes(), s: w.getUTCSeconds() };
}
const p2 = (n: number) => String(n).padStart(2, "0");

// "20/11/2026, 21:38 - " (Android, India) and "20/11/2026 21.10 - " (Android, Indonesia)
const LINE_TIME = /^(\d{2})\/(\d{2})\/(\d{4})(,? )(\d{2})([:.])(\d{2})( - )/gm;

/** The staged WhatsApp export with every message time moved (see ANCHORS); nothing else changes. */
export function retimeChat(text: string, country: Country, openedAt: string): string {
  const tz = TZ[country];
  const paid = Date.parse(demoPaidAt(country, openedAt));
  return text.replace(LINE_TIME, (_m, d, mo, y, sep, h, colon, mi, dash) => {
    const orig = wallToUtc(Number(y), Number(mo), Number(d), Number(h), Number(mi), 0, tz);
    const w = wallOf(Math.floor(mapTime(orig, country, paid) / MIN) * MIN, tz);
    return `${p2(w.d)}/${p2(w.mo)}/${w.y}${sep}${p2(w.h)}${colon}${p2(w.mi)}${dash}`;
  });
}

/** The staged chat's "I have transferred ₹50,000 just now." line, at its original wall time. */
const TRANSFER_LINE: Record<Country, string> = { in: "2026-11-20T22:05:00", id: "2026-11-20T21:42:00" };

/**
 * The clock the sample chat's "I have transferred" line shows in a case opened at `openedAt` ("4:52 PM"), as retimeChat
 * dates it: the /demo chooser's preview bubble shows the same time the chat will (it showed a fixed 10:05 PM).
 */
export function demoTransferClock(country: Country, openedAt: string): string {
  const tz = TZ[country];
  const paid = Date.parse(demoPaidAt(country, openedAt));
  const at = Math.floor(mapTime(wallMs(TRANSFER_LINE[country], tz), country, paid) / MIN) * MIN;
  return formatClock(new Date(at).toISOString(), tz);
}

/** One synthetic receipt: the static sample (scripts/make-demo-receipt.mjs) with its changed rows redrawn. */
export type DemoReceipt = {
  name: string;
  style: "upi" | "bca";
  amount: string;
  /** the receipt's time line, as printed */
  time: string;
  /** UPI: headline lines under the amount; BCA: the header */
  heading: string[];
  rows: Array<[label: string, value: string]>;
  /** the rows whose value differs from the static sample in /demo (redrawn on it, the rest is the sample as is) */
  changed: number[];
};

/** The demo receipts with their times (and Indonesian reference numbers) from the case's opening. */
export function demoReceipts(country: Country, openedAt: string): DemoReceipt[] {
  const tz = TZ[country];
  const paid = Date.parse(demoPaidAt(country, openedAt));
  if (country === "in") {
    const time = formatWhen(new Date(paid).toISOString(), tz);
    return [
      {
        name: "in-receipt.png",
        style: "upi",
        amount: "₹49,999.00",
        time,
        heading: ["Paid to Rohan Verma", "UPI ID: secure.helpdesk.mh@okaxis"],
        rows: [
          ["From", "Meera Iyer"],
          ["Bank", "Kotak Mahindra Bank a/c XXXX4821"],
          ["Amount debited", "INR 49,999.00"],
          ["UTR", "418297365012"],
          ["Date and time", time],
        ],
        changed: [4],
      },
    ];
  }
  const bca = (name: string, at: number, amount: string, to: string, bank: string, acc: string, refTail: string): DemoReceipt => {
    const w = wallOf(at, tz);
    const time = `${p2(w.d)}/${p2(w.mo)}/${w.y} ${p2(w.h)}:${p2(w.mi)}:${p2(w.s)} WIB`;
    const ref = `${w.y}${p2(w.mo)}${p2(w.d)}${p2(w.h)}${p2(w.mi)}${p2(w.s)}${refTail}`;
    return {
      name,
      style: "bca",
      amount,
      time,
      heading: ["BCA m-transfer", "Transfer Berhasil"],
      rows: [
        ["Ke", to],
        ["Bank tujuan", bank],
        ["No. rekening", acc],
        ["No. referensi", ref],
        ["Waktu", time],
        // the payer's side (U4 item 3): the victim's own bank and masked account, for IASC "Data Korban"
        ["Dari", "Dewi Lestari"],
        ["Bank", "BCA rek. XXXXXX7764"],
      ],
      changed: [3, 4],
    };
  };
  const second = Math.floor(mapTime(wallMs("2026-11-20T21:56:04", tz), "id", paid) / 1000) * 1000;
  return [
    bca("id-receipt-1.png", paid, "Rp 2.500.000", "PT Layanan Nasabah", "BRI", "7712 0100 9834 105", "881"),
    bca("id-receipt-2.png", second, "Rp 1.500.000", "PT Verifikasi Aman", "BCA", "0231847562", "217"),
  ];
}
