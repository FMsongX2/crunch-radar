// Node helper: extract text from PDFs with the same pdfToText used by the app.
import { readFileSync, writeFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfToText } from '../src/extract/text.ts';
for (const [src, dst] of process.argv.slice(2).reduce((a, x, i, arr) => (i % 2 ? a : [...a, [x, arr[i + 1]]]), [])) {
  const text = await pdfToText(pdfjs, new Uint8Array(readFileSync(src)));
  writeFileSync(dst, text);
}
