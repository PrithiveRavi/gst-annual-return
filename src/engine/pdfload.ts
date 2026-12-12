// Browser PDF text extraction with pdf.js (loaded on first use).
import { toLines, PLine, RawItem } from "./pdfparse";

export async function pdfLines(bytes: Uint8Array): Promise<PLine[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const pages: RawItem[][] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items as unknown as RawItem[]);
  await doc.destroy();
  return toLines(pages);
}
