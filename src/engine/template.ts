// Recon template <-> ClientData, driven by map.json (written by build_template.py).
import mapJson from "./map.json";
import { Book, CellVal, excelDate, readXlsx, toSerial, writeCells } from "./xlsx";
import { ClientData, emptyData, MONTHS } from "./types";

type LongMap = { first_row: number; last_row: number; columns: Record<string, string> };
type GridMap = { month_rows: Record<string, number>; columns: Record<string, string> };
const MAP = mapJson as unknown as { sheets: Record<string, unknown> };
const S = MAP.sheets as {
  Cover: Record<string, string>;
  IN_Books_Sales: LongMap; IN_GSTR1: LongMap; IN_Books_ITC: LongMap; IN_HSN_Out: LongMap; IN_HSN_In: LongMap;
  IN_GSTR3B: GridMap; IN_GSTR2B: GridMap; IN_EInv_EWB: GridMap;
  IN_Adjustments: Record<string, Record<string, string>>; IN_Financials: Record<string, Record<string, string>>;
  R3_TaxPaid: { due_override: Record<string, string> };
  IN_Portal_GSTR9?: { kind: string; rows: Record<string, Record<string, string>>; t9: Record<string, { payable: string }> };
  Review_DRC03: { payment_date: string; include: Record<string, string>; rcm_excess: Record<string, string> };
};
const LONG = ["IN_Books_Sales", "IN_GSTR1", "IN_Books_ITC", "IN_HSN_Out", "IN_HSN_In"] as const;
const GRID = ["IN_GSTR3B", "IN_GSTR2B", "IN_EInv_EWB"] as const;
const TEXT = new Set(["month", "code", "hsn", "ref", "remarks", "nature", "type", "elig", "claim", "gstin", "name", "inv_no", "in_2b", "desc", "uqc", "conc", "text"]);
const DATEF = new Set(["inv_date", "prep_date"]);

export function readTemplate(bytes: Uint8Array): { data: ClientData; warnings: string[] } {
  const book: Book = readXlsx(bytes);
  const d = emptyData();
  const warnings: string[] = [];
  const need = ["Cover", ...LONG, ...GRID, "IN_Adjustments", "IN_Financials"];
  for (const n of need) if (!book.byName[n]) throw new Error(`This is not the GST recon template: sheet "${n}" is missing.`);
  const get = (sheet: string, ref: string) => book.byName[sheet]?.cells.get(ref) ?? null;
  for (const [k, ref] of Object.entries(S.Cover)) {
    const v = get("Cover", ref);
    if (v === null) continue;
    (d.cover as Record<string, unknown>)[k] = k === "prep_date" && typeof v === "number" ? excelDate(v) : k === "aato" || k === "tol" ? Number(v) : String(v);
  }
  for (const sh of LONG) {
    const m = S[sh];
    const rows: Record<string, unknown>[] = [];
    for (let r = m.first_row; r <= m.last_row; r++) {
      const row: Record<string, unknown> = {};
      let any = false;
      for (const [f, col] of Object.entries(m.columns)) {
        const v = get(sh, col + r);
        if (v === null) continue;
        any = true;
        row[f] = TEXT.has(f) ? String(v).trim() : DATEF.has(f) ? (typeof v === "number" ? excelDate(v) : String(v)) : typeof v === "number" ? v : Number(String(v).replace(/,/g, "")) || 0;
      }
      if (any) rows.push(row);
    }
    (d as unknown as Record<string, unknown>)[sh] = rows;
  }
  for (const sh of GRID) {
    const m = S[sh];
    const g: Record<string, Record<string, number | string>> = {};
    for (const mon of MONTHS) {
      const r = m.month_rows[mon];
      for (const [f, col] of Object.entries(m.columns)) {
        const v = get(sh, col + r);
        if (v === null) continue;
        (g[mon] ||= {})[f] = f.endsWith("filed_on") ? (typeof v === "number" ? excelDate(v) : String(v)) : Number(v);
      }
    }
    (d as unknown as Record<string, unknown>)[sh] = g;
  }
  for (const sh of ["IN_Adjustments", "IN_Financials"] as const) {
    const out: Record<string, Record<string, number | string>> = {};
    for (const [key, fields] of Object.entries(S[sh])) for (const [f, ref] of Object.entries(fields)) {
      const v = get(sh, ref);
      if (v === null) continue;
      (out[key] ||= {})[f] = f === "text" ? String(v) : Number(v);
    }
    d[sh] = out;
  }
  for (const [mon, ref] of Object.entries(S.R3_TaxPaid.due_override)) {
    const v = get("R3_TaxPaid", ref);
    if (v !== null) (d.R3_TaxPaid!.due_override as Record<string, string>)[mon] = typeof v === "number" ? excelDate(v) : String(v);
  }
  const pm = S.IN_Portal_GSTR9;
  if (pm && book.byName.IN_Portal_GSTR9) {
    const rows: Record<string, Record<string, number>> = {}, t9: Record<string, { payable: number; cash: number; c: number; s: number; i: number; x: number }> = {};
    for (const [k, cells] of Object.entries(pm.rows)) for (const [f, ref] of Object.entries(cells)) { const v = get("IN_Portal_GSTR9", ref); if (typeof v === "number") (rows[k] ||= {})[f] = v; }
    for (const [k, c] of Object.entries(pm.t9)) { const v = get("IN_Portal_GSTR9", c.payable); if (typeof v === "number") t9[k] = { payable: v, cash: 0, c: 0, s: 0, i: 0, x: 0 }; }
    if (Object.keys(rows).length || Object.keys(t9).length) d._portal9 = { kind: String(get("IN_Portal_GSTR9", pm.kind) || "filed") === "system drafted" ? "system drafted" : "filed", fy: d.cover.fy || "", rows, t9 };
  }
  const pd = get("Review_DRC03", S.Review_DRC03.payment_date);
  if (pd !== null) d.Review_DRC03!.payment_date = typeof pd === "number" ? excelDate(pd) : String(pd);
  for (const [k, ref] of Object.entries(S.Review_DRC03.include)) { const v = get("Review_DRC03", ref); if (v) d.Review_DRC03!.include![k] = String(v); }
  for (const [h, ref] of Object.entries(S.Review_DRC03.rcm_excess)) { const v = get("Review_DRC03", ref); if (typeof v === "number") (d.Review_DRC03!.rcm_excess as Record<string, number>)[h] = v; }
  return { data: d, warnings };
}

export function writeTemplate(tpl: Uint8Array, d: ClientData): Uint8Array {
  const e: Record<string, Record<string, CellVal>> = {};
  const put = (sh: string, ref: string, v: unknown) => {
    if (v === undefined || v === null || v === "") return;
    (e[sh] ||= {})[ref] = typeof v === "number" || typeof v === "string" ? v : String(v);
  };
  const dateOrStr = (v: unknown) => (typeof v === "string" && toSerial(v) !== null ? toSerial(v) : v);
  for (const [k, ref] of Object.entries(S.Cover)) put("Cover", ref, k === "prep_date" ? dateOrStr((d.cover as Record<string, unknown>)[k]) : (d.cover as Record<string, unknown>)[k]);
  for (const sh of LONG) {
    const m = S[sh];
    const rows = (d[sh] || []) as unknown as Record<string, unknown>[];
    if (rows.length > m.last_row - m.first_row + 1) throw new Error(`${sh}: ${rows.length} rows exceed the template capacity of ${m.last_row - m.first_row + 1}. Summarise by Month x Code x Rate.`);
    rows.forEach((row, i) => { for (const [f, col] of Object.entries(m.columns)) put(sh, col + (m.first_row + i), DATEF.has(f) ? dateOrStr(row[f]) : row[f]); });
  }
  for (const sh of GRID) {
    const m = S[sh];
    for (const [mon, vals] of Object.entries(d[sh] || {})) for (const [f, v] of Object.entries(vals || {})) {
      const col = m.columns[f];
      if (col && m.month_rows[mon]) put(sh, col + m.month_rows[mon], f.endsWith("filed_on") ? dateOrStr(v) : v);
    }
  }
  for (const sh of ["IN_Adjustments", "IN_Financials"] as const) {
    for (const [key, vals] of Object.entries(d[sh] || {})) {
      const fields = S[sh][key];
      if (!fields) continue;
      if (vals !== null && typeof vals === "object") { for (const [f, v] of Object.entries(vals)) if (fields[f]) put(sh, fields[f], v); }
      else put(sh, Object.values(fields)[0], vals);
    }
  }
  // portal Table 8A (only when the 8A override is not already entered) and portal GSTR-9
  const ovr = S.IN_Adjustments["8A_ovr"];
  if (d._8a && ovr && !(d.IN_Adjustments?.["8A_ovr"])) for (const [f, ref] of Object.entries(ovr)) put("IN_Adjustments", ref, (d._8a as unknown as Record<string, number>)[f] ?? 0);
  const pm = S.IN_Portal_GSTR9;
  if (d._portal9 && pm) {
    put("IN_Portal_GSTR9", pm.kind, d._portal9.kind);
    for (const [k, vals] of Object.entries(d._portal9.rows)) { const cells = pm.rows[k]; if (cells) for (const [f, v] of Object.entries(vals)) if (cells[f] && v !== undefined) put("IN_Portal_GSTR9", cells[f], v); }
    for (const [k, v] of Object.entries(d._portal9.t9)) if (pm.t9[k]) put("IN_Portal_GSTR9", pm.t9[k].payable, v.payable);
  }
  for (const [mon, v] of Object.entries(d.R3_TaxPaid?.due_override || {})) if (S.R3_TaxPaid.due_override[mon]) put("R3_TaxPaid", S.R3_TaxPaid.due_override[mon], dateOrStr(v));
  if (d.Review_DRC03?.payment_date) put("Review_DRC03", S.Review_DRC03.payment_date, dateOrStr(d.Review_DRC03.payment_date));
  for (const [k, v] of Object.entries(d.Review_DRC03?.include || {})) if (S.Review_DRC03.include[k]) put("Review_DRC03", S.Review_DRC03.include[k], v);
  for (const [h, v] of Object.entries(d.Review_DRC03?.rcm_excess || {})) if (S.Review_DRC03.rcm_excess[h]) put("Review_DRC03", S.Review_DRC03.rcm_excess[h], v);
  return writeCells(tpl, e);
}
