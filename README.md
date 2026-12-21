# HourSeal

**HourSeal turns a scam victim's WhatsApp chat and payment receipt into exactly what their country's fraud channel needs in the first hour (the 1930 call and cybercrime portal in India, the IASC report in Indonesia), then seals the evidence with an independent timestamp that anyone can check.**

**Try it, no sign-up:** https://hourseal.vercel.app/demo. Pick a sample case and press every button yourself; each visitor gets a fresh case.

**Watch the 2-minute demo:** https://youtu.be/LwZ-YZQmCfY. Meera is a sample case and her story is illustrative; every screen in it is the real app.

![HourSeal landing page: a petrol hero, "Just been scammed? The next hour matters.", with "I just got scammed" and "Try the sample case", above the India sample case's home screen and its golden-hour clock](docs/landing.png)

## Who it's for

The person who has just been scammed, or the son or daughter helping them, on a phone. Scam money moves on within about an hour, and the helplines that can stop it ask for exact details (the amount, the time, the transaction reference, the account the money went to) from someone who is shaking. HourSeal is a calm, four-step web app (Evidence, Check, Report, Seal) with one clear next step on every screen.

## What it does in the first hour

The case opens with a golden-hour countdown and the one thing to do first. You add the WhatsApp chat export and a screenshot of each payment, tap which name in the chat is yours, and HourSeal reads them on your phone.

- **India:**
  - a call script for the **1930** helpline call ("Say this to the 1930 operator"): amount, time, UTR and the UPI ID you paid;
  - the **cybercrime.gov.in** (NCRP) complaint form answers, in the portal's order, with its 24-hour registration deadline. The portal needs an Indian phone number to log in, so its field names come from published guides, and the app says they may differ slightly;
  - a complaint letter to your bank, due within three working days.
- **Indonesia:**
  - one **IASC** report per pair of victim and scammer accounts (two transfers to two accounts makes two forms), each with its receipt compressed under IASC's 1 MB upload limit;
  - a chronology in Bahasa Indonesia for the form, and a police chronology (Kronologi Kejadian) to copy or download as a PDF.

Every answer has a one-tap copy button. Nothing is ever filed for you.

**Privacy:** your files and the real account numbers, UPI IDs and phone numbers never leave your phone; the AI only ever sees the wording of your chat and receipt, with those details replaced by labels, and the app shows you exactly what it sends.

## How the AI is used

I kept the AI's job narrow on purpose: it turns a frightening chat into a timeline and a story, and it never decides a number.

- **What Gemini gets.** Before anything leaves the phone, account and card numbers, UPI IDs, phone numbers, ID and case numbers, one-time codes and the names it recognises are swapped for labels like `[UPI-1]`. A "What the AI sees" panel shows your chat and receipt next to exactly what is sent, and "Show the exact text sent" opens the request word for word. The server refuses any request that still contains a run of nine or more digits or a UPI handle.
- **What Gemini does.** Google Gemini returns structured JSON: a timeline, the payments, the scam type and a short story. For Indonesia it writes the story and chronology in Bahasa Indonesia, because the IASC form and the police need it. The server rejects any answer that mentions a label that wasn't in the input, and filters what the AI wrote: links, contact details and sentences that tell the reader to do something or undermine the complaint (a scammer's "it was a gift") are taken out, and the user is told.
- **Hedged models.** `gemini-3.5-flash-lite` goes first. If it hasn't answered within a few seconds, `gemini-3.1-flash-lite` starts alongside it and the first good answer wins. The order is set by `GEMINI_MODELS`.
- **Rules fallback.** If no model answers in time, plain rules fill what they can from the receipt and the screen says so ("The AI is busy, so we filled what we could from your receipt"), and you write the story yourself. The rules also run alongside the AI: a payment or suspect account the rules found that the AI left out comes back as a check for you.
- **You check the values, the code checks them first.** Plain TypeScript validators check every number against the receipt: a UTR has 12 digits, IFSC and UPI formats, Indonesian bank codes, and the amount and time in the chat against the receipt. Check is three guided steps, one decision each:
  - **What doesn't match.** In the India sample, the chat says ₹50,000 and the receipt says ₹49,999. HourSeal shows both, with the amount ringed on each, and you choose. It never guesses.
  - **The numbers.** Each one read from your receipt, and each says where it came from ("Read from your receipt").
  - **Who you paid.** Only what you mark as the scammer's goes in the report. A fake FIR number that looks like an account is flagged "This may be a case number, not a bank account".

  The AI's story only goes into the report after you've read it, and you can edit it or leave it out. If the story says you paid an account or UPI ID that isn't on your receipt, code flags it on the story card before it can go in.

![Check, one question per page in the India sample case: "Your receipt says ₹49,999. In the chat, you said you sent ₹50,000.", both amounts ringed in red pen, and the victim chooses which one they paid](docs/check-mismatch.png)

## Sealing and the public verify page

One tap sends the SHA-256 fingerprints of your files and a salted hash of your confirmed answers (not the files, not the numbers) to an independent **RFC 3161** timestamp authority (DigiCert), which signs the time it saw them. You get a PDF evidence pack built on your phone, the sealed files, and a public verify link you can send on WhatsApp.

Anyone you send it to, such as the bank, the police or a lawyer, can drop the original files on the verify page and see "unchanged since sealing" or "1 file is different". The fingerprints and the timestamp token's signature are checked in their own browser, so they don't have to trust my server. The page says what this proves (these exact files existed, unchanged, at that time) and what it doesn't (that the chat or receipt is genuine). New evidence is sealed as version 2, and version 1 stays valid.

The seal itself is drawn from the pack's own fingerprint: each mark around its rim is one character of the hash. It is pressed while the pack is sealed, holds in petrol on the verify page when every file matches, and turns red and cracks when a file is different.

**See it hold:** the India sample case is sealed at https://hourseal.vercel.app/verify/LS87ldnd5vB0UVtBxDic0g. Download its two files from that page ([receipt-1.png](public/sample/receipt-1.png) and [chat-export-1.zip](public/sample/chat-export-1.zip) are also in this repo), drop the two files back on it and the seal holds; change one byte of either and it cracks.

![Verify page after an edited receipt is dropped: "1 file is different", the DigiCert timestamp still confirmed, and the seal cracked in red](docs/verify-tampered.png)

The sample cases use a staged chat and synthetic receipts: I'm in Indonesia and can't make a UPI payment. Everything after that runs for real: the OCR, the labelling, the AI call, the checks and the timestamp.

## Run it

You need Node 22+, a Supabase project and a Gemini API key.

```bash
cp .env.example .env.local        # fill in real values; never commit .env.local
npm install
node scripts/apply-migration.mjs  # applies supabase/migrations/*.sql to SUPABASE_DB_URL
npm run dev                       # http://localhost:3000
```

- **Required in `.env.local`:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL` (the pooler connection string) and `GEMINI_API_KEY`. The server refuses to start with a missing or placeholder value.
- **Optional:** `GEMINI_MODELS` (model order), `TSA_PRIMARY` / `TSA_FALLBACK` (timestamp authorities), `GROQ_API_KEY` (an extra fallback provider, used only when set). `CRON_SECRET` is required in production only.
- **Supabase:** turn on anonymous sign-ins (victims never create an account). The settings the app relies on are listed in [docs/supabase-settings.md](docs/supabase-settings.md).
- **Sample cases:** open `/demo` and pick the India or Indonesia sample case. Each visitor gets a fresh copy, labelled as a sample case, and sample cases are removed after 7 days.

## Known limits

- Only the most recent 12,000 characters of a long chat are checked; an earlier payment can be added by hand on Check, and the screen says so.
- OCR works well on screenshots, less well on photos of a screen. Every number is shown next to where it came from so you can catch a misread.
- The India portal field names come from published guides, not a live login.
- It runs on Gemini's free tier, so at busy times the rules fallback fills the form and you write the story yourself. On the free tier Google may use the labelled text it receives to improve its products; the app says so before you extract.
- Usage limits are per session and per IP, so many people behind one mobile network IP share a budget. Anonymous sign-in has no CAPTCHA, so no one in a panic (or judging) is blocked.
- Sealed packs (fingerprints and the timestamp token) stay on the server so the verify link keeps working.
- A seal proves the files haven't changed since sealing, not that they are genuine. HourSeal isn't legal advice, and it makes no promise about what a court will accept.

## Stack

Next.js 16 and React 19 (TypeScript, Tailwind CSS 4) on Vercel · Supabase (anonymous auth, Postgres with row-level security on every table) · Google Gemini via `@google/genai` · tesseract.js OCR (English and Indonesian, in the browser) · WebCrypto SHA-256 · pkijs and asn1js for RFC 3161 · pdf-lib · JSZip · IndexedDB.

On the phone: the WhatsApp export parser (Android and iPhone formats), OCR, fingerprints, the labelling, and the files, OCR text and confirmed answers in IndexedDB. On the server: a case ID with its country and, for sealed packs, the fingerprints, the timestamp token and a random link. Never names, numbers or files. Each country is a playbook (channel, form fields in order, scripts, letters, deadlines, upload limits, time zone) rendered by one engine, which is why India and Indonesia are the same product.

I built HourSeal solo for SLAY HACKS 2026. Claude Code (Anthropic's coding agent) wrote most of the code under my direction, and I made the product, design and privacy decisions. In the live app, Gemini is the only AI model that sees any case text.

Developer notes (tests, deployment): [DEVELOPING.md](DEVELOPING.md). License: [MIT](LICENSE).
