"use client";
import { useEffect, useState } from "react";
import { ocrImage } from "@/lib/ocr/ocr";
import { parseReceipt, type ReceiptFields } from "@/lib/ocr/receipt";

export default function OcrDemo() {
  const [fields, setFields] = useState<ReceiptFields | null>(null);
  const [ms, setMs] = useState<number | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      try {
        const blob = await (await fetch("/demo/in-receipt.png")).blob();
        const t0 = performance.now();
        const ocr = await ocrImage(blob, ["eng"]);
        setFields(parseReceipt(ocr, "IN"));
        setMs(Math.round(performance.now() - t0));
      } catch (e) {
        setErr(String(e));
      }
    })();
  }, []);
  return (
    <main className="p-6">
      <h1>OCR check</h1>
      {err && <p data-testid="err">{err}</p>}
      <p>
        amount: <span data-testid="amount">{fields?.amount?.value ?? ""}</span>
      </p>
      <p>
        ref: <span data-testid="ref">{fields?.ref?.value ?? ""}</span>
      </p>
      <p>
        ms: <span data-testid="ms">{ms ?? ""}</span>
      </p>
    </main>
  );
}
