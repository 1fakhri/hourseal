"use client";
// Reading evidence on the device: the WhatsApp export (zip or txt) is parsed; a receipt screenshot is read with
// on-device OCR and parsed. Nothing here sends anything anywhere.
import { readExport } from "@/lib/chat/readExport";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { assertAcceptableImage, fitSize } from "@/lib/ocr/guard";
import { parseReceipt } from "@/lib/ocr/receipt";
import type { LocalFile } from "@/lib/store/db";
import type { ChatSlot, ReceiptSlot } from "./data";

export type Kind = LocalFile["kind"];

export function classify(file: { name: string; type: string }): Kind | null {
  if (/\.(zip|txt)$/i.test(file.name) || /^(application\/(x-)?zip(-compressed)?|text\/plain)$/i.test(file.type)) return "chat_export";
  if (/^image\//i.test(file.type) || /\.(png|jpe?g|webp|heic|gif)$/i.test(file.name)) return "receipt";
  return null;
}

export function mimeOf(file: { name: string; type: string }, kind: Kind): string {
  if (file.type) return file.type;
  if (kind === "chat_export") return /\.zip$/i.test(file.name) ? "application/zip" : "text/plain";
  return /\.png$/i.test(file.name) ? "image/png" : /\.webp$/i.test(file.name) ? "image/webp" : "image/jpeg";
}

/** The stored blob as a File again (readExport looks at the name to spot a zip). */
export const asFile = (f: Pick<LocalFile, "blob" | "name" | "mime">) =>
  f.blob instanceof File ? f.blob : new File([f.blob], f.name, { type: f.mime });

export async function readChat(file: File, fileId: string, tz: string, dateOrder?: "dmy" | "mdy"): Promise<ChatSlot> {
  const { text, media } = await readExport(file);
  const parsed = parseWhatsAppExport(text, { tz, ...(dateOrder ? { dateOrder } : {}) });
  return {
    fileId,
    messages: parsed.messages,
    senders: parsed.senders,
    dateOrder: parsed.dateOrder,
    ambiguous: dateOrder ? false : parsed.ambiguous,
    orderChosen: Boolean(dateOrder),
    mediaCount: media.length,
  };
}

/** Throws the guard's own message for a wrong type or a file over 10 MB. */
export function checkImage(file: File) {
  assertAcceptableImage({ size: file.size, type: file.type || mimeOf(file, "receipt") });
}

export async function readReceipt(file: File, fileId: string, country: "in" | "id"): Promise<ReceiptSlot> {
  const { ocrImage } = await import("@/lib/ocr/ocr");
  const img = file.type ? file : new File([file], file.name, { type: mimeOf(file, "receipt") });
  const ocr = await ocrImage(img, country === "id" ? ["eng", "ind"] : ["eng"]);
  // bounding boxes are in the pixels OCR read (the image is downsized past 2400 px)
  const bmp = await createImageBitmap(img);
  const size = fitSize(bmp.width, bmp.height) ?? { width: bmp.width, height: bmp.height };
  bmp.close();
  return { fileId, fields: parseReceipt(ocr, country === "id" ? "ID" : "IN"), width: size.width, height: size.height };
}

/** The receipt fields found, for the file row ("amount, time, reference"). */
export function foundKeys(r: ReceiptSlot): string[] {
  return (["amount", "time", "ref", "payee", "account"] as const).filter((k) => r.fields[k]?.value);
}
