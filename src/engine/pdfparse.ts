// Parsers for GST portal PDFs (GSTR-1 summary, GSTR-3B) from positioned text.
// Text comes from pdf.js (see pdfload.ts); this file has no pdf.js dependency so it runs in tests.
import { Month, SalesRow } from "./types";
import { fyMonth } from "./importers";

export interface PItem { x: number; r: number; s: string }
export interface PLine { page: number; y: number; items: PItem[]; text: string }
export interface RawItem { str: string; transform: number[]; width: number }

/** Group pdf.js text items into visual lines (top to bottom, left to right). Rotated items (watermarks) are dropped. */
export function toLines(pages: RawItem[][]): PLine[] {
  const out: PLine[] = [];
  pages.forEach((items, pi) => {
    const its = items.filter((it) => it.str.trim() !== "" && Math.abs(it.transform[1]) < 0.01 && Math.abs(it.transform[2]) < 0.01)
      .map((it) => ({ x: it.transform[4], r: it.transform[4] + it.width, y: it.transform[5], s: it.str.trim() }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    let cur: PLine | null = null;
    for (const it of its) {
      if (!cur || Math.abs(cur.y - it.y) > 2.5) { cur = { page: pi + 1, y: it.y, items: [], text: "" }; out.push(cur); }
      cur.items.push({ x: it.x, r: it.r, s: it.s });
    }
  });
  for (const l of out) { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map((i) => i.s).join(" ").replace(/\s+/g, " "); }
  return out;
}

const NUM = /^\(?-?[\d,]*\d(\.\d+)?\)?$/;
const toN = (s: string) => { const neg = /^\(.*\)$/.test(s) || s.startsWith("-"); const v = Number(s.replace(/[(),\s-]/g, "")); return isFinite(v) ? (neg ? -v : v) : 0; };
const MONTHS_FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function period(lines: PLine[]) {
  let fy = "", month: Month | null = null, arnDate = "", gstin = "";
  for (const l of lines.slice(0, 40)) {
    const t = l.text;
    let m = /(?:Financial )?Year\s+(20\d{2}-\d{2})/i.exec(t); if (m) fy = m[1];
    m = /(?:Tax )?Period\s+([A-Za-z]+)/i.exec(t); if (m) { const i = MONTHS_FULL.indexOf(m[1].toLowerCase()); if (i >= 0) month = fyMonth(i); }
    m = /(?:ARN date|Date of ARN)\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(t); if (m) arnDate = `${m[3]}-${m[2]}-${m[1]}`;
    m = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9])\b/.exec(t); if (m && !gstin) gstin = m[1];
  }
  return { fy, month, arnDate, gstin };
}
/** numbers on a line, keeping "-" placeholders, left to right (label words before the first number are skipped) */
const tokens = (l: PLine) => l.items.filter((i) => NUM.test(i.s) || i.s === "-").map((i) => (i.s === "-" ? null : toN(i.s)));

// ------------------------------------------------------------------ GSTR-3B
export interface Gstr3bPdf { kind: "gstr3b"; fy: string; month: Month | null; gstin: string; vals: Record<string, number | string>; warnings: string[] }
export function parseGstr3bPdf(lines: PLine[]): Gstr3bPdf {
  const p = period(lines);
  const v: Record<string, number | string> = {};
  const warnings: string[] = [];
  const set = (pre: string, keys: string[], t: (number | null)[]) => keys.forEach((k, i) => { if (k && t[i] !== null && t[i] !== undefined) v[`${pre}_${k}`] = (Number(v[`${pre}_${k}`]) || 0) + (t[i] as number); });
  let sec = "", sub = "", pay = "";
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], t = l.text;
    if (/^3\.1 Details of Outward/i.test(t)) { sec = "31"; continue; }
    if (/^3\.1\.1 Details/i.test(t)) { sec = "311"; continue; }
    if (/^3\.2 /.test(t)) { sec = "32"; continue; }
    if (/^4\.? Eligible ITC/i.test(t)) { sec = "4"; sub = ""; continue; }
    if (/^5 Values of exempt/i.test(t)) { sec = "5"; continue; }
    if (/^5\.1 Interest/i.test(t)) { sec = "51"; continue; }
    if (/^6\.1 Payment of tax/i.test(t)) { sec = "61"; continue; }
    if (/^Breakup of tax liability/i.test(t)) { sec = "brk"; continue; }
    const tk = tokens(l);
    if (sec === "31") {
      const m = /^\((a|b|c ?|d|e)\)/.exec(t);
      if (m && tk.length) {
        const r = m[1].trim();
        const map: Record<string, [string, string[]]> = { a: ["31a", ["taxable", "igst", "cgst", "sgst", "cess"]], b: ["31b", ["taxable", "igst", "", "", "cess"]], c: ["31c", ["taxable"]], d: ["31d", ["taxable", "igst", "cgst", "sgst", "cess"]], e: ["31e", ["taxable"]] };
        set(map[r][0], map[r][1], tk); seen.add("31" + r);
      }
    } else if (sec === "311") {
      if (/^\(i\)/.test(t) && tk.length) { set("311i", ["taxable", "igst", "cgst", "sgst", "cess"], tk); seen.add("311i"); }
      else if (/^\(ii\)/.test(t) && tk.length) { set("311ii", ["taxable"], tk); seen.add("311ii"); }
    } else if (sec === "4") {
      if (/^A\. ITC Available/i.test(t)) { sub = "A"; continue; }
      if (/^B\. ITC Reversed/i.test(t)) { sub = "B"; continue; }
      if (/^C\. Net ITC/i.test(t)) { sub = "C"; continue; }
      if (/^\(?D\)? Other Details/i.test(t) || /^D\. Ineligible/i.test(t)) { sub = "D"; continue; }
      const m = /^\((\d)\)/.exec(t);
      if (m && tk.length >= 4) {
        const n = m[1], h = ["igst", "cgst", "sgst", "cess"];
        if (sub === "A") { set(`4a${n}`, n === "1" || n === "2" ? ["igst", "", "", "cess"] : h, tk.slice(-4)); seen.add("4A" + n); }
        else if (sub === "B") set(`4b${n}`, h, tk.slice(-4));
        else if (sub === "D") set(`4d${n}`, h, tk.slice(-4));
      }
    } else if (sec === "61") {
      if (/^\(A\) Other than reverse charge/i.test(t)) { pay = "A"; continue; }
      if (/^\(B\) Reverse charge/i.test(t)) { pay = "B"; continue; }
      const head = /^(Integrated|Central|State\/ ?UT|Cess)\b/.exec(t);
      if (head && tk.length >= 8 && pay) {
        const p0 = ({ Integrated: "pigst", Central: "pcgst", "State/UT": "psgst", Cess: "pcess" } as Record<string, string>)[head[1].replace(" ", "")];
        // columns: payable, adj. negative liability, net payable, ITC IGST, ITC CGST, ITC SGST, ITC Cess, cash, interest, late fee
        const [, , net, iI, iC, iS, iX, cash, intr, lf] = tk;
        const add = (k: string, x: number | null | undefined) => { if (x) v[`${p0}_${k}`] = (Number(v[`${p0}_${k}`]) || 0) + x; };
        add("payable", net);
        if (pay === "A") {
          if (p0 === "pigst") { add("itc_igst", iI); add("itc_cgst", iC); add("itc_sgst", iS); }
          if (p0 === "pcgst") { add("itc_igst", iI); add("itc_cgst", iC); }
          if (p0 === "psgst") { add("itc_igst", iI); add("itc_sgst", iS); }
          if (p0 === "pcess") add("itc_cess", iX);
        }
        add("cash", cash);
        if (intr) v.oth_interest = (Number(v.oth_interest) || 0) + intr;
        if (lf) v.oth_latefee = (Number(v.oth_latefee) || 0) + lf;
        seen.add("61" + pay + p0);
        if (tk[1]) warnings.push(`6.1 ${head[1]} tax: negative liability of ${tk[1]} adjusted; net payable used (FY 2024-25 Table 9 basis).`);
      }
    }
  }
  if (p.arnDate) v.oth_filed_on = p.arnDate;
  for (const k of ["31a", "4A5", "61Apigst"]) if (!seen.has(k)) warnings.push(`Section ${k.replace("61Apigst", "6.1")} not found - check this PDF's layout and the figures in Edit data.`);
  // every head starts at 0 so the month counts as entered
  return { kind: "gstr3b", fy: p.fy, month: p.month, gstin: p.gstin, vals: v, warnings };
}

// ------------------------------------------------------------------ GSTR-1 summary
export interface Gstr1Pdf { kind: "gstr1"; fy: string; month: Month | null; gstin: string; rows: SalesRow[]; totalLiability: number[] | null; warnings: string[] }
type Cols = { name: string; r: number }[];
function headerCols(l: PLine): Cols | null {
  const f = (re: RegExp) => l.items.filter((i) => re.test(i.s));
  if (!f(/^Value$/).length || !f(/^Integrated$/).length) return null;
  const groupEnd = (start: RegExp) => { const i0 = l.items.findIndex((i) => start.test(i.s)); let j = i0; while (j + 1 < l.items.length && !/^(Value|Integrated|Central|State\/|Cess|Description|No\.|Document)$/.test(l.items[j + 1].s)) j++; return l.items[j].r; };
  return [{ name: "value", r: groupEnd(/^Value$/) }, { name: "igst", r: groupEnd(/^Integrated$/) }, { name: "cgst", r: groupEnd(/^Central$/) }, { name: "sgst", r: groupEnd(/^State\//) }, { name: "cess", r: groupEnd(/^Cess$/) }];
}
function rowVals(l: PLine, cols: Cols) {
  const o: Record<string, number> = {};
  for (const it of l.items) {
    if (!NUM.test(it.s) || it.x < cols[0].r - 120) continue;
    let best = cols[0], d = Infinity;
    for (const c of cols) { const dd = Math.abs(c.r - it.r); if (dd < d) { d = dd; best = c; } }
    if (d < 45) o[best.name] = toN(it.s);
  }
  return o;
}
const STD = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
function rateOf(v: Record<string, number>) {
  const tax = (v.igst || 0) + (v.cgst || 0) + (v.sgst || 0);
  if (!v.value) return undefined;
  const r = (tax / v.value) * 100;
  const s = STD.find((x) => Math.abs(x - r) < 0.05);
  return s;
}
export function parseGstr1Pdf(lines: PLine[]): Gstr1Pdf {
  const p = period(lines);
  const rows: SalesRow[] = [];
  const warnings: string[] = [];
  let cols: Cols | null = null, sec = "", sub = "", totalLiability: number[] | null = null;
  // sign 0 = keep the PDF's own signs (amendments of advances); otherwise absolute value x sign
  const push = (code: string, v: Record<string, number>, sign = 1, note = "") => {
    if (!v.value && !v.igst && !v.cgst && !v.sgst && !v.cess) return;
    const f = (x?: number) => (sign === 0 ? x || 0 : sign * Math.abs(x || 0));
    rows.push({ month: p.month || "Apr", code, rate: rateOf(v), ref: `GSTR-1 PDF ${sec}${note ? " " + note : ""}`.trim(), taxable: f(v.value), igst: f(v.igst), cgst: f(v.cgst), sgst: f(v.sgst), cess: f(v.cess) });
  };
  const net = (v: Record<string, number>, up: string, dn: string) => {
    const s = (v.value || 0) + (v.igst || 0) + (v.cgst || 0) + (v.sgst || 0);
    if (s > 0) push(up, v); else if (s < 0) push(dn, v);
  };
  for (const l of lines) {
    const t = l.text;
    const h = headerCols(l); if (h) { cols = h; continue; }
    const sm = /^(4A|4B|5|6A|6B|6C|7|8|9A|9B|9C|10|11A\(1\)|11B\(1\)|11A|11B|12|13|14A|14|15A \((I|II)\)|15)\s*[-–]/.exec(t);
    if (sm) { sec = sm[1]; sub = t; continue; }
    if (/^Total Liability/i.test(t) && cols) { const v = rowVals(l, cols); totalLiability = [v.value || 0, v.igst || 0, v.cgst || 0, v.sgst || 0, v.cess || 0]; continue; }
    if (!cols) continue;
    const v = rowVals(l, cols);
    const isTotal = /^Total\b/.test(t) && !/Net off/.test(t);
    const has = (re: RegExp) => re.test(t);
    switch (sec) {
      case "4A": if (isTotal) push("B2B", v); break;
      case "4B": if (isTotal) push("RCM_OUT", v); break;
      case "5": if (isTotal) push("B2C", v); break;
      case "6A": if (has(/^- EXPWP/)) push("EXP_WP", v); else if (has(/^- EXPWOP/)) push("EXP_WOP", v); break;
      case "6B": if (has(/^- SEZWP/)) push("SEZ_WP", v); else if (has(/^- SEZWOP/)) push("SEZ_WOP", v); break;
      case "6C": if (isTotal) push("DEEMED", v); break;
      case "7": if (isTotal) push("B2C", v); break;
      case "8": if (has(/^- Nil/)) push("NIL", v); else if (has(/^- Exempted/)) push("EXEMPT", v); else if (has(/^- Non-GST/)) push("NONGST", v); break;
      case "9A":
        if (/Export|SEZ/.test(sub)) { if (has(/^- (EXPWP|SEZWP)/)) net(v, "AMD_TAX_UP", "AMD_TAX_DN"); else if (has(/^- (EXPWOP|SEZWOP)/)) net(v, "AMD_NT_UP", "AMD_NT_DN"); }
        else if (has(/^Net differential/)) net(v, /Reverse charge/.test(sub) ? "AMD_NT_UP" : "AMD_TAX_UP", /Reverse charge/.test(sub) ? "AMD_NT_DN" : "AMD_TAX_DN");
        break;
      case "9B":
        if (has(/Credit \/ Debit notes issued .*B2B Reverse charge/)) sub = "RC"; else if (has(/Credit \/ Debit notes issued .*SEZWP\/SEZWOP/)) sub = "SEZ"; else if (has(/Credit \/ Debit notes issued/)) sub = "TAX";
        if (has(/Net Total \(Debit notes/)) { const tax = (v.igst || 0) + (v.cgst || 0) + (v.sgst || 0); const nt = sub === "RC" || (sub === "SEZ" && !tax); net(v, nt ? "DN_NT" : "DN_TAX", nt ? "CN_NT" : "CN_TAX"); }
        if (has(/^- (B2CL|EXPWP)/)) net(v, "DN_TAX", "CN_TAX"); else if (has(/^- EXPWOP/)) net(v, "DN_NT", "CN_NT");
        break;
      case "9C":
        if (has(/^Net Differential amount/)) { const tax = (v.igst || 0) + (v.cgst || 0) + (v.sgst || 0); net(v, tax ? "AMD_TAX_UP" : "AMD_NT_UP", tax ? "AMD_TAX_DN" : "AMD_NT_DN"); }
        break;
      case "10": if (has(/^Net differential/)) net(v, "AMD_TAX_UP", "AMD_TAX_DN"); break;
      case "11A(1)": if (isTotal) push("ADV", v); break;
      case "11B(1)": if (isTotal) push("ADV", v, -1, "(adjusted)"); break;
      case "11A": if (isTotal && !/Amended/.test(t)) push("ADV", v, 0, "(amendment)"); break;
      case "11B": if (isTotal && !/Amended/.test(t)) { const neg: Record<string, number> = {}; for (const k in v) neg[k] = -v[k]; push("ADV", neg, 0, "(amendment)"); } break;
      case "14": if (has(/^\(b\) Liable to pay tax u\/s 9\(5\)/)) push("ECO95_SUP", v); break;
      case "15": if (isTotal) push("ECO95_OP", v); break;
    }
  }
  if (!cols) warnings.push("Column headings not found - this does not look like a GSTR-1 summary PDF.");
  if (totalLiability) {
    const tax = rows.reduce((a, r) => { const s = r.code === "RCM_OUT" || r.code.startsWith("AMD_NT") || ["EXP_WOP", "SEZ_WOP", "NIL", "EXEMPT", "NONGST", "CN_NT", "DN_NT", "ECO95_SUP"].includes(r.code) ? 0 : ["CN_TAX", "AMD_TAX_DN"].includes(r.code) ? -1 : 1; return a + s * ((r.igst || 0) + (r.cgst || 0) + (r.sgst || 0) + (r.cess || 0)); }, 0);
    const tl = totalLiability[1] + totalLiability[2] + totalLiability[3] + totalLiability[4];
    if (Math.abs(tax - tl) > 1) warnings.push(`Tax read (${tax.toFixed(2)}) differs from the PDF's Total Liability (${tl.toFixed(2)}) - check the rows in Edit data.`);
  }
  if (rows.some((r) => r.rate === undefined)) warnings.push("Rate is not shown in the GSTR-1 PDF; rows with mixed rates have no rate (only matters for the 9C rate-wise table if Part II basis is GSTR-1).");
  warnings.push("GSTR-1 PDF has no HSN-wise detail; use the GSTR-1 JSON or books for Table 17.");
  return { kind: "gstr1", fy: p.fy, month: p.month, gstin: p.gstin, rows, totalLiability, warnings };
}

// ------------------------------------------------------------------ GSTR-9 (system drafted or filed)
export interface Gstr9Pdf { kind: "gstr9"; draft: boolean; fy: string; gstin: string; rows: Record<string, { taxable?: number; cgst?: number; sgst?: number; igst?: number; cess?: number }>; t9: Record<string, { payable: number; cash: number; c: number; s: number; i: number; x: number }>; warnings: string[] }
export function parseGstr9Pdf(lines: PLine[]): Gstr9Pdf {
  const p = period(lines);
  let fy = p.fy;
  for (const l of lines.slice(0, 20)) { const m = /Financial Year\s+(20\d{2}-\d{2})/i.exec(l.text); if (m) fy = m[1]; }
  const draft = lines.slice(0, 10).some((l) => /System Drafted|For Reference only/i.test(l.text));
  const rows: Gstr9Pdf["rows"] = {};
  const t9: Gstr9Pdf["t9"] = {};
  const warnings: string[] = [];
  let table = "", cols: { name: string; r: number }[] = [], lastKey = "";
  const anchor = (l: PLine, re: RegExp, after?: RegExp) => {
    for (let i = 0; i < l.items.length; i++) if (re.test(l.items[i].s)) { if (after) { const j = l.items.slice(i + 1).find((x) => after.test(x.s)); return j ? j.r : l.items[i].r; } return l.items[i].r; }
    return undefined;
  };
  const T9KEY: Record<string, string> = { A: "9_igst", B: "9_cgst", C: "9_sgst", D: "9_cess", E: "9_int", F: "9_lf", G: "9_pen", H: "9_oth" };
  for (let li = 0; li < lines.length; li++) {
    const l = lines[li], t = l.text;
    const tm = /^(4|5|6|7|8|10|11|12|13|14|15|16|17|18|19)\s+(Details|Other|Supplies|Reversal|ITC|Differential|Particulars|Information|HSN|Late)/.exec(t);
    if (tm) { table = tm[1]; continue; }
    if (/^9\s+Description/.test(t) || /^Pt\.?\s*IV/.test(t)) table = "9";
    // column header: Part II/III style
    if (/\bCentral\b/.test(t) && /Integrated/.test(t) && table !== "9") {
      const prev = lines[li - 1]?.items || [];
      const val = [...prev, ...l.items].find((x) => /^Value/.test(x.s)) || [...prev, ...l.items].find((x) => /^Taxable$/.test(x.s));
      cols = [
        ...(val ? [{ name: "taxable", r: val.r }] : []),
        { name: "cgst", r: anchor(l, /^Central$/)! }, { name: "sgst", r: anchor(l, /^State$/, /^UT$/) ?? anchor(l, /^State/)! },
        { name: "igst", r: anchor(l, /^Integrated$/)! }, { name: "cess", r: anchor(l, /^Cess/)! },
      ].filter((c) => c.r !== undefined);
      continue;
    }
    if (table === "9" && /\bCentral\b/.test(t) && /Integrated/.test(t)) {
      const block = lines.slice(Math.max(0, li - 4), li + 1).flatMap((x) => x.items);
      const pay = block.find((x) => /^Payable$/.test(x.s) && x.x < 300), cash = block.find((x) => /^Cash/.test(x.s));
      const total = block.filter((x) => /^Paid$/.test(x.s) && x.x > 550).sort((a, b) => a.x - b.x);
      cols = [{ name: "payable", r: pay?.r ?? 226 }, { name: "cash", r: cash?.r ?? 316 }, { name: "c", r: anchor(l, /^Central$/, /^Tax$/)! }, { name: "s", r: anchor(l, /^State$/, /^UT$/)! }, { name: "i", r: anchor(l, /^Integrated$/)! }, { name: "x", r: anchor(l, /^Cess/)! }, { name: "total", r: total[0]?.r ?? 684 }, { name: "diff", r: total[total.length - 1]?.r ?? 797 }];
      continue;
    }
    if (!table || !cols.length) continue;
    const first = l.items[0];
    const keyM = first && first.x < 75 && /^([A-O]\d?)$/.exec(first.s);
    const typeItem = l.items.find((x) => /^(Inputs|Capital|Input)$/.test(x.s) && x.x > 380 && x.x < 480);
    if (!keyM && !typeItem) continue;
    const vals: Record<string, number> = {};
    for (const it of l.items) {
      if (!NUM.test(it.s) || it === first) continue;
      let best = cols[0], dd = Infinity;
      for (const c of cols) { const x = Math.abs(c.r - it.r); if (x < dd) { dd = x; best = c; } }
      if (dd < 40) vals[best.name] = toN(it.s);
    }
    if (keyM) lastKey = keyM[1];
    if (!Object.keys(vals).length) continue;
    if (table === "9") {
      const k = T9KEY[lastKey];
      if (k) t9[k] = { payable: vals.payable || 0, cash: vals.cash || 0, c: vals.c || 0, s: vals.s || 0, i: vals.i || 0, x: vals.x || 0 };
      continue;
    }
    const type = typeItem ? { Inputs: "Inputs", Capital: "Capital Goods", Input: "Input Services" }[typeItem.s] : "";
    const key = `${table}${lastKey}${type ? "_" + type : ""}`;
    rows[key] = vals as Gstr9Pdf["rows"][string];
  }
  if (!Object.keys(rows).length) warnings.push("No GSTR-9 table rows were read - check the PDF.");
  if (draft) warnings.push("System-drafted GSTR-9 (for reference): Part II from GSTR-1, 6A from 3B, Table 9 from 3B 6.1. Your working may differ where books are the basis.");
  return { kind: "gstr9", draft, fy, gstin: p.gstin, rows, t9, warnings };
}
