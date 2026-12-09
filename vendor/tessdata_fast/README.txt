LSTM "fast" models for on-device receipt OCR, from https://github.com/tesseract-ocr/tessdata_fast
(commit 87416418657359cb625c412a48b6e1d6d41c29bd, Apache License 2.0), gzipped with gzip -9.
scripts/copy-tessdata.mjs copies them to public/tessdata at install and build time.

They replace @tesseract.js-data/*/4.0.0_best_int (eng 2.95 MB, ind 1.19 MB gzipped): the demo receipt
fixtures read the same fields with these (see src/lib/ocr/__fixtures__ and e2e/ocr.dev.spec.ts).

sha256 (uncompressed .traineddata):
  eng 7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2  (4,113,088 bytes; 1,976,309 gzipped)
  ind 69786901da87ab8766c1ea7fbb10b28f2110c14da3f6c8f2735df131fba95d88  (1,122,661 bytes;   609,600 gzipped)
