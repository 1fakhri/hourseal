import { describe, expect, it } from "vitest";
import { readsIndonesian, usableAsIndonesian } from "./language";

// U5 item 2: model text in an Indonesian case is used only when it reads as Indonesian, not merely when it fails to
// read as clearly English (one-word English fragments have too few function words to count as English)
describe("usableAsIndonesian: a positive Indonesian signal, sentence by sentence", () => {
  it("rejects typical one-line English model timeline entries", () => {
    for (const s of ["Transferred Rp 1.500.000.", "Scammer requested OTP.", "Sent Rp 2.500.000 to [ACC-1].", "Victim paid the fee."]) {
      expect(usableAsIndonesian(s), s).toBe(false);
    }
  });

  it("accepts the same lines in Bahasa Indonesia", () => {
    for (const s of ["Korban mentransfer Rp 1.500.000.", "Pelaku meminta kode OTP.", "Pelaku meminta saya mentransfer Rp 2.500.000 ke rekening [ACC-1]."]) {
      expect(usableAsIndonesian(s), s).toBe(true);
    }
  });

  it("accepts what Gemini actually wrote for the Indonesia demo (U4 frames u4-gemini-id-12c and -15), tokens as sent", () => {
    const lines = [
      "Saya menghubungi layanan pelanggan untuk bertanya tentang kartu kredit saya.",
      "CS Bank Nusantara mengklaim ada transaksi mencurigakan sebesar Rp 12.500.000 pada kartu saya.",
      "CS Bank Nusantara meminta kode OTP dan mengancam akan memblokir kartu saya jika tidak diberikan.",
      "Saya mengirimkan kode OTP. Kodenya tidak dicantumkan di sini.",
      "Pelaku meminta saya mentransfer biaya verifikasi sebesar Rp 2.500.000 ke rekening [ACC-1] atas nama PT Layanan Nasabah.",
      "Saya mentransfer dana sebesar Rp 2.500.000 ke rekening [ACC-1] atas nama PT Layanan Nasabah dengan referensi [REF-1].",
      "Pelaku meminta tambahan biaya aktivasi sebesar Rp 1.500.000 ke rekening [ACC-2] atas nama PT Verifikasi Aman.",
      "Saya mentransfer uang sebesar Rp 1.500.000 ke rekening [ACC-2].",
      "Saya menyadari telah ditipu setelah saldo saya berkurang sebesar Rp 4.000.000.",
      "Saya dihubungi oleh CS Bank Nusantara yang mengaku dari pihak Customer Service bank dan mengklaim ada transaksi mencurigakan sebesar Rp 12.500.000 pada kartu saya. Pelaku menakut-nakuti saya bahwa kartu akan diblokir jika saya tidak menyerahkan kode OTP dan melakukan transfer verifikasi.",
    ];
    for (const s of lines) expect(usableAsIndonesian(s), s).toBe(true);
  });

  it("a line of only numbers and names carries no Indonesian, so it is not used (the forms get the quoted chat instead)", () => {
    for (const s of ["CS Bank Nusantara, Rp 2.500.000, [ACC-1].", "21:42 Rp 1.500.000", "[ACC-1] [NAME-2]"]) expect(usableAsIndonesian(s), s).toBe(false);
  });

  it("every sentence must read as Indonesian: one English sentence in an Indonesian story makes it unusable", () => {
    expect(usableAsIndonesian("Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara. Lost Rp 4.000.000.")).toBe(false);
    expect(
      usableAsIndonesian(
        "Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara. Mereka meminta kode OTP dan saya mengirimkannya. Kemudian saya mentransfer Rp 2.500.000 ke rekening [ACC-1] sebagai biaya verifikasi.",
      ),
    ).toBe(true);
  });

  it("an abbreviation's full stop does not end a sentence (a.n., Rp., No.)", () => {
    expect(usableAsIndonesian("Saya mentransfer Rp 2.500.000 ke rekening [ACC-1] a.n. PT Layanan Nasabah.")).toBe(true);
    expect(usableAsIndonesian("Pelaku mengirim No. rekening [ACC-1] lewat WhatsApp.")).toBe(true);
  });

  it("empty text has nothing to use or reject", () => {
    expect(usableAsIndonesian("")).toBe(true);
    expect(usableAsIndonesian("   ")).toBe(true);
  });

  it("readsIndonesian: at least one Indonesian function word, and no fewer than English ones", () => {
    expect(readsIndonesian("Pelaku minta OTP")).toBe(true); // 1 Indonesian ("pelaku"), 0 English
    expect(readsIndonesian("Pelaku requested OTP")).toBe(true); // 1 Indonesian, 1 English ("requested"): a tie is enough
    expect(readsIndonesian("Scammer requested OTP")).toBe(false); // 0 Indonesian
    expect(readsIndonesian("The scammer asked saya for the OTP")).toBe(false);
  });
});
