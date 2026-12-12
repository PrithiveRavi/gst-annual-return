// Parses sample portal PDFs with pdf.js (legacy build, no worker) and prints what the importer reads.
import { readFileSync } from "fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { toLines, parseGstr1Pdf, parseGstr3bPdf, RawItem } from "../src/engine/pdfparse";
async function lines(f: string) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(f)), disableWorker: true } as never).promise;
  const pages: RawItem[][] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items as RawItem[]);
  return toLines(pages);
}
const dir = process.argv[2];
const g1 = parseGstr1Pdf(await lines(dir + "/g1.pdf"));
console.log("GSTR-1", g1.fy, g1.month, g1.gstin, JSON.stringify(g1.rows), g1.totalLiability, g1.warnings);
const g3 = parseGstr3bPdf(await lines(dir + "/g3b.pdf"));
console.log("GSTR-3B", g3.fy, g3.month, g3.gstin, g3.vals, g3.warnings);
