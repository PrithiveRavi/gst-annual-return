// Fill the official GSTN GSTR-9 Offline Tool and GSTR-9C Offline Utility (.xlsm)
// from the engine result. Same cell map as the skill's export_to_utility.py.
import { Result } from "./engine";
import { ClientData } from "./types";
import { CellVal, lockedCells, writeCells } from "./xlsx";

const UQC: Record<string, string> = { BAG: "BAGS", BAL: "BALE", BDL: "BUNDLES", BKL: "BUCKLES", BOU: "BILLION OF UNITS", BOX: "BOX", BTL: "BOTTLES", BUN: "BUNCHES", CAN: "CANS", CBM: "CUBIC METERS", CCM: "CUBIC CENTIMETERS", CMS: "CENTIMETERS", CTN: "CARTONS", DOZ: "DOZENS", DRM: "DRUMS", GGK: "GREAT GROSS", GMS: "GRAMMES", GRS: "GROSS", GYD: "GROSS YARDS", KGS: "KILOGRAMS", KLR: "KILOLITRE", KME: "KILOMETRE", LTR: "LITRE", MLT: "MILILITRE", MTR: "METERS", MTS: "METRIC TON", NOS: "NUMBERS", PAC: "PACKS", PCS: "PIECES", PRS: "PAIRS", QTL: "QUINTAL", ROL: "ROLLS", SET: "SETS", SQF: "SQUARE FEET", SQM: "SQUARE METERS", SQY: "SQUARE YARDS", TGM: "TEN GROSS", THD: "THOUSANDS", TON: "TONNES", TUB: "TUBES", UGS: "US GALLONS", UNT: "UNITS", YDS: "YARDS", OTH: "OTHERS", TBS: "TABLETS" };
const n = (x: unknown) => (typeof x === "number" && isFinite(x) ? x : 0);

type Edits = Record<string, Record<string, CellVal>>;
export interface ExportOut { gstr9?: Uint8Array; gstr9c?: Uint8Array; notes: string[]; skipped: Record<string, string[]> }

function build(res: Result, d: ClientData, auditAct: string) {
  const E9: Edits = {}, E9C: Edits = {}, notes: string[] = [];
  const put = (b: Edits, sh: string, ref: string, v: CellVal) => ((b[sh] ||= {})[ref] = v);
  const g = res.idx.g9, c = res.idx.g9c;
  const V = (k: string) => g[k].v;
  const gstin = d.cover.gstin || "", fy = d.cover.fy || "";
  put(E9, "Home", "B7", gstin); put(E9, "Home", "D7", fy);
  const five = (k: string) => { const v = V(k); return [v.taxable, v.cgst, v.sgst, v.igst, v.cess].map(n); };
  ["4A", "4B", "4C", "4D", "4E", "4F", "4G", "4G1"].forEach((k, i) => five(k).forEach((v, j) => put(E9, "4 Outward", "FGHIJ"[j] + (7 + i), v)));
  ["4I", "4J", "4K", "4L"].forEach((k, i) => five(k).forEach((v, j) => put(E9, "4 Outward", "FGHIJ"[j] + (16 + i), v)));
  ["5A", "5B", "5C", "5C1", "5D", "5E", "5F"].forEach((k, i) => put(E9, "5 Outward", "D" + (7 + i), n(V(k).taxable)));
  ["5H", "5I", "5J", "5K"].forEach((k, i) => put(E9, "5 Outward", "D" + (15 + i), n(V(k).taxable)));
  const t6: Record<number, string> = { 7: "6A", 8: "6A1", 9: "6A2", 10: "6B_Inputs", 11: "6B_Capital Goods", 12: "6B_Input Services", 13: "6C_Inputs", 14: "6C_Capital Goods", 15: "6C_Input Services", 16: "6D_Inputs", 17: "6D_Capital Goods", 18: "6D_Input Services", 19: "6E_Inputs", 20: "6E_Capital Goods", 21: "6F", 22: "6G", 23: "6H", 26: "6K", 27: "6L", 28: "6M" };
  const four = (k: string) => { const v = V(k); return [v.cgst, v.sgst, v.igst, v.cess].map(n); };
  for (const [r, k] of Object.entries(t6)) four(k).forEach((v, j) => put(E9, "6 ITC availed", "EFGH"[j] + r, v));
  ["7A", "7A1", "7A2", "7B", "7C", "7D", "7E", "7F", "7G", "7H", "7I", "7J"].forEach((k, i) => four(k).forEach((v, j) => put(E9, "7 ITC Rev", "DEFG"[j] + (7 + i), v)));
  for (const [r, k] of Object.entries({ 7: "8A", 8: "8B", 9: "8C", 11: "8E", 12: "8F", 13: "8G", 14: "8H", 15: "8H1" })) four(k).forEach((v, j) => put(E9, "8 Other ITC", "DEFG"[j] + r, v));
  res.g9.t9.forEach((t, i) => [t.payable, t.cash, t.c, t.s, t.i, t.x].forEach((v, j) => put(E9, "9 Tax Paid", "DEFGHI"[j] + (7 + i), n(v))));
  ["10", "11", "12", "13"].forEach((k, i) => five(k).forEach((v, j) => { if (j === 0 && (k === "12" || k === "13")) return; put(E9, "10 to 13 PY trans in current FY", "DEFGH"[j] + (6 + i), v); }));
  res.g9.t14.forEach((t, i) => { put(E9, "14 Differential tax", "D" + (6 + i), t.payable); put(E9, "14 Differential tax", "E" + (6 + i), t.paid); });
  res.g9.t15.forEach((t, i) => t.vals.forEach((v, j) => put(E9, "15 Demand & Refunds", "DEFGHIJ"[j] + (8 + i), v)));
  ["16A", "16B", "16C"].forEach((k, i) => five(k).forEach((v, j) => put(E9, "16 Comp DS & Goods sent on appr", "DEFGH"[j] + (8 + i), v)));
  for (const [rows, sheet] of [[d.IN_HSN_Out, "17 HSN Outward"], [d.IN_HSN_In, "18 HSN Inward"]] as const) {
    let r = 6;
    for (const h of rows || []) {
      if (!h.hsn) continue;
      const code = String(h.uqc || "OTH").trim().toUpperCase().split("-")[0];
      if (!UQC[code]) notes.push(`${sheet}: UQC "${h.uqc}" is not in the GSTN list`);
      const vals: CellVal[] = [String(h.hsn), h.desc || "", UQC[code] ? `${code}-${UQC[code]}` : String(h.uqc || ""), n(h.qty), n(h.taxable), h.conc || "No", n(h.rate), n(h.igst), n(h.cgst), n(h.sgst), n(h.cess), "Add"];
      vals.forEach((v, j) => put(E9, sheet, "BCDEFGHIJKLM"[j] + r, v));
      r++;
    }
  }
  // GSTR-9C
  put(E9C, "Home", "D9", gstin); put(E9C, "Home", "D10", fy);
  put(E9C, "Home", "D11", d.cover.legal_name || ""); put(E9C, "Home", "D12", d.cover.trade_name || "");
  if (auditAct) put(E9C, "Home", "D13", auditAct);
  const c1 = (k: string) => n(c[k][0]);
  ["5A", "5B", "5C", "5D", "5E", "5F", "5G", "5H", "5I", "5J", "5K", "5L", "5M", "5N", "5O"].forEach((k, i) =>
    put(E9C, "PT II (5)", "H" + (6 + i), ["5E", "5G", "5H", "5I", "5K", "5L"].includes(k) ? Math.abs(c1(k)) : c1(k)));
  put(E9C, "PT II (5)", "H22", c1("5Q"));
  for (const [r, k] of Object.entries({ 7: "7B", 8: "7C", 9: "7D", 10: "7D1", 12: "7F" })) put(E9C, "PT II (7)", "G" + r, c1(k));
  for (const [sh, keys] of [["PT II (6)", ["6A", "6B", "6C"]], ["PT II (8)", ["8A", "8B", "8C"]], ["PT III (10)", ["10A", "10B", "10C"]], ["PT IV(13)", ["13A", "13B", "13C"]], ["PT IV (15)", ["15A", "15B", "15C"]]] as const) {
    const txt = keys.map((k) => c[k][0]).filter(Boolean).join("; ");
    if (txt) put(E9C, sh, "C5", txt.slice(0, 500));
  }
  const rate = ["9A", "9B", "9B-1", "9C", "9D", "9E", "9F", "9G", "9H", "9G-40", "9H-40", "9I", "9J", "9K", "9K-1", "9K-2"];
  rate.forEach((k, i) => c[k].forEach((v, j) => { if (i === 15 && j === 0) return; put(E9C, "PT III (9)", "CEFGI"[j] + (7 + i), n(v)); }));
  ["9L", "9M", "9N", "9O"].forEach((k, i) => { put(E9C, "PT III (9)", "E" + (23 + i), n(c[k][1])); });
  notes.push("9C Table 9 L-O (interest, late fee, penalty, others): the whole amount is in the Central tax column - split it by head in the utility.");
  [1, 2, 3, 4].forEach((j, i) => put(E9C, "PT III (9)", "EFGI"[i] + 28, n(c["9Q"][j])));
  const t11 = ["t11_5", "t11_6", "t11_12", "t11_18", "t11_28", "t11_40", "t11_3", "t11_025", "t11_01", "t11_oth", "t11_eco", "t11_int", "t11_lf", "t11_pen", "t11_others"];
  t11.forEach((k, i) => c["11_" + k].forEach((v, j) => { if (i >= 10 && j === 0) return; put(E9C, "PT III (11)", "CEFGI"[j] + (7 + i), n(v)); }));
  for (const [r, k] of Object.entries({ 6: "12A", 7: "12B", 8: "12C", 10: "12E" })) put(E9C, "PT IV (12)", "H" + r, c1(k));
  const k14 = Array.from({ length: 17 }, (_, i) => "14" + String.fromCharCode(65 + i));
  if (k14.some((k) => n(c[k][2]))) {
    k14.forEach((k, i) => c[k].forEach((v, j) => put(E9C, "PT IV (14)", "DFH"[j] + (6 + i), n(v))));
    put(E9C, "PT IV (14)", "H24", n(c["14S"][2]));
  }
  ["16_cgst", "16_sgst", "16_igst", "16_cess", "16_int", "16_pen"].forEach((k, i) => put(E9C, "PT IV (16)", "C" + (6 + i), c1(k)));
  const pv = [...t11.slice(0, 11).map((k) => "PV_" + k), "PV_itc", "PV_int", "PV_lf", "PV_pen", "PV_pv_other_supp", "PV_pv_refund", "PV_pv_demand", "PV_pv_other"];
  pv.forEach((k, i) => c[k].forEach((v, j) => put(E9C, "PT V", "DFGHJ"[j] + (6 + i), n(v))));
  return { E9, E9C, notes };
}

export function exportUtilities(res: Result, d: ClientData, opts: { gstr9?: Uint8Array; gstr9c?: Uint8Array; editableOnly?: boolean; auditAct?: string }): ExportOut {
  const { E9, E9C, notes } = build(res, d, opts.auditAct || "");
  const skipped: Record<string, string[]> = {};
  const filter = (src: Uint8Array, edits: Edits, tag: string) => {
    if (!opts.editableOnly) return edits;
    const out: Edits = {};
    for (const [sh, cells] of Object.entries(edits)) {
      if (sh === "Home" || sh.startsWith("17") || sh.startsWith("18")) { out[sh] = cells; continue; }
      const lk = lockedCells(src, sh);
      out[sh] = {};
      for (const [ref, v] of Object.entries(cells)) {
        if (lk.has(ref)) (skipped[`${tag}: ${sh}`] ||= []).push(ref);
        else out[sh][ref] = v;
      }
    }
    return out;
  };
  return {
    gstr9: opts.gstr9 ? writeCells(opts.gstr9, filter(opts.gstr9, E9, "GSTR-9")) : undefined,
    gstr9c: opts.gstr9c ? writeCells(opts.gstr9c, filter(opts.gstr9c, E9C, "GSTR-9C")) : undefined,
    notes, skipped,
  };
}
