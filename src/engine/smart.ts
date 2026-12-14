// Smart import: drop PDFs, Excel, JSON, CSV or a ZIP of them; each file is identified,
// read, previewed and then applied to the return. PDF text extraction is injected
// (pdf.js in the browser, legacy pdf.js in tests).
import { unzipSync } from "fflate";
import { ClientData, MONTHS, Month, SalesRow } from "./types";
import { parse2B, parseGstr1Json, parseGstr3bJson, periodOf, readTables, Table, TwoBInvoice } from "./importers";
import { readTemplate } from "./template";
import { parseGstr1Pdf, parseGstr3bPdf, parseGstr9Pdf, PLine } from "./pdfparse";
import { colLet, readXlsx, Sheet } from "./xlsx";
import { parseRegister, REG_LABEL, RegType } from "./registers";

export type Kind = "gstr1" | "gstr3b" | "gstr2b" | "gstr7" | "gstr9" | "gstr8a" | "template" | "register" | "unsupported";
export const KIND_LABEL: Record<Kind, string> = { gstr1: "GSTR-1", gstr3b: "GSTR-3B", gstr2b: "GSTR-2B", gstr7: "GSTR-7 (TDS)", gstr9: "GSTR-9 (portal)", gstr8a: "GSTR-9 Table 8A", template: "Recon template", register: "Sales / purchase register", unsupported: "Not recognised" };
export interface Detected {
  id: number; file: string; kind: Kind; format: string; regType?: RegType; reparse?: (t: RegType) => Detected;
  fy?: string; months: Month[]; summary: string; warnings: string[]; include: boolean;
  apply?: (d: ClientData) => string; // returns a log line
}
type PdfReader = (bytes: Uint8Array) => Promise<PLine[]>;
let seq = 0;
const inr = (v: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(v));
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const fyOk = (fy: string | undefined, target: string) => !fy || fy === target;

/** Expand ZIPs (nested folders, nested ZIPs one level), skip system files. */
export function expand(name: string, bytes: Uint8Array, depth = 0): { name: string; bytes: Uint8Array }[] {
  if (!(isZip(bytes) && /\.zip$/i.test(name)) || depth > 1) return [{ name, bytes }];
  const files = unzipSync(bytes, { filter: (f) => !f.name.endsWith("/") && !/(^|\/)(__MACOSX|\.)/.test(f.name) });
  return Object.entries(files).flatMap(([n, b]) => expand(n.split("/").pop() || n, b, depth + 1).map((x) => ({ name: `${name} › ${n}`, bytes: x.bytes })));
}

export async function detectAll(files: { name: string; bytes: Uint8Array }[], fy: string, pdf: PdfReader): Promise<Detected[]> {
  const out: Detected[] = [];
  for (const f of files) for (const e of expand(f.name, f.bytes)) {
    if (e.name.includes(" › ") && /\.(txt|html?|md|ini|log)$/i.test(e.name)) continue; // read-me files inside ZIPs
    try { out.push(...(await detect(e.name, e.bytes, fy, pdf))); }
    catch (x) { out.push({ id: ++seq, file: e.name, kind: "unsupported", format: "?", months: [], summary: "Could not be read", warnings: [(x as Error).message], include: false }); }
  }
  // the same return imported twice (e.g. PDF and JSON of one month): keep the first, untick the rest
  const seen = new Set<string>();
  for (const d of out) {
    if (!["gstr1", "gstr3b"].includes(d.kind) || d.months.length !== 1) continue;
    const k = d.kind + d.months[0];
    if (seen.has(k) && d.include) { d.include = false; d.warnings.push(`Another file for ${KIND_LABEL[d.kind]} ${d.months[0]} is already in this batch - unticked.`); }
    seen.add(k);
  }
  return out;
}

async function detect(name: string, bytes: Uint8Array, fy: string, pdf: PdfReader): Promise<Detected[]> {
  const shown = name;
  const base = { id: ++seq, file: shown, include: true, warnings: [] as string[] };
  if (isPdf(bytes)) {
    const lines = await pdf(bytes);
    const head = lines.slice(0, 15).map((l) => l.text).join(" ");
    if (/GSTR-3B/i.test(head)) {
      const r = parseGstr3bPdf(lines);
      return [three(base, name, "PDF", r.fy, r.month, r.vals, r.warnings, fy)];
    }
    if (/Form GSTR-9\b/i.test(head) && !/GSTR-9C/i.test(head)) {
      const r = parseGstr9Pdf(lines);
      const d: Detected = { ...base, kind: "gstr9", format: r.draft ? "PDF (system drafted)" : "PDF (filed)", fy: r.fy, months: [], warnings: r.warnings,
        summary: `${Object.keys(r.rows).length} table rows + Table 9 · 4B taxable ${inr(r.rows["4B"]?.taxable || 0)} · 6A ITC ${inr(["cgst", "sgst", "igst", "cess"].reduce((a, h) => a + ((r.rows["6A"] as Record<string, number> | undefined)?.[h] || 0), 0))} · Table 9 payable ${inr(Object.values(r.t9).slice(0, 4).reduce((a, x) => a + x.payable, 0))}`,
        apply: (dd) => { dd._portal9 = { kind: r.draft ? "system drafted" : "filed", fy: r.fy, rows: r.rows, t9: r.t9 }; return `${name}: portal GSTR-9 (${r.draft ? "system drafted" : "filed"}) loaded for comparison`; } };
      return [fyGuard(d, fy)];
    }
    if (/FORM GSTR-1\b/i.test(head) || /Details of outward supplies/i.test(head)) {
      const r = parseGstr1Pdf(lines);
      return [one(base, "PDF", r.fy, r.month, r.rows, [], r.warnings, fy)];
    }
    const what = /GSTR-?(\d+[A-Z]?)/i.exec(head)?.[0] || "this PDF";
    return [{ ...base, kind: "unsupported", format: "PDF", months: [], include: false, summary: `${what} - not an input for the recon`, warnings: ["Supported PDFs: GSTR-1 summary and GSTR-3B as downloaded from the portal."] }];
  }
  if (/\.json$/i.test(name)) {
    const j = JSON.parse(new TextDecoder().decode(bytes));
    if (j.sup_details || j.itc_elg) { const r = parseGstr3bJson(j); return [three(base, name, "JSON", fyFromPeriod(j.ret_period), r.month, r.vals, r.warnings, fy)]; }
    if (j.b2b || j.b2cs || j.hsn || j.fp) { const r = parseGstr1Json(j); return [one(base, "JSON", fyFromPeriod(j.fp), r.month, r.rows, r.hsn, r.warnings, fy)]; }
    return [{ ...base, kind: "unsupported", format: "JSON", months: [], include: false, summary: "JSON not recognised (expected portal GSTR-1 or GSTR-3B JSON)", warnings: [] }];
  }
  if (/\.xls$/i.test(name)) {
    if (!isZip(bytes)) return [{ ...base, kind: "unsupported", format: "Excel 97-2003", months: [], include: false, summary: "Old binary .xls - open it in Excel and Save As .xlsx (in Tally, export as Excel 2007+), then upload again", warnings: [] }];
    name = name.replace(/\.xls$/i, ".xlsx"); // modern workbook saved with an .xls name (common for Tally exports)
  }
  if (/\.(xlsx|xlsm|csv)$/i.test(name)) {
    if (/\.xlsx$/i.test(name)) {
      const book = readXlsx(bytes, ["Cover"]);
      if (book.byName.Cover && [...book.byName.Cover.cells.values()].some((v) => typeof v === "string" && /GST Year-End Reconciliation/.test(v))) {
        return [{ ...base, kind: "template", format: "Excel", months: [], summary: "Filled recon template - replaces ALL data of this return", warnings: [], include: true,
          apply: (d) => { const { data } = readTemplate(bytes); data.cover.fy = d.cover.fy; Object.assign(d, data, { _twoB: d._twoB, _notes: d._notes }); return `${name}: template loaded`; } }];
      }
    }
    if (/\.xlsx$/i.test(name)) {
      const bk = readXlsx(bytes, ["Notes", "Read me", "B2B"]);
      const notes = [...(bk.byName.Notes?.cells.values() || [])].join(" ");
      if (/table 8A of GSTR-9/i.test(notes) || /R9_8A/i.test(name)) return [table8A(base, name, bytes, fy)];
    }
    if (/\.xlsm$/i.test(name) && /GSTR[-_ ]?9C?.*(Offline|Utility|Tool)/i.test(name)) return [{ ...base, kind: "unsupported", format: "GSTN tool", months: [], include: false, summary: "GSTN offline tool - an admin uploads this under Settings (ZIP or .xlsm)", warnings: [] }];
    if (/\.xlsx$/i.test(name)) { const reg = registerDetected(base, name, bytes, fy); if (reg) return [reg]; }
    const tables = readTables(bytes, name);
    const names = tables.map((t) => t.sheet.toUpperCase().replace(/\s/g, ""));
    if (names.includes("B2B") && (names.some((n) => /READ ?ME/.test(n)) || names.includes("B2B-CDNR"))) return [portal2B(base, name, bytes, fy)];
    const all = tables.map((t) => t.headers.join(" | ").toLowerCase()).join(" || ");
    if (/deduct|tds/.test(all) || /gstr[\s_-]?7/i.test(name)) return [gstr7(base, name, tables, fy)];
    if (/gstin of supplier|supplier gstin/.test(all) || /2b|gstr[\s_-]?2/i.test(name)) { const r = consolidated2B(base, name, tables, fy); if (r) return [r]; }
    return [{ ...base, kind: "register", format: /\.csv$/i.test(name) ? "CSV" : "Excel", months: [], include: false, summary: "Looks like a register - use the Sales / Purchase register cards below to map its columns", warnings: [] }];
  }
  return [{ ...base, kind: "unsupported", format: name.split(".").pop() || "?", months: [], include: false, summary: "File type not supported", warnings: ["Supported: PDF, JSON, XLSX, CSV and ZIP files of these."] }];
}
const fyFromPeriod = (p: unknown) => periodOf(String(p || ""))?.fy;
const fyGuard = (d: Detected, target: string) => { if (!fyOk(d.fy, target)) { d.include = false; d.warnings.unshift(`This file is for FY ${d.fy}, not ${target} - unticked.`); } return d; };

function three(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, format: string, fy: string | undefined, month: Month | null, vals: Record<string, number | string>, warnings: string[], target: string): Detected {
  const n = (k: string) => Number(vals[k]) || 0;
  const d: Detected = {
    ...base, kind: "gstr3b", format, fy, months: month ? [month] : [], warnings,
    summary: month ? `Taxable ${inr(n("31a_taxable") + n("31b_taxable"))} · output tax ${inr(n("31a_igst") + n("31a_cgst") + n("31a_sgst") + n("31a_cess") + n("31b_igst"))} · ITC 4A(5) ${inr(n("4a5_igst") + n("4a5_cgst") + n("4a5_sgst") + n("4a5_cess"))}${vals.oth_filed_on ? ` · filed ${vals.oth_filed_on}` : ""}` : "Month not found",
    apply: month ? (dd) => { const keep = dd.IN_GSTR3B[month]?.oth_filed_on; dd.IN_GSTR3B[month] = { ...vals }; if (!vals.oth_filed_on && keep) dd.IN_GSTR3B[month]!.oth_filed_on = keep; return `${name}: GSTR-3B ${month} loaded (${format})`; } : undefined,
  };
  if (!month) d.include = false;
  return fyGuard(d, target);
}
function one(base: Omit<Detected, "kind" | "format" | "months" | "summary">, format: string, fy: string | undefined, month: Month | null, rows: SalesRow[], hsn: ClientData["IN_HSN_Out"], warnings: string[], target: string): Detected {
  const taxable = rows.reduce((a, r) => a + (["CN_TAX", "CN_NT", "AMD_TAX_DN", "AMD_NT_DN"].includes(r.code) ? -1 : 1) * (r.taxable || 0), 0);
  const d: Detected = {
    ...base, kind: "gstr1", format, fy, months: month ? [month] : [], warnings,
    summary: month ? `${rows.length} summary rows (${[...new Set(rows.map((r) => r.code))].join(", ") || "nil return"}) · value ${inr(taxable)}${hsn.length ? ` · ${hsn.length} HSN rows` : ""}` : "Month not found",
    apply: month ? (dd) => {
      dd.IN_GSTR1 = dd.IN_GSTR1.filter((r) => !(r.month === month && /^GSTR-1 (PDF|JSON)/.test(r.ref || ""))).concat(rows.map((r) => ({ ...r, month })));
      if (hsn.length) { const m = new Map(dd.IN_HSN_Out.map((r) => [`${r.hsn}|${r.uqc}|${r.rate}`, { ...r }])); for (const r of hsn) { const k = `${r.hsn}|${r.uqc}|${r.rate}`; const c = m.get(k); if (!c) m.set(k, { ...r }); else for (const f of ["qty", "taxable", "igst", "cgst", "sgst", "cess"] as const) c[f] = (Number(c[f]) || 0) + (Number(r[f]) || 0); } dd.IN_HSN_Out = [...m.values()]; }
      return `GSTR-1 ${month} loaded (${format}, ${rows.length} rows)`;
    } : undefined,
  };
  if (!month) d.include = false;
  return fyGuard(d, target);
}

function portal2B(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, bytes: Uint8Array, target: string): Detected {
  const r = parse2B(bytes);
  const fy = r.invoices.length ? undefined : undefined;
  const d: Detected = { ...base, kind: "gstr2b", format: "Portal Excel", fy, months: r.month ? [r.month] : [], warnings: r.warnings,
    summary: `${r.invoices.length} documents · ITC available ${inr((r.grid.b2b_igst || 0) + (r.grid.b2b_cgst || 0) + (r.grid.b2b_sgst || 0) + (r.grid.cdnr_igst || 0) + (r.grid.cdnr_cgst || 0) + (r.grid.cdnr_sgst || 0))}`,
    apply: r.month ? (dd) => { dd.IN_GSTR2B[r.month!] = r.grid; (dd._twoB ||= {})[r.month!] = r.invoices; return `${name}: GSTR-2B ${r.month} loaded`; } : undefined };
  if (!r.month) d.include = false;
  return fyGuard(d, target);
}

// --------------------------------------------------- consolidated / summary GSTR-2B workbooks
const col = (t: Table, ...res: RegExp[]) => { for (const re of res) { const j = t.headers.findIndex((h) => re.test(h)); if (j >= 0) return j; } return -1; };
const numv = (x: unknown) => (typeof x === "number" ? x : Number(String(x ?? "").replace(/[₹,\s]/g, "")) || 0);
function consolidated2B(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, tables: Table[], target: string): Detected | null {
  const warnings: string[] = [];
  const grid: Partial<Record<Month, Record<string, number>>> = {};
  const inv: Partial<Record<Month, TwoBInvoice[]>> = {};
  let summarySheet = "", detailSheets: string[] = [], other = 0;
  const add = (m: Month, k: string, v: number) => { const g = (grid[m] ||= {}); g[k] = (g[k] || 0) + v; };
  // 1) month-wise summary sheet (no supplier GSTIN column)
  for (const t of tables) {
    const cM = col(t, /^months?\b|^period|^tax period|^return period/i), cT = col(t, /taxable/i), cI = col(t, /^igst|integrated/i), cC = col(t, /^cgst|central/i), cS = col(t, /^s\/?ut ?gst|^sgst|state/i), cX = col(t, /cess/i);
    if (cM < 0 || cI < 0 || col(t, /gstin/i) >= 0) continue;
    let rowsUsed = 0;
    for (const r of t.rows) {
      const p = periodOf(r[cM]);
      if (!p) continue;
      if (p.fy !== target) { other++; continue; }
      rowsUsed++;
      for (const [k, c] of [["taxable", cT], ["igst", cI], ["cgst", cC], ["sgst", cS], ["cess", cX]] as const) if (c >= 0) add(p.month, `b2b_${k}`, numv(r[c]));
    }
    if (rowsUsed) { summarySheet = t.sheet; break; }
  }
  // 2) invoice / note lists
  for (const t of tables) {
    const cG = col(t, /gstin of supplier|supplier gstin|^gstin$/i), cTx = col(t, /taxable/i);
    if (cG < 0 || cTx < 0) continue;
    const cN = col(t, /trade|legal name|supplier name|^name/i), cNo = col(t, /invoice number|invoice no|note number|note no|document number|bill no/i),
      cD = col(t, /invoice date|note date|document date|^date/i), cP = col(t, /gstr-1.*period|filing period|^period|tax period/i),
      cI = col(t, /integrated tax|^igst/i), cC = col(t, /central tax|^cgst/i), cS = col(t, /state\/ut tax|state tax|^sgst/i), cX = col(t, /^cess/i),
      cR = col(t, /reverse charge/i), cA = col(t, /itc availability|eligibility/i), cNT = col(t, /note type/i);
    const isNote = cNT >= 0 || /credit|cdn|note/i.test(t.sheet);
    let n = 0;
    for (const r of t.rows) {
      const gst = String(r[cG] ?? "").trim().toUpperCase();
      if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(gst)) continue;
      const p = periodOf(cP >= 0 ? r[cP] : null) || periodOf(cD >= 0 ? r[cD] : null);
      if (!p) continue;
      const sign = isNote && !/debit/i.test(String(cNT >= 0 ? r[cNT] : "credit")) ? -1 : 1;
      const doc: TwoBInvoice = { gstin: gst, name: String(cN >= 0 ? r[cN] ?? "" : ""), inv_no: String(cNo >= 0 ? r[cNo] ?? "" : ""), date: String(cD >= 0 ? r[cD] ?? "" : ""), taxable: sign * numv(r[cTx]), igst: sign * numv(cI >= 0 ? r[cI] : 0), cgst: sign * numv(cC >= 0 ? r[cC] : 0), sgst: sign * numv(cS >= 0 ? r[cS] : 0), cess: sign * numv(cX >= 0 ? r[cX] : 0), section: isNote ? "B2B-CDNR" : "B2B", rcm: /^y/i.test(String(cR >= 0 ? r[cR] ?? "" : "")), available: !/^no/i.test(String(cA >= 0 ? r[cA] ?? "yes" : "yes")) };
      if (p.fy !== target) { other++; continue; }
      (inv[p.month] ||= []).push(doc); n++;
      if (!summarySheet) {
        const k = !doc.available ? "na" : doc.rcm ? "rcm" : isNote ? "cdnr" : "b2b";
        if (k !== "na") add(p.month, `${k}_taxable`, doc.taxable);
        for (const h of ["igst", "cgst", "sgst", "cess"] as const) add(p.month, `${k}_${h}`, doc[h]);
      }
    }
    if (n) detailSheets.push(`${t.sheet} (${n})`);
  }
  const months = MONTHS.filter((m) => grid[m] || inv[m]);
  if (!months.length) return null;
  if (other) warnings.push(`${other} rows belong to another FY and were left out.`);
  if (summarySheet && detailSheets.length) {
    const diffs: string[] = [];
    for (const m of months) {
      const det = (inv[m] || []).filter((x) => x.available && !x.rcm).reduce((a, x) => a + x.igst + x.cgst + x.sgst + x.cess, 0);
      const sum = (grid[m]?.b2b_igst || 0) + (grid[m]?.b2b_cgst || 0) + (grid[m]?.b2b_sgst || 0) + (grid[m]?.b2b_cess || 0);
      if (Math.abs(det - sum) > 100) diffs.push(`${m} ${inr(det - sum)}`);
    }
    if (diffs.length) warnings.push(`Invoice list does not add up to the summary in ${diffs.length} months (list - summary: ${diffs.join(", ")}). The summary is used for the recon; the list for invoice matching. Usually the list is grouped by supplier filing period, not 2B month.`);
  }
  const tot = months.reduce((a, m) => a + ["igst", "cgst", "sgst", "cess"].reduce((b, h) => b + (grid[m]?.[`b2b_${h}`] || 0) + (grid[m]?.[`cdnr_${h}`] || 0), 0), 0);
  return {
    ...base, kind: "gstr2b", format: summarySheet ? "Consolidated Excel (summary + list)" : "Consolidated Excel (invoice list)", fy: target, months, warnings,
    summary: `${months.length} months · ITC as per 2B ${inr(tot)}${summarySheet ? ` (from sheet "${summarySheet}")` : ""}${detailSheets.length ? ` · invoices: ${detailSheets.join(", ")}` : ""}`,
    apply: (dd) => {
      for (const m of months) {
        if (grid[m]) { const prev = dd.IN_GSTR2B[m] || {}; const keep = Object.fromEntries(Object.entries(prev).filter(([k]) => !/^(b2b|cdnr)_/.test(k) && (summarySheet || !/^(rcm|na)_/.test(k)))); dd.IN_GSTR2B[m] = { ...keep, ...grid[m] }; }
        if (inv[m]) (dd._twoB ||= {})[m] = inv[m];
      }
      return `${name}: GSTR-2B for ${months.length} months loaded`;
    },
  };
}

// --------------------------------------------------- GSTR-7 (TDS deducted by government deductors)
function gstr7(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, tables: Table[], target: string): Detected {
  const warnings: string[] = [];
  const agg: Partial<Record<Month, { value: number; igst: number; cgst: number; sgst: number; n: number }>> = {};
  let other = 0, pending = 0;
  for (const t of tables) {
    const cM = col(t, /^month|period|tax period/i), cV = col(t, /taxable|amount paid|value/i), cI = col(t, /igst|integrated/i), cC = col(t, /cgst|central/i), cS = col(t, /sgst|state/i), cSt = col(t, /status|action/i), cG = col(t, /gstin/i);
    if (cM < 0 || cV < 0) continue;
    for (const r of t.rows) {
      const p = periodOf(r[cM]);
      if (!p || (cG >= 0 && !r[cG])) continue;
      if (p.fy !== target) { other++; continue; }
      const a = (agg[p.month] ||= { value: 0, igst: 0, cgst: 0, sgst: 0, n: 0 });
      a.value += numv(r[cV]); a.igst += numv(cI >= 0 ? r[cI] : 0); a.cgst += numv(cC >= 0 ? r[cC] : 0); a.sgst += numv(cS >= 0 ? r[cS] : 0); a.n++;
      if (cSt >= 0 && !/accept/i.test(String(r[cSt] ?? ""))) pending++;
    }
  }
  const months = MONTHS.filter((m) => agg[m]);
  if (other) warnings.push(`${other} rows belong to another FY and were left out.`);
  if (pending) warnings.push(`${pending} deductions are not yet accepted on the portal (status other than ACCEPTED) - TDS credit for them is not in the cash ledger.`);
  const tot = months.reduce((a, m) => a + agg[m]!.igst + agg[m]!.cgst + agg[m]!.sgst, 0);
  const d: Detected = {
    ...base, kind: "gstr7", format: "Excel", fy: target, months, warnings,
    summary: `${months.reduce((a, m) => a + agg[m]!.n, 0)} deductions in ${months.length} months · value ${inr(months.reduce((a, m) => a + agg[m]!.value, 0))} · TDS ${inr(tot)}`,
    apply: (dd) => { for (const m of months) { const a = agg[m]!; dd.IN_EInv_EWB[m] = { ...(dd.IN_EInv_EWB[m] || {}), tds_value: a.value, tds_igst: a.igst, tds_cgst: a.cgst, tds_sgst: a.sgst }; } return `${name}: GSTR-7 TDS for ${months.length} months loaded`; },
  };
  if (!months.length) { d.include = false; d.summary = "No deduction rows found"; }
  return d;
}

// --------------------------------------------------- portal GSTR-9 Table 8A file (R9_8A_<GSTIN>.xlsx)
function headerMap(sh: Sheet, r1: number) {
  const h: string[] = [];
  let carry = "";
  for (let c = 1; c <= 40; c++) {
    const a = sh.cells.get(colLet(c) + r1), b = sh.cells.get(colLet(c) + (r1 + 1));
    if (typeof a === "string" && a.trim()) carry = a.trim();
    else if (!b) carry = "";
    h.push(`${carry}${typeof b === "string" && b.trim() ? " | " + b.trim() : ""}`.toLowerCase());
  }
  return h;
}
function table8A(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, bytes: Uint8Array, target: string): Detected {
  const bk = readXlsx(bytes);
  const warnings: string[] = [];
  let fy = target, generated = "";
  const rm = bk.byName["Read me"];
  if (rm) for (const [ref, v] of rm.cells) {
    if (v === "Financial Year") fy = String(rm.cells.get("D" + ref.replace(/\D/g, "")) || fy);
    if (v === "Date of generation") generated = String(rm.cells.get("D" + ref.replace(/\D/g, "")) || "");
  }
  const tot = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  const parts: Record<string, number> = {};
  const excluded = new Map<string, { count: number; tax: number }>();
  const inv: Partial<Record<Month, TwoBInvoice[]>> = {};
  let docs = 0, nextFy = 0, nextFyDocs = 0;
  for (const sheet of ["B2B", "B2BA", "B2B-CDNR", "B2B-CDNRA", "ECO", "ECOA"]) {
    const sh = bk.byName[sheet];
    if (!sh) continue;
    let hr = 0;
    for (let r = 1; r <= 10 && !hr; r++) for (let c = 1; c <= 8; c++) { const v = sh.cells.get(colLet(c) + r); if (typeof v === "string" && /^gstin of (supplier|eco)/i.test(v.trim())) { hr = r; break; } }
    if (!hr) continue;
    const h = headerMap(sh, hr);
    const idx = (re: RegExp) => h.findIndex((x) => re.test(x)) + 1;
    const actual = ["integrated", "central", "state", "cess"].map((t) => h.findIndex((x) => x.startsWith("actual itc") && x.includes(t)) + 1);
    const taxc = ["integrated", "central", "state", "cess"].map((t) => h.findIndex((x) => /^tax amount/.test(x) && x.includes(t)) + 1);
    const cG = idx(/gstin of (supplier|eco)/), cN = idx(/trade\/legal/), cNo = h.findIndex((x) => /(invoice|note|document) (details|number)/.test(x) && /number/.test(x)) + 1, cD = h.findIndex((x) => /(invoice|note|document) (details|date)/.test(x) && /date/.test(x)) + 1,
      cT = idx(/^taxable value/), cA = idx(/^itc avail/), cR = idx(/^reason/), cP = idx(/^gstr-2b period/), cRC = idx(/reverse charge/), cNT = h.findIndex((x) => /note type/.test(x) && x.includes("|")) + 1 || idx(/^note type/);
    const isNote = /CDNR/.test(sheet);
    for (let r = hr + 2; r <= sh.maxRow; r++) {
      const g = (c: number) => (c > 0 ? sh.cells.get(colLet(c) + r) ?? null : null);
      const gst = String(g(cG) ?? "").trim();
      if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(gst)) continue;
      docs++;
      const nt = String(g(cNT) ?? "");
      const sign = isNote && /^C/i.test(nt) ? -1 : 1;
      const a = actual.map((c) => Number(g(c)) || 0);
      // credit notes are shown positive in 8A; amendments carry their own sign
      const signed = a.map((v) => (sheet === "B2B-CDNR" ? sign * v : v));
      (["igst", "cgst", "sgst", "cess"] as const).forEach((k, i) => (tot[k] += signed[i]));
      parts[sheet] = (parts[sheet] || 0) + signed.reduce((x, y) => x + y, 0);
      const full = taxc.map((c) => Number(g(c)) || 0);
      if (/^no/i.test(String(g(cA) ?? ""))) { const rs = String(g(cR) || "Not available").trim(); const e = excluded.get(rs) || { count: 0, tax: 0 }; e.count++; e.tax += full.reduce((x, y) => x + y, 0); excluded.set(rs, e); }
      const p = periodOf(g(cP));
      if (!p) continue;
      if (p.fy !== fy) { nextFy += signed.reduce((x, y) => x + y, 0); nextFyDocs++; continue; }
      (inv[p.month] ||= []).push({ gstin: gst, name: String(g(cN) ?? ""), inv_no: String(g(cNo) ?? ""), date: String(g(cD) ?? ""), taxable: (isNote ? sign : 1) * (Number(g(cT)) || 0), igst: (isNote ? sign : 1) * full[0], cgst: (isNote ? sign : 1) * full[1], sgst: (isNote ? sign : 1) * full[2], cess: (isNote ? sign : 1) * full[3], section: sheet, rcm: /^y/i.test(String(g(cRC) ?? "")), available: !/^no/i.test(String(g(cA) ?? "yes")) });
    }
  }
  const total = tot.igst + tot.cgst + tot.sgst + tot.cess;
  const exList = [...excluded.entries()].map(([reason, v]) => ({ reason, ...v }));
  if (exList.length) warnings.push(`Not counted in 8A: ${exList.map((e) => `${e.reason} ${e.count} docs (tax ${inr(e.tax)})`).join("; ")}.`);
  if (nextFyDocs) warnings.push(`${nextFyDocs} documents of FY ${fy} reached GSTR-2B only in the next FY (Apr-Oct), ITC ${inr(nextFy)}: they are in 8A; if availed in next year's 3B show them in 8C and Table 13.`);
  warnings.push(`Compare the total with the 8A figure on the portal's GSTR-9 screen before relying on it. Credit notes are deducted; amendments taken at their differential value.`);
  const d: Detected = { ...base, kind: "gstr8a", format: "Portal Excel", fy, months: MONTHS.filter((m) => inv[m]), warnings,
    summary: `8A ITC ${inr(total)} (IGST ${inr(tot.igst)}, CGST ${inr(tot.cgst)}, SGST ${inr(tot.sgst)}, Cess ${inr(tot.cess)}) from ${docs} documents · ${Object.entries(parts).map(([k, v]) => `${k} ${inr(v)}`).join(", ")}${generated ? ` · generated ${generated}` : ""}`,
    apply: (dd) => {
      dd._8a = { ...tot, docs, excluded: exList, nextFyPeriods: nextFy, generated };
      for (const m of MONTHS) if (inv[m]) (dd._twoB ||= {})[m] = inv[m];
      return `${name}: Table 8A loaded - 8A now uses the portal figure; invoices kept for matching`;
    } };
  return fyGuard(d, target);
}

// --------------------------------------------------- accounting registers (Tally / ERP columnar)
function registerDetected(base: Omit<Detected, "kind" | "format" | "months" | "summary">, name: string, bytes: Uint8Array, fy: string, type?: RegType): Detected | null {
  const r = parseRegister(bytes, name, fy, { type });
  if (!r || (!r.sales.length && !r.itc.length)) return null;
  const sum = (rows: { taxable?: number; igst?: number; cgst?: number; sgst?: number; cess?: number }[], f: "taxable" | "tax") => rows.reduce((a, x) => a + (f === "taxable" ? x.taxable || 0 : (x.igst || 0) + (x.cgst || 0) + (x.sgst || 0) + (x.cess || 0)), 0);
  const signed = r.sales.reduce((a, x) => a + (/^(CN_|AMD_.*_DN)/.test(x.code) ? -1 : 1) * (x.taxable || 0), 0);
  const parts: string[] = [];
  if (r.sales.length) parts.push(`turnover side ${r.sales.length} rows, value ${inr(signed)}, tax ${inr(sum(r.sales, "tax"))} (${[...new Set(r.sales.map((x) => x.code))].join(", ")})`);
  if (r.itc.length) parts.push(`ITC side ${r.itc.length} rows, value ${inr(sum(r.itc, "taxable"))}, ITC ${inr(sum(r.itc, "tax"))}`);
  const tie = r.grand ? (Math.abs(r.grand.expected - r.grand.read) <= 1 ? " · ties to Grand Total" : ` · Grand Total ${inr(r.grand.expected)} vs read ${inr(r.grand.read)} (difference = round-off / TDS / ignored columns)`) : "";
  const fileType = (/debit ?note/i.test(name) && "debit_note") || (/credit ?note/i.test(name) && "credit_note") || (/purchase/i.test(name) && "purchase") || (/sales?/i.test(name) && "sales") || "";
  const warnings = [...r.warnings];
  if (fileType && fileType !== r.type && !type) warnings.unshift(`The file name says "${fileType.replace("_", " ")}" but the register inside is "${REG_LABEL[r.type]}" (title: ${r.title.slice(-60)}). The content is used - change "Read as" if that is wrong.`);
  const tag = REG_LABEL[r.type] + " |";
  const d: Detected = {
    ...base, kind: "register", format: `${REG_LABEL[r.type]} (${r.vouchers} vouchers)`, regType: r.type, fy, months: MONTHS.filter((m) => r.sales.some((x) => x.month === m) || r.itc.some((x) => x.month === m)), warnings,
    summary: parts.join(" · ") + tie,
    apply: (dd) => {
      dd.IN_Books_Sales = dd.IN_Books_Sales.filter((x) => !(x.remarks || "").startsWith(tag)).concat(r.sales);
      dd.IN_Books_ITC = dd.IN_Books_ITC.filter((x) => !(x.remarks || "").startsWith(tag)).concat(r.itc);
      return `${name}: ${REG_LABEL[r.type]} loaded - ${r.sales.length} turnover rows, ${r.itc.length} ITC rows (earlier rows from this register type replaced)`;
    },
    reparse: (t: RegType) => registerDetected({ ...base, id: base.id }, name, bytes, fy, t) || { ...d, warnings: [`Nothing read as ${REG_LABEL[t]}`], include: false },
  };
  return d;
}
