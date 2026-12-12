// Importers for portal downloads and accounting registers -> ClientData pieces.
import { readXlsx, excelDate, CellVal, colLet } from "./xlsx";
import { HsnRow, ItcRow, MONTHS, Month, SalesRow } from "./types";

const num = (x: unknown) => { if (typeof x === "number") return x; if (x === null || x === undefined) return 0; const s = String(x).replace(/[₹,\s]/g, ""); const m = /^\((.*)\)$/.exec(s); const v = Number(m ? "-" + m[1] : s); return isFinite(v) ? v : 0; };
const MNAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** calendar month index (0-11) -> FY month key */
export const fyMonth = (calMonth0: number): Month => MONTHS[(calMonth0 + 9) % 12];
export function monthFromPeriod(fp: string): Month | null { // "042024" or "04-2024"
  const m = /^(\d{2})\D?(\d{4})$/.exec(String(fp).trim());
  return m ? fyMonth(+m[1] - 1) : null;
}
/** Month and FY of a date-like value: Excel serial, 2025-04-01, 01/04/2025, 1-Apr-2025, Apr'25, April 2025, 042025. */
export function periodOf(v: unknown): { month: Month; fy: string } | null {
  if (v === null || v === undefined || v === "") return null;
  let y = 0, m0 = -1;
  if (typeof v === "number") { if (v < 20000 || v > 80000) return null; const iso = excelDate(v); y = +iso.slice(0, 4); m0 = +iso.slice(5, 7) - 1; }
  else {
    const s = String(v).trim();
    let m: RegExpExecArray | null;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) { y = +m[1]; m0 = +m[2] - 1; }
    else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s))) { y = +m[3]; m0 = +m[2] - 1; }
    else if ((m = /^(\d{1,2})[-\s]([A-Za-z]{3,})[-\s,]*(\d{2,4})$/.exec(s))) { y = +m[3]; m0 = MNAMES.findIndex((x) => x.startsWith(m![2].toLowerCase().slice(0, 3))); }
    else if ((m = /^([A-Za-z]{3,})\.?\s*['’\-\s,]\s*(\d{2,4})$/.exec(s))) { y = +m[2]; m0 = MNAMES.findIndex((x) => x.startsWith(m![1].toLowerCase().slice(0, 3))); }
    else if ((m = /^(\d{2})(\d{4})$/.exec(s))) { m0 = +m[1] - 1; y = +m[2]; }
    else return null;
  }
  if (m0 < 0 || m0 > 11 || !y) return null;
  if (y < 100) y += 2000;
  const fyStart = m0 >= 3 ? y : y - 1;
  return { month: fyMonth(m0), fy: `${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}` };
}
export function monthFromDate(v: unknown): Month | null {
  const p = periodOf(v);
  if (p) return p.month;
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v > 20000 && v < 80000 ? fyMonth(+excelDate(v).slice(5, 7) - 1) : null;
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return fyMonth(+m[2] - 1);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) return fyMonth(+m[2] - 1);
  m = /^(\d{1,2})[-\s]([A-Za-z]{3,})[-\s](\d{2,4})$/.exec(s);
  if (m) { const i = MNAMES.findIndex((x) => x.startsWith(m![2].toLowerCase().slice(0, 3))); return i >= 0 ? fyMonth(i) : null; }
  if (MONTHS.includes(s as Month)) return s as Month;
  return null;
}

// ------------------------------------------------------------------ tables
export interface Table { sheet: string; headers: string[]; rows: CellVal[][] }
export function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ""));
}
/** Read every sheet of an xlsx (or a CSV) as tables with an auto-detected header row. */
export function readTables(bytes: Uint8Array, filename: string): Table[] {
  if (/\.csv$/i.test(filename)) {
    const rows = parseCsv(new TextDecoder().decode(bytes));
    return [toTable("CSV", rows as CellVal[][])];
  }
  if (/\.xls$/i.test(filename)) throw new Error("Old .xls format: please save the file as .xlsx or .csv and upload again.");
  const book = readXlsx(bytes);
  return book.sheets.map((sh) => {
    let maxCol = 0;
    for (const k of sh.cells.keys()) maxCol = Math.max(maxCol, [...k.replace(/\d+/g, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0));
    const rows: CellVal[][] = [];
    for (let r = 1; r <= sh.maxRow; r++) { const row: CellVal[] = []; for (let c = 1; c <= maxCol; c++) row.push(sh.cells.get(colLet(c) + r) ?? null); rows.push(row); }
    return toTable(sh.name, rows);
  }).filter((t) => t.rows.length > 0);
}
function toTable(sheet: string, rows: CellVal[][]): Table {
  let best = 0, bestScore = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const textCells = rows[i].filter((c) => typeof c === "string" && c.trim() !== "" && isNaN(Number(c))).length;
    if (textCells > bestScore) { bestScore = textCells; best = i; }
  }
  const txt = (c: CellVal) => (typeof c === "string" && c.trim() !== "" && isNaN(Number(c)) ? c.replace(/\s+/g, " ").trim() : "");
  const cur = rows[best] || [];
  const prev = best > 0 ? rows[best - 1] : [];
  const usePrev = prev.filter((c) => txt(c)).length >= 2;
  let carry = "";
  const headers = cur.map((h, j) => {
    const p = usePrev ? txt(prev[j]) : "";
    if (p) carry = p; else if (!txt(h)) carry = "";
    const own = txt(h);
    const full = usePrev ? (p && own ? `${p} ${own}` : own ? (carry ? `${carry} ${own}` : own) : p) : own;
    return full || `Column ${colLet(j + 1)}`;
  });
  return { sheet, headers, rows: rows.slice(best + 1).filter((r) => r.some((c) => c !== null && c !== "")) };
}

// ------------------------------------------------------------------ registers
export type SalesMap = { date?: number; month?: number; gstin?: number; inv?: number; taxable?: number; igst?: number; cgst?: number; sgst?: number; cess?: number; rate?: number; hsn?: number; vtype?: number };
export type PurchMap = SalesMap & { name?: number; invdate?: number };
const guess = (headers: string[], pats: RegExp[], avoid?: RegExp) => { for (const p of pats) { const j = headers.findIndex((h) => p.test(h) && !(avoid && avoid.test(h))); if (j >= 0) return j; } return undefined; };
export function guessMap(headers: string[]): PurchMap {
  return {
    date: guess(headers, [/^date$/i, /invoice date|voucher date|inv\.? ?date|bill date|doc(ument)? date/i, /date/i]),
    gstin: guess(headers, [/gstin|gst no|gst number|uin/i]),
    inv: guess(headers, [/invoice no|inv\.? ?no|voucher no|bill no|doc(ument)? no|invoice number/i]),
    name: guess(headers, [/party|particulars|supplier|customer|name/i], /gstin/i),
    taxable: guess(headers, [/taxable/i, /assessable/i, /value/i], /invoice value|total/i),
    igst: guess(headers, [/igst|integrated/i]),
    cgst: guess(headers, [/cgst|central/i]),
    sgst: guess(headers, [/sgst|utgst|state/i], /place|pos/i),
    cess: guess(headers, [/cess/i]),
    rate: guess(headers, [/rate|gst ?%|tax ?%/i]),
    hsn: guess(headers, [/hsn|sac/i]),
    vtype: guess(headers, [/voucher type|vch type|type/i]),
  };
}
const cell = (r: CellVal[], j?: number) => (j === undefined ? null : r[j]);
const rateOf = (taxable: number, tax: number) => { if (!taxable) return 0; const r = (tax / taxable) * 100; const std = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]; return std.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a), 0); };

export function registerToSales(t: Table, m: SalesMap, opts: { exportPattern?: string } = {}): { rows: SalesRow[]; skipped: number } {
  const rows: SalesRow[] = []; let skipped = 0;
  for (const r of t.rows) {
    const month = m.month !== undefined ? monthFromDate(cell(r, m.month)) : monthFromDate(cell(r, m.date));
    const taxable = num(cell(r, m.taxable));
    if (!month || (!taxable && !num(cell(r, m.igst)) && !num(cell(r, m.cgst)))) { skipped++; continue; }
    const igst = num(cell(r, m.igst)), cgst = num(cell(r, m.cgst)), sgst = num(cell(r, m.sgst)), cess = num(cell(r, m.cess));
    const gstin = String(cell(r, m.gstin) ?? "").trim().toUpperCase();
    const vt = String(cell(r, m.vtype) ?? "").toLowerCase();
    const tax = igst + cgst + sgst;
    let code = /^[0-9]{2}[A-Z0-9]{13}$/.test(gstin) ? "B2B" : "B2C";
    if (/export/i.test(vt) || (opts.exportPattern && new RegExp(opts.exportPattern, "i").test(vt))) code = tax ? "EXP_WP" : "EXP_WOP";
    else if (!tax) code = /exempt/.test(vt) ? "EXEMPT" : /non.?gst/.test(vt) ? "NONGST" : "NIL";
    const sign = taxable < 0 || /credit/.test(vt) ? -1 : 1;
    if (/credit/.test(vt) || taxable < 0) code = tax ? "CN_TAX" : "CN_NT";
    else if (/debit/.test(vt)) code = tax ? "DN_TAX" : "DN_NT";
    const rate = m.rate !== undefined ? num(cell(r, m.rate)) : rateOf(taxable, tax);
    rows.push({ month, code, rate, hsn: m.hsn !== undefined ? String(cell(r, m.hsn) ?? "") : undefined, ref: String(cell(r, m.inv) ?? ""), taxable: Math.abs(taxable) * (sign < 0 && taxable < 0 ? 1 : 1), igst: Math.abs(igst), cgst: Math.abs(cgst), sgst: Math.abs(sgst), cess: Math.abs(cess) });
  }
  return { rows, skipped };
}

export function registerToItc(t: Table, m: PurchMap, defaults: { nature: string; type: string; elig: string }): { rows: ItcRow[]; skipped: number } {
  const rows: ItcRow[] = []; let skipped = 0;
  for (const r of t.rows) {
    const month = m.month !== undefined ? monthFromDate(cell(r, m.month)) : monthFromDate(cell(r, m.date));
    const taxable = num(cell(r, m.taxable));
    if (!month || (!taxable && !num(cell(r, m.igst)) && !num(cell(r, m.cgst)))) { skipped++; continue; }
    const igst = num(cell(r, m.igst)), cgst = num(cell(r, m.cgst)), sgst = num(cell(r, m.sgst)), cess = num(cell(r, m.cess));
    const d = cell(r, m.invdate ?? m.date);
    rows.push({
      month, nature: defaults.nature, type: defaults.type, elig: defaults.elig, claim: month,
      rate: m.rate !== undefined ? num(cell(r, m.rate)) : rateOf(taxable, igst + cgst + sgst),
      gstin: String(cell(r, m.gstin) ?? "").trim().toUpperCase(), name: String(cell(r, m.name) ?? ""), inv_no: String(cell(r, m.inv) ?? ""),
      inv_date: typeof d === "number" ? excelDate(d) : d ? String(d) : undefined, taxable, igst, cgst, sgst, cess,
    });
  }
  return { rows, skipped };
}

// ------------------------------------------------------------------ GSTR-2B Excel
export interface TwoBInvoice { gstin: string; name: string; inv_no: string; date: string; taxable: number; igst: number; cgst: number; sgst: number; cess: number; section: string; rcm: boolean; available: boolean }
export interface TwoBResult { month: Month | null; grid: Record<string, number>; invoices: TwoBInvoice[]; warnings: string[] }
export function parse2B(bytes: Uint8Array): TwoBResult {
  const book = readXlsx(bytes);
  const warnings: string[] = [];
  let month: Month | null = null;
  // tax period from the read-me / summary sheets
  for (const sh of book.sheets.slice(0, 3)) for (const [ref, v] of sh.cells) {
    if (month || typeof v !== "string") continue;
    const m = /(january|february|march|april|may|june|july|august|september|october|november|december)\s*[-,]?\s*(\d{4})/i.exec(v);
    if (m) { month = fyMonth(MNAMES.indexOf(m[1].toLowerCase())); continue; }
    if (/tax period/i.test(v)) {
      const row = ref.replace(/[A-Z]+/, ""), col = [...ref.replace(/\d+/, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
      for (let c = col + 1; c <= col + 4 && !month; c++) {
        const nv = String(sh.cells.get(colLet(c) + row) ?? "").trim().toLowerCase();
        const i = MNAMES.findIndex((x) => nv.startsWith(x));
        if (i >= 0) month = fyMonth(i);
      }
    }
  }
  const grid: Record<string, number> = {};
  const add = (k: string, v: number) => (grid[k] = (grid[k] || 0) + v);
  const invoices: TwoBInvoice[] = [];
  for (const sh of book.sheets) {
    const name = sh.name.toUpperCase().replace(/\s/g, "");
    const kind = name === "B2B" ? "b2b" : name === "B2B-CDNR" || name === "B2BCDNR" ? "cdnr" : name === "ISD" ? "isd" : name === "IMPG" ? "impg" : name === "IMPGSEZ" ? "impgsez" : name === "ECO" ? "b2b" : null;
    if (/A$/.test(name) && ["B2BA", "B2B-CDNRA", "ISDA", "ECOA", "IMPGA", "IMPGSEZA"].includes(name)) {
      let cnt = 0; for (const _ of sh.cells) cnt++;
      if (cnt > 40) warnings.push(`${sh.name}: amendment rows present - amended values are NOT added automatically; adjust B2B/CDNR for the net change.`);
      continue;
    }
    if (!kind) continue;
    // header rows: find the row with "GSTIN" / "Reference" / "Taxable"; join with next row for sub-headers
    let hr = 0;
    for (let r = 1; r <= Math.min(sh.maxRow, 15); r++) {
      const vals = [...Array(40)].map((_, c) => sh.cells.get(colLet(c + 1) + r)).filter((v) => typeof v === "string") as string[];
      if (vals.some((v) => /gstin of|taxable value|reference date|port code/i.test(v))) { hr = r; break; }
    }
    if (!hr) { warnings.push(`${sh.name}: header row not found - sheet skipped`); continue; }
    const head: string[] = [];
    for (let c = 1; c <= 40; c++) {
      const a = sh.cells.get(colLet(c) + hr), b = sh.cells.get(colLet(c) + (hr + 1));
      head.push(`${a ?? ""} ${typeof b === "string" ? b : ""}`.toLowerCase());
    }
    const subHeader = head.some((h) => /integrated tax|central tax/.test(h)) && [...Array(40)].some((_, c) => /integrated|central/i.test(String(sh.cells.get(colLet(c + 1) + (hr + 1)) ?? "")));
    const first = hr + (subHeader ? 2 : 1);
    const f = (re: RegExp) => { const j = head.findIndex((h) => re.test(h)); return j < 0 ? -1 : j + 1; };
    const cG = f(/gstin of (supplier|isd)/), cN = f(/trade\/legal|legal name|trade name/), cI = f(/(invoice|note|document|boe|bill of entry) ?(number|no)/), cD = f(/(invoice|note|document|boe|bill of entry)? ?date/),
      cT = f(/taxable value/), cIG = f(/integrated tax/), cCG = f(/central tax/), cSG = f(/state\/ut tax|state tax/), cCS = f(/cess/), cR = f(/reverse charge/), cA = f(/itc availability|eligibility of itc/), cNT = f(/note type/);
    for (let r = first; r <= sh.maxRow; r++) {
      const g = (c: number) => (c > 0 ? sh.cells.get(colLet(c) + r) ?? null : null);
      const taxable = num(g(cT)), ig = num(g(cIG)), cg = num(g(cCG)), sg = num(g(cSG)), cs = num(g(cCS));
      if (!taxable && !ig && !cg && !sg) continue;
      if (typeof g(cG) === "string" && /total/i.test(String(g(cG)))) continue;
      const rcm = /^y/i.test(String(g(cR) ?? ""));
      const available = !/^no/i.test(String(g(cA) ?? "yes"));
      const sign = kind === "cdnr" && !/debit/i.test(String(g(cNT) ?? "credit")) ? -1 : 1;
      const dv = g(cD);
      invoices.push({ gstin: String(g(cG) ?? ""), name: String(g(cN) ?? ""), inv_no: String(g(cI) ?? ""), date: typeof dv === "number" ? excelDate(dv) : String(dv ?? ""), taxable: sign * taxable, igst: sign * ig, cgst: sign * cg, sgst: sign * sg, cess: sign * cs, section: sh.name, rcm, available });
      if (kind === "impg" || kind === "impgsez") { add(`${kind}_taxable`, taxable); add(`${kind}_igst`, ig); add(`${kind}_cess`, cs); continue; }
      if (kind === "isd") { if (available) { add("isd_igst", ig); add("isd_cgst", cg); add("isd_sgst", sg); add("isd_cess", cs); } else { add("na_igst", ig); add("na_cgst", cg); add("na_sgst", sg); add("na_cess", cs); } continue; }
      const k = !available ? "na" : rcm ? "rcm" : kind;
      if (k !== "na") add(`${k}_taxable`, sign * taxable);
      add(`${k}_igst`, sign * ig); add(`${k}_cgst`, sign * cg); add(`${k}_sgst`, sign * sg); add(`${k}_cess`, sign * cs);
    }
  }
  if (!month) warnings.push("Tax period not found in the file - choose the month.");
  return { month, grid, invoices, warnings };
}

// ------------------------------------------------------------------ GSTR-1 JSON
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function parseGstr1Json(j: J): { month: Month | null; rows: SalesRow[]; hsn: HsnRow[]; warnings: string[] } {
  const month = monthFromPeriod(j.fp || j.ret_period || "");
  const warnings: string[] = [];
  if (!month) warnings.push("Return period (fp) not found in the JSON.");
  const acc = new Map<string, SalesRow>();
  const put = (code: string, it: J, sign = 1) => {
    const rate = num(it.rt);
    const k = `${code}|${rate}`;
    const row = acc.get(k) || { month: month || "Apr", code, rate, ref: "GSTR-1 JSON", taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 };
    row.taxable! += sign * num(it.txval ?? it.ad_amt); row.igst! += sign * num(it.iamt); row.cgst! += sign * num(it.camt); row.sgst! += sign * num(it.samt); row.cess! += sign * num(it.csamt);
    acc.set(k, row);
  };
  const items = (inv: J) => (inv.itms || []).map((x: J) => x.itm_det || x);
  for (const p of j.b2b || []) for (const inv of p.inv || []) {
    const t = inv.inv_typ || "R";
    const code = inv.rchrg === "Y" ? "RCM_OUT" : t === "SEWP" ? "SEZ_WP" : t === "SEWOP" ? "SEZ_WOP" : t === "DE" ? "DEEMED" : "B2B";
    for (const it of items(inv)) put(code, it);
  }
  for (const p of j.b2cl || []) for (const inv of p.inv || []) for (const it of items(inv)) put("B2C", it);
  for (const it of j.b2cs || []) put("B2C", it);
  for (const e of j.exp || []) for (const inv of e.inv || []) for (const it of inv.itms || []) put(e.exp_typ === "WOPAY" ? "EXP_WOP" : "EXP_WP", it);
  for (const p of j.cdnr || []) for (const nt of p.nt || []) for (const it of items(nt)) put(nt.ntty === "D" ? "DN_TAX" : "CN_TAX", it);
  for (const nt of j.cdnur || []) for (const it of items(nt)) put(nt.ntty === "D" ? "DN_TAX" : "CN_TAX", it);
  for (const a of j.at || []) for (const it of a.itms || []) put("ADV", it);
  for (const a of j.txpd || []) for (const it of a.itms || []) put("ADV", it, -1);
  for (const n of j.nil?.inv || []) {
    if (num(n.expt_amt)) put("EXEMPT", { txval: n.expt_amt, rt: 0 });
    if (num(n.nil_amt)) put("NIL", { txval: n.nil_amt, rt: 0 });
    if (num(n.ngsup_amt)) put("NONGST", { txval: n.ngsup_amt, rt: 0 });
  }
  for (const s of j.supeco?.clttx || []) put("ECO95_OP", { txval: s.suppval, iamt: s.igst, camt: s.cgst, samt: s.sgst, csamt: s.cess, rt: 0 });
  for (const s of j.supeco?.paytx || []) put("ECO95_SUP", { txval: s.suppval, rt: 0 });
  const amd = ["b2ba", "b2cla", "b2csa", "cdnra", "cdnura", "expa", "ata", "txpda"].filter((k) => (j[k] || []).length);
  if (amd.length) warnings.push(`Amendment sections present (${amd.join(", ")}) - enter their net effect as AMD_* rows.`);
  const hsn: HsnRow[] = [];
  const hsnData = j.hsn?.data || [...(j.hsn?.hsn_b2b || []), ...(j.hsn?.hsn_b2c || [])];
  for (const h of hsnData) hsn.push({ hsn: String(h.hsn_sc || ""), desc: h.desc || "", uqc: h.uqc || "OTH", qty: num(h.qty), taxable: num(h.txval), rate: num(h.rt), igst: num(h.iamt), cgst: num(h.camt), sgst: num(h.samt), cess: num(h.csamt), conc: "No" });
  return { month, rows: [...acc.values()], hsn, warnings };
}

// ------------------------------------------------------------------ GSTR-3B JSON
export function parseGstr3bJson(j: J): { month: Month | null; vals: Record<string, number>; warnings: string[] } {
  const month = monthFromPeriod(j.ret_period || j.fp || "");
  const v: Record<string, number> = {};
  const warnings: string[] = [];
  const set = (pre: string, o: J | undefined, keys: string[]) => {
    if (!o) return;
    const m: Record<string, string> = { taxable: "txval", igst: "iamt", cgst: "camt", sgst: "samt", cess: "csamt" };
    for (const k of keys) if (o[m[k]] !== undefined) v[`${pre}_${k}`] = num(o[m[k]]);
  };
  const s = j.sup_details || {};
  set("31a", s.osup_det, ["taxable", "igst", "cgst", "sgst", "cess"]);
  set("31b", s.osup_zero, ["taxable", "igst", "cess"]);
  set("31c", s.osup_nil_exmp, ["taxable"]);
  set("31d", s.isup_rev, ["taxable", "igst", "cgst", "sgst", "cess"]);
  set("31e", s.osup_nongst, ["taxable"]);
  set("311i", j.eco_dtls?.eco_sup, ["taxable", "igst", "cgst", "sgst", "cess"]);
  set("311ii", j.eco_dtls?.eco_reg_sup, ["taxable"]);
  const avl: Record<string, string> = { IMPG: "4a1", IMPS: "4a2", ISRC: "4a3", ISD: "4a4", OTH: "4a5" };
  for (const r of j.itc_elg?.itc_avl || []) if (avl[r.ty]) set(avl[r.ty], r, r.ty === "IMPG" || r.ty === "IMPS" ? ["igst", "cess"] : ["igst", "cgst", "sgst", "cess"]);
  for (const r of j.itc_elg?.itc_rev || []) set(r.ty === "RUL" ? "4b1" : "4b2", r, ["igst", "cgst", "sgst", "cess"]);
  (j.itc_elg?.itc_inelg || []).forEach((r: J, i: number) => set(i === 0 ? "4d1" : "4d2", r, ["igst", "cgst", "sgst", "cess"]));
  if ((j.itc_elg?.itc_inelg || []).length) warnings.push("Table 4D read by position (first row -> 4D(1), second -> 4D(2)); check against the filed 3B.");
  const tp = j.tx_pmt;
  if (tp) {
    const cash = (tp.pdcash || [])[0] || {}, itc = tp.pditc || {};
    const pay = (tp.tx_py || []).reduce((a: Record<string, number>, r: J) => { for (const [h, k] of [["igst", "pigst"], ["cgst", "pcgst"], ["sgst", "psgst"], ["cess", "pcess"]]) a[k] = (a[k] || 0) + num(r[h]?.tx); return a; }, {});
    for (const k of ["pigst", "pcgst", "psgst", "pcess"]) if (pay[k] !== undefined) v[`${k}_payable`] = pay[k];
    Object.assign(v, {
      pigst_itc_igst: num(itc.i_pdi), pigst_itc_cgst: num(itc.i_pdc), pigst_itc_sgst: num(itc.i_pds), pigst_cash: num(cash.ipd),
      pcgst_itc_igst: num(itc.c_pdi), pcgst_itc_cgst: num(itc.c_pdc), pcgst_cash: num(cash.cpd),
      psgst_itc_igst: num(itc.s_pdi), psgst_itc_sgst: num(itc.s_pds), psgst_cash: num(cash.spd),
      pcess_itc_cess: num(itc.cs_pdcs), pcess_cash: num(cash.cspd),
      oth_interest: num(cash.i_intrpd) + num(cash.c_intrpd) + num(cash.s_intrpd) + num(cash.cs_intrpd),
      oth_latefee: num(cash.c_lfeepd) + num(cash.s_lfeepd),
    });
  } else warnings.push("No payment block (tx_pmt) in this JSON - enter Table 6.1 payment and the filing date in the 3B grid.");
  if (!month) warnings.push("Return period not found in the JSON.");
  return { month, vals: v, warnings };
}

// ------------------------------------------------------------------ 2B matching
const normInv = (s: string) => String(s || "").toUpperCase().replace(/[\s/\-_.\\]/g, "").replace(/^0+/, "");
export interface MatchResult { matched: number; booksOnly: ItcRow[]; twoBOnly: TwoBInvoice[]; valueDiff: { row: ItcRow; inv: TwoBInvoice; diff: number }[] }
export function match2B(books: ItcRow[], twoB: TwoBInvoice[], tol = 1): MatchResult {
  const pool = new Map<string, TwoBInvoice[]>();
  for (const i of twoB) { const k = i.gstin.toUpperCase() + "|" + normInv(i.inv_no); if (!pool.has(k)) pool.set(k, []); pool.get(k)!.push(i); }
  const used = new Set<TwoBInvoice>();
  const res: MatchResult = { matched: 0, booksOnly: [], twoBOnly: [], valueDiff: [] };
  for (const r of books) {
    if (r.nature !== "DOM" || !r.gstin) continue;
    const tax = (x: { igst?: number; cgst?: number; sgst?: number }) => num(x.igst) + num(x.cgst) + num(x.sgst);
    let hit = (pool.get(r.gstin.toUpperCase() + "|" + normInv(r.inv_no || "")) || []).find((i) => !used.has(i));
    if (!hit) hit = twoB.find((i) => !used.has(i) && i.gstin.toUpperCase() === r.gstin!.toUpperCase() && Math.abs(i.taxable - num(r.taxable)) <= tol);
    if (!hit) { r.in_2b = "N"; res.booksOnly.push(r); continue; }
    used.add(hit); r.in_2b = "Y"; res.matched++;
    const d = tax(r) - tax(hit);
    if (Math.abs(d) > tol) res.valueDiff.push({ row: r, inv: hit, diff: d });
  }
  res.twoBOnly = twoB.filter((i) => !used.has(i) && !i.rcm && i.section.toUpperCase().startsWith("B2B"));
  return res;
}
