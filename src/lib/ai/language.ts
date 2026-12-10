// Which language a text reads as (U4 item 4, U5 item 2): an Indonesian official form (IASC, the police chronology) is
// written in Bahasa Indonesia throughout, so model text reaches it only when it reads as Indonesian. A small,
// deterministic check by function words. Names, tokens ([ACC-1]), amounts and quoted chat are words of neither list.
// - usableAsIndonesian (the gate for model text in an Indonesian case): every sentence has at least one Indonesian
//   function word, and no fewer than English ones. A positive signal is needed, so a short English fragment with one
//   function word or none ("Transferred Rp 1.500.000.", "Scammer requested OTP.") is not used, and neither is a line of
//   only names and numbers (it says nothing a form can use, and reads the same to this check as "Scammer requested OTP.").
// - englishSentences (used by the tests to check the forms): a sentence with at least two English function words and
//   more of them than Indonesian ones.
// Pure, linear in the text.

const EN = new Set(
  (
    "the and to of was were is are am i my me mine we our us they them their he she him his her it its that this these " +
    "those for with from on at as by an a have has had be been being asked told sent paid transferred then after before " +
    "which who when would could should not but so there into about because while also again requested claimed called " +
    "said received contacted demanded instructed realized realised scammer victim caller"
  ).split(" "),
);
const ID = new Set(
  (
    "saya aku kami kita mereka dia ia beliau yang dan atau ke dari di pada untuk dengan tidak bukan ini itu sudah telah " +
    "akan sedang lalu kemudian karena oleh juga bahwa sebagai atas nama meminta mengirim mengirimkan mentransfer " +
    "menelepon menghubungi mengaku dihubungi diminta pelaku rekening uang kode biaya tersebut setelah sebelum saat agar " +
    "supaya bu ibu pak bapak sebesar menulis kodenya dicantumkan sini lagi baru sadar penipuan transaksi korban kerugian " +
    "adalah ada para pun saja hanya masih belum harus bisa dapat kepada bagi tentang hingga sampai namun tetapi tapi " +
    "jika kalau maka sehingga yaitu yakni sejumlah sebanyak jumlah melalui lewat mengatakan berkata menyuruh memberikan " +
    "memberi menerima diterima dikirim ditransfer melakukan membayar pembayaran nomor menggunakan mendapat menipu " +
    "ditipu mengancam meminjam pinjaman lalu kembali"
  ).split(" "),
);
const TOKEN = /\[[A-Z]+-\d+\]/g;

function counts(sentence: string): { en: number; id: number } {
  const words = sentence.replace(TOKEN, " ").toLowerCase().match(/\p{L}+/gu) ?? [];
  let en = 0;
  let id = 0;
  for (const w of words) {
    if (EN.has(w)) en++;
    else if (ID.has(w)) id++;
  }
  return { en, id };
}

/** One sentence reads as English. */
export function isEnglish(sentence: string): boolean {
  const { en, id } = counts(sentence);
  return en >= 2 && en > id;
}

/** One sentence reads as Indonesian: at least one Indonesian function word, and no fewer than English ones. */
export function readsIndonesian(sentence: string): boolean {
  const { en, id } = counts(sentence);
  return id >= 1 && id >= en;
}

// a full stop after a common abbreviation ("a.n. PT …", "Rp. 2.500.000", "No. rekening") does not end a sentence
const ABBREV = /(?:\ba\.n|\bu\.p|\bs\.d|\b(?:rp|no|dll|dsb|tgl|jl|bpk|sdr|yth|mr|mrs|dr))\.$/i;
/** The sentences of `text`: split at . ! ? followed by white space (not after an abbreviation), and at line breaks. */
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    let cur = "";
    for (const part of line.split(/(?<=[.!?])\s+/)) {
      cur = cur ? `${cur} ${part}` : part;
      if (!ABBREV.test(cur)) {
        out.push(cur);
        cur = "";
      }
    }
    if (cur) out.push(cur);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** The sentences of `text` that read as English. */
export function englishSentences(text: string): string[] {
  return sentencesOf(text).filter(isEnglish);
}

/** Model text an Indonesian form may use: every sentence reads as Indonesian (empty text has nothing to reject). */
export function usableAsIndonesian(text: string): boolean {
  return sentencesOf(text).every(readsIndonesian);
}
