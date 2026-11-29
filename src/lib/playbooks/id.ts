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

export const indonesiaPlaybook: Playbook = {
  id: "id",
  channelName: "Indonesia: IASC (OJK Anti-Scam Centre) and police report",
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
            { label: "Apakah Anda korban? (Are you the victim?)", from: "{meta.reporter}" },
            { label: "Hubungan dengan korban (Relationship to the victim)", from: "{meta.relation}", help: "Keluarga (family) or Wali (guardian)." },
          ],
        },
        {
          title: "Step 2: Data Korban (Victim)",
          fields: [
            { label: "Scan KTP / identitas (ID scan)", from: "The victim provides their own ID scan (under 1 MB)", help: "We cannot supply this." },
            { label: "Nama Bank (Bank name)", from: "Type the victim's bank name from the banking app" },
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
            { label: "Bukti Transfer (Transfer proof)", from: "Upload the receipt image. It is mandatory.", help: "Compressed to the upload limit for you." },
          ],
        },
        {
          title: "Step 5: Kronologi (Chronology)",
          fields: [
            { label: "Kronologi Kejadian (Chronology, with times)", from: "{meta.timeline}" },
            { label: "Ringkasan (Summary)", from: "scam.narrative" },
            { label: "Tangkapan layar percakapan (Chat screenshots, optional)", from: "Upload chat screenshots if you have them", optional: true },
          ],
        },
      ],
    },
  ],
  letters: [
    {
      id: "kronologi",
      title: "Kronologi Kejadian (chronology for the police report)",
      body: [
        "KRONOLOGI KEJADIAN",
        "Tanggal: {meta.today}",
        "",
        "Rekening korban: {victim.account}",
        "Rekening tujuan (pelaku): {suspect.account*}",
        "Bank tujuan: {suspect.bank*}",
        "Nama pemilik rekening tujuan: {suspect.name*}",
        "",
        "Transfer:",
        "{payments.list|id}",
        "",
        "Uraian kejadian:",
        "{scam.narrative}",
        "",
        "Urutan waktu:",
        "{meta.timeline}",
        "",
        "Bukti: salinan bukti yang dapat diverifikasi di {{verifyUrl}}",
        "Evidence pack sealed at {{sealedAt}} (independent timestamp)",
      ].join("\n"),
    },
  ],
  deadlines: [],
  uploadLimitBytes: 1024 * 1024,
  verifyNote: "Nothing is filed for you. Enter each IASC form yourself (captcha and 60-minute timer), then take the chronology to the police.",
};
