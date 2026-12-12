// Smart import on sample files: node test/smart.ts <dir with g1.pdf g3b.pdf g2b.xlsx g7.xlsx all.zip>
import { readFileSync } from "fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { toLines, RawItem } from "../src/engine/pdfparse";
import { detectAll } from "../src/engine/smart";
import { emptyData } from "../src/engine/types";
import { compute } from "../src/engine/engine";
const pdf = async (b: Uint8Array) => { const doc = await getDocument({ data: b.slice(), disableWorker: true } as never).promise; const pages: RawItem[][] = []; for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items as RawItem[]); return toLines(pages); };
const dir = process.argv[2];
const files = (process.argv[3] ? process.argv[3].split(",") : ["g1.pdf", "g3b.pdf", "g2b.xlsx", "g7.xlsx", "all.zip"]).map((n) => ({ name: n, bytes: new Uint8Array(readFileSync(`${dir}/${n}`)) }));
const det = await detectAll(files, "2025-26", pdf);
for (const d of det) console.log(`[${d.include ? "x" : " "}] ${d.file} -> ${d.kind} (${d.format}) ${d.fy || ""} ${d.months.join(",")}\n     ${d.summary}${d.warnings.length ? "\n     ! " + d.warnings.join("\n     ! ") : ""}`);
const data = emptyData(); data.cover.fy = "2025-26";
for (const d of det) if (d.include && d.apply) console.log("  ->", d.apply(data));
const r = compute(data);
const b = r.r1[0], i = 9;
console.log("R1 Jan: books", b.rows[i][0], "GSTR-1", b.rows[i][1], "3B", b.rows[i][2], "| R2 Jan IGST 2B", r.r2[0].rows[i][1], "3B", r.r2[0].rows[i][2], "| 2B invoices months", Object.keys(data._twoB || {}).length, "| TDS Jul", data.IN_EInv_EWB.Jul);
