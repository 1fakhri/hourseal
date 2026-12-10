// Which sentences of a text read as English (U4 item 4): an Indonesian official form (IASC, the police chronology) is
// written in Bahasa Indonesia throughout, so an AI story or chronology written in English is kept out of it. A small,
// deterministic check by function words: a sentence is English when it has at least two common English function words
// and more of them than Indonesian ones. Names, tokens ([ACC-1]), amounts and quoted chat are not words of either list,
// so they never decide it. Pure, linear in the text.

const EN = new Set(
  (
    "the and to of was were is are am i my me mine we our us they them their he she him his her it its that this these " +
    "those for with from on at as by an a have has had be been being asked told sent paid transferred then after before " +
    "which who when would could should not but so there into about because while also again"
  ).split(" "),
);
const ID = new Set(
  (
    "saya aku kami kita mereka dia ia beliau yang dan atau ke dari di pada untuk dengan tidak bukan ini itu sudah telah " +
    "akan sedang lalu kemudian karena oleh juga bahwa sebagai atas nama meminta mengirim mengirimkan mentransfer " +
    "menelepon menghubungi mengaku dihubungi diminta pelaku rekening uang kode biaya tersebut setelah sebelum saat agar " +
    "supaya bu ibu pak bapak sebesar menulis kodenya dicantumkan sini lagi baru sadar penipuan transaksi"
  ).split(" "),
);
const TOKEN = /\[[A-Z]+-\d+\]/g;

/** One sentence reads as English. */
export function isEnglish(sentence: string): boolean {
  const words = sentence.replace(TOKEN, " ").toLowerCase().match(/\p{L}+/gu) ?? [];
  let en = 0;
  let id = 0;
  for (const w of words) {
    if (EN.has(w)) en++;
    else if (ID.has(w)) id++;
  }
  return en >= 2 && en > id;
}

/** The sentences of `text` (split at . ! ? followed by white space, and at line breaks) that read as English. */
export function englishSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n/)
    .map((s) => s.trim())
    .filter((s) => s && isEnglish(s));
}

/** Any sentence of `text` reads as English. */
export const readsEnglish = (text: string): boolean => englishSentences(text).length > 0;
