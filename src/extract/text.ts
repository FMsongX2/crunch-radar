/**
 * Document → plain text lines. Runs entirely on the device.
 * The pdf.js module is injected so the same code runs in the browser
 * (standard build + worker) and in Node for the evaluation runner (legacy build).
 */

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
    }>;
  };
}

/** Column gap (in PDF units) above which two text runs on a line are separate table cells. */
const CELL_GAP = 12;

export async function pdfToText(pdfjs: PdfJsLike, data: Uint8Array): Promise<string> {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const runs = (content.items as PdfTextItem[]).filter((it) => typeof it.str === 'string' && it.str.trim() !== '');
    // Group runs into visual lines by baseline y, tolerant to small offsets.
    const lines: { y: number; h: number; runs: PdfTextItem[] }[] = [];
    for (const r of runs) {
      const y = r.transform[5];
      const h = Math.max(r.height || Math.abs(r.transform[3]) || 8, 4);
      const line = lines.find((l) => Math.abs(l.y - y) < Math.min(l.h, h) * 0.5);
      if (line) line.runs.push(r);
      else lines.push({ y, h, runs: [r] });
    }
    lines.sort((a, b) => b.y - a.y);
    for (const l of lines) {
      l.runs.sort((a, b) => a.transform[4] - b.transform[4]);
      let text = '';
      let lastEnd = -Infinity;
      for (const r of l.runs) {
        const x = r.transform[4];
        if (text !== '') {
          const gap = x - lastEnd;
          text += gap > CELL_GAP ? ' | ' : gap > 1 && !text.endsWith(' ') && !r.str.startsWith(' ') ? ' ' : '';
        }
        text += r.str;
        lastEnd = x + r.width;
      }
      pages.push(text.replace(/\s+/g, ' ').trim());
    }
  }
  return pages.filter((l) => l !== '').join('\n');
}

export async function docxToText(data: ArrayBuffer): Promise<string> {
  // Lazy chunk: mammoth is ~0.5 MB and only needed when a .docx is dropped.
  const mammoth = await import('mammoth');
  const res = await mammoth.extractRawText({ arrayBuffer: data });
  return res.value;
}
