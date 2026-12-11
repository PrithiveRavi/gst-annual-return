// Minimal, dependency-light .xlsx/.xlsm reader and in-place cell writer (fflate + regex).
// The writer edits only the target cells' XML, so macros, buttons, protection and
// data validations of the GSTN offline tools are preserved.
import { unzipSync, zipSync, strFromU8, strToU8, Zippable } from "fflate";

export type CellVal = string | number | boolean | null;
export interface Sheet { name: string; cells: Map<string, CellVal>; maxRow: number }
export interface Book { sheets: Sheet[]; byName: Record<string, Sheet> }

const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, "&");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function sheetPaths(files: Record<string, Uint8Array>): [string, string][] {
  const wb = strFromU8(files["xl/workbook.xml"]);
  const rels = strFromU8(files["xl/_rels/workbook.xml.rels"]);
  const rid: Record<string, string> = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1], t = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && t) rid[id] = t.startsWith("/") ? t.slice(1) : t.startsWith("xl/") ? t : "xl/" + t;
  }
  const out: [string, string][] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unesc(/name="([^"]*)"/.exec(m[0])![1]);
    const id = /r:id="([^"]+)"/.exec(m[0])![1];
    out.push([name, rid[id]]);
  }
  return out;
}

export function readXlsx(bytes: Uint8Array, onlySheets?: string[]): Book {
  const files = unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/") && !f.name.includes("media/") && !f.name.endsWith(".bin") });
  const ss: string[] = [];
  if (files["xl/sharedStrings.xml"]) {
    const x = strFromU8(files["xl/sharedStrings.xml"]);
    for (const si of x.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let t = "";
      for (const tm of si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += tm[1];
      ss.push(unesc(t));
    }
  }
  const book: Book = { sheets: [], byName: {} };
  for (const [name, path] of sheetPaths(files)) {
    if (onlySheets && !onlySheets.includes(name)) continue;
    const x = files[path] ? strFromU8(files[path]) : "";
    const cells = new Map<string, CellVal>();
    let maxRow = 0;
    for (const m of x.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = m[1] + m[2], attrs = m[3], inner = m[4] || "";
      const t = /\st="([^"]+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val: CellVal = null;
      if (t === "s" && v !== undefined) val = ss[+v] ?? null;
      else if (t === "inlineStr") { let s = ""; for (const tm of inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += tm[1]; val = unesc(s); }
      else if (t === "str") val = v !== undefined ? unesc(v) : null;
      else if (t === "b") val = v === "1";
      else if (t === "e") val = null;
      else if (v !== undefined) val = +v;
      if (val !== null && val !== "") { cells.set(ref, val); maxRow = Math.max(maxRow, +m[2]); }
    }
    const sh = { name, cells, maxRow };
    book.sheets.push(sh);
    book.byName[name] = sh;
  }
  return book;
}

export const colNum = (c: string) => [...c].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
export const colLet = (n: number) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
export const excelDate = (serial: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000)).toISOString().slice(0, 10);
export const toSerial = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000 : null; };

function cellXml(ref: string, attrs: string, value: CellVal): string {
  const s = /\ss="\d+"/.exec(attrs || "")?.[0] || "";
  if (value === null || value === undefined || value === "") return `<c r="${ref}"${s}/>`;
  if (typeof value === "number") {
    const v = Math.round(value * 100) / 100;
    return `<c r="${ref}"${s}><v>${v}</v></c>`;
  }
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(String(value))}</t></is></c>`;
}

function updateRow(content: string, rownum: number, upd: Map<string, CellVal>): string {
  const cells: { col: string; attrs: string; xml: string }[] = [];
  for (const m of (content || "").matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) cells.push({ col: m[1], attrs: m[3], xml: m[0] });
  const have = new Map(cells.map((c) => [c.col, c]));
  for (const [col, val] of upd) {
    const ref = `${col}${rownum}`;
    const c = have.get(col);
    if (c) c.xml = cellXml(ref, c.attrs, val);
    else { const nc = { col, attrs: "", xml: cellXml(ref, "", val) }; cells.push(nc); have.set(col, nc); }
  }
  cells.sort((a, b) => colNum(a.col) - colNum(b.col));
  return cells.map((c) => c.xml).join("");
}

export function setCells(xml: string, updates: Map<number, Map<string, CellVal>>): string {
  const m = /<sheetData>([\s\S]*)<\/sheetData>|<sheetData\/>/.exec(xml)!;
  const body = m[1] || "";
  const pieces: string[] = [];
  const done = new Set<number>();
  let pos = 0;
  const rowRe = /<row ([^>]*?)r="(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  for (const rm of body.matchAll(rowRe)) {
    const rnum = +rm[2];
    for (const nr of [...updates.keys()].filter((k) => k < rnum && !done.has(k)).sort((a, b) => a - b)) {
      pieces.push(`<row r="${nr}">${updateRow("", nr, updates.get(nr)!)}</row>`); done.add(nr);
    }
    pieces.push(body.slice(pos, rm.index));
    if (updates.has(rnum)) {
      const attrs = ` ${rm[1]}r="${rnum}"${rm[3]}`.replace(/\sspans="[^"]*"/, "").trim();
      pieces.push(`<row ${attrs}>${updateRow(rm[4] || "", rnum, updates.get(rnum)!)}</row>`);
      done.add(rnum);
    } else pieces.push(rm[0]);
    pos = rm.index! + rm[0].length;
  }
  pieces.push(body.slice(pos));
  for (const nr of [...updates.keys()].filter((k) => !done.has(k)).sort((a, b) => a - b)) pieces.push(`<row r="${nr}">${updateRow("", nr, updates.get(nr)!)}</row>`);
  return xml.slice(0, m.index) + "<sheetData>" + pieces.join("") + "</sheetData>" + xml.slice(m.index + m[0].length);
}

/** edits: sheet name -> ("A1" -> value). Returns new file bytes; every other part is copied unchanged. */
export function writeCells(src: Uint8Array, edits: Record<string, Record<string, CellVal>>): Uint8Array {
  const files = unzipSync(src);
  const paths = Object.fromEntries(sheetPaths(files));
  for (const [sheet, cells] of Object.entries(edits)) {
    const p = paths[sheet];
    if (!p) throw new Error(`sheet not found: ${sheet}`);
    const upd = new Map<number, Map<string, CellVal>>();
    for (const [ref, v] of Object.entries(cells)) {
      const mm = /^([A-Z]+)(\d+)$/.exec(ref)!;
      if (!upd.has(+mm[2])) upd.set(+mm[2], new Map());
      upd.get(+mm[2])!.set(mm[1], v);
    }
    files[p] = strToU8(setCells(strFromU8(files[p]), upd));
  }
  let wb = strFromU8(files["xl/workbook.xml"]);
  if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr([^>]*?)\/>/, (_, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"/>`);
  else wb = wb.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>');
  files["xl/workbook.xml"] = strToU8(wb);
  const z: Zippable = {};
  for (const [k, v] of Object.entries(files)) z[k] = [v, { level: 6 }];
  return zipSync(z);
}

/** Locked-cell lookup for a sheet of an .xlsm (style-based protection). */
export function lockedCells(bytes: Uint8Array, sheetName: string): Set<string> {
  const files = unzipSync(bytes, { filter: (f) => f.name === "xl/styles.xml" || f.name.startsWith("xl/worksheets/") || f.name === "xl/workbook.xml" || f.name === "xl/_rels/workbook.xml.rels" });
  const styles = strFromU8(files["xl/styles.xml"]);
  const xfsBlock = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] || "";
  const unlocked: boolean[] = [];
  for (const m of xfsBlock.matchAll(/<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)) unlocked.push(/locked="0"/.test(m[2] || ""));
  const p = Object.fromEntries(sheetPaths(files))[sheetName];
  const x = strFromU8(files[p]);
  const locked = new Set<string>();
  for (const m of x.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>)/g)) {
    const s = /\ss="(\d+)"/.exec(m[2])?.[1];
    if (!unlocked[s ? +s : 0]) locked.add(m[1]);
  }
  return locked;
}
