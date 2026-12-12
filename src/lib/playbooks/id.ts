// Indonesia playbook. Sources (research, Task 7 brief):
//  - IASC (OJK Indonesia Anti-Scam Centre, iasc.ojk.go.id) is a five-step wizard with a captcha and a 60-minute
//    timer; uploads are 1-2 MB (we use 1 MB). It supports reporting on behalf of the victim
//    ("Tidak, saya mewakili korban", roles Keluarga/Wali).
//  - Required: ID scan (the victim provides it), both parties' bank details (bank, account number, account holder
//    name), exact transfer time and amount, the transfer proof (receipt image, mandatory), a timed chronology.
//    Chat screenshots are optional. ONE FORM PER victim-account -> suspect-account pair.
//  - A police report is still needed separately: the chronology letter ("Kronologi Kejadian").
// Labels are the Indonesian ones as on IASC where known, with English helper text in brackets.
import type { Playbook } from "./types";

const OWN_ACCOUNT_LINE = "Nomor rekening saya: {victim.account}";

export const indonesiaPlaybook: Playbook = {
  id: "id",
  channelName: "IASC (the OJK Anti-Scam Centre) and the police report, Indonesia",
  forms: [
    {
      id: "iasc",
      title: "IASC report",
      perSuspectAccount: true,
      notes: [
        "The IASC wizard has five steps, a captcha and a 60-minute timer. Have everything below open before you start.",
      ],
      steps: [
        {
          title: "Step 1: Data Pelapor (Reporter)",
          fields: [
            {
              label: "Apakah Anda korban? (Are you the victim?)",
              do: {
                victim: 'Choose "Ya, saya korban" (yes, it was my money).',
                family: 'Choose "Tidak, saya mewakili korban" (no, I am reporting for them).',
              },
            },
            {
              label: "Hubungan dengan korban (Relationship to the victim)",
              do: {
                victim: "Skip this. It is only for someone reporting for another person.",
                family: 'Choose "Keluarga" (family), or "Wali" (guardian) if that fits better.',
              },
            },
          ],
        },
        {
          title: "Step 2: Data Korban (Victim)",
          fields: [
            {
              label: "Scan KTP / identitas (ID scan)",
              do: { victim: "Upload a scan of your KTP (ID card), under 1 MB.", family: "Upload a scan of their KTP (ID card), under 1 MB." },
            },
            { label: "Nama Bank (Bank name)", from: "victim.bank", help: "As it appears in the banking app." },
            { label: "Nomor Rekening (Account number)", from: "victim.account" },
          ],
        },
        {
          title: "Step 3: Data Pelaku (Suspect account)",
          fields: [
            { label: "Nama Bank (Bank name)", from: "suspect.bank" },
            { label: "Nomor Rekening (Account number)", from: "suspect.account" },
            { label: "Nama Pemilik Rekening (Account holder name)", from: "suspect.name" },
          ],
        },
        {
          title: "Step 4: Data Transaksi (Transaction)",
          perPayment: true,
          fields: [
            { label: "Waktu Transfer (Exact transfer time)", from: "payment.time" },
            { label: "Nominal (Amount)", from: "payment.amount" },
            {
              label: "Bukti Transfer (Transfer proof)",
              do: { victim: "Upload the receipt image below. IASC needs it.", family: "Upload the receipt image below. IASC needs it." },
            },
          ],
        },
        {
          title: "Step 5: Kronologi (Chronology)",
          fields: [
            { label: "Kronologi Kejadian (Chronology, with times)", from: "{meta.timeline}", shared: true },
            { label: "Ringkasan (Summary)", from: "scam.narrative", shared: true },
            {
              label: "Tangkapan layar percakapan (Chat screenshots)",
              optional: true,
              do: { victim: "If you have them, upload screenshots of the chat.", family: "If they have them, upload screenshots of the chat." },
            },
          ],
        },
      ],
    },
  ],
  letters: [
    {
      id: "kronologi",
      title: "Kronologi Kejadian (chronology for the police report)",
      lang: "id",
      // Indonesian template text; only the facts are inserted (dates in Indonesian, amounts in rupiah)
      body: [
        "KRONOLOGI KEJADIAN",
        "Tanggal: {meta.today|id}",
        "",
        "Saya yang bertanda tangan di bawah ini melaporkan penipuan yang saya alami, dengan kronologi sebagai berikut:",
        "",
        "{meta.firstContact|omit}",
        "{scam.type|id}",
        "{payments.list|id}",
        "Total kerugian: {payments.total}.",
        "",
        OWN_ACCOUNT_LINE,
        "Bank saya: {victim.bank|omit}",
        "Rekening tujuan (pelaku): {suspect.account*}",
        "Bank tujuan: {suspect.bank*|omit}",
        "Nama pemilik rekening tujuan: {suspect.holders|omit}",
        "",
        "Bukti: salinan bukti yang dapat diperiksa di {{verifyUrl}}",
        "Bukti disegel pada {{sealedAtId}} (cap waktu independen).",
        "",
        "Demikian kronologi ini saya buat dengan sebenar-benarnya.",
        "",
        "Nama: ____________",
        "Tanda tangan: ____________",
      ].join("\n"),
      fillIns: ["your name and signature"],
    },
  ],
  deadlines: [],
  uploadLimitBytes: 1024 * 1024,
  verifyNote: "Nothing is filed for you. Enter each IASC form yourself (captcha and 60-minute timer), then take the chronology to the police.",
  // the receipt shows the account only masked: the police need the full number, so it is left to fill in, with the
  // digits the receipt shows (U5 fix round 1)
  maskedAccountLines: { [OWN_ACCOUNT_LINE]: "Nomor rekening saya: {blank} (berakhiran {last})" },
};
