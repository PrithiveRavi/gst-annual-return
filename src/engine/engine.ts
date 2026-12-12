// GST year-end recon engine: a line-by-line port of the Excel template's formulas
// (gst-annual-recon-9-9c/scripts/build_template.py). Verified against the
// recalculated workbook by test/compare.ts.
import { ClientData, MONTHS, OUT_CODES, H4, Head, HEADS, ItcRow, SalesRow } from "./types";

type V5 = { taxable: number | null; cgst: number | null; sgst: number | null; igst: number | null; cess: number | null };
export interface Block { title: string; note?: string; cols: string[]; kinds: ("num" | "flag" | "date" | "int")[]; rows: (number | string | null)[][]; total: (number | string | null)[] }
export interface G9Line { key: string; label: string; type?: string; v: V5; note?: string; other?: { taxable: number; tax: number; dTaxable: number; dTax: number }; bold?: boolean }
export interface T9Line { key: string; label: string; payable: number; cash: number; c: number; s: number; i: number; x: number; total: number; diff: number }
export interface Check { no: number; check: string; v1: number; v2: number; diff: number; status: "OK" | "REVIEW"; action: string }
export interface DrcItem { no: number; item: string; igst: number; cgst: number; sgst: number; cess: number; include: string; basis: string }
export interface Result {
  meta: { fyStart: number; gstr9: string; gstr9c: string; dueDate: string; cutoff: string; formatNote: string };
  r1: Block[]; r2: Block[]; r3: Block[];
  g9: { lines: G9Line[]; t9: T9Line[]; t14: { key: string; label: string; payable: number; paid: number; diff: number }[];
        t15: { key: string; label: string; vals: number[] }[]; t19: { key: string; label: string; payable: number; paid: number }[];
        hsnCount: { out: number; in: number } };
  g9c: { lines: { key: string; label: string; vals: (number | string | null)[]; note?: string; bold?: boolean }[] };
  checks: Check[]; reviewCount: number; drc: DrcItem[]; drcTotal: Record<Head, number>; drcInterest: Record<Head, number>;
  idx: { g9: Record<string, G9Line>; g9c: Record<string, (number | string | null)[]> };
}

const n = (x: unknown): number => (typeof x === "number" && isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && !isNaN(+x) ? +x : 0);
const isBlank = (x: unknown) => x === undefined || x === null || x === "";
const DAY = 86400000;
const r0 = (x: number) => (x < 0 ? -Math.round(-x) : Math.round(x)); // Excel ROUND(x,0)

function parseDate(s: unknown): number | null {
  if (isBlank(s)) return null;
  const str = String(s).trim();
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  const d = Date.parse(str);
  return isNaN(d) ? null : d;
}
const fmtDate = (t: number | null) => (t === null ? "" : new Date(t).toISOString().slice(0, 10));

export function compute(d: ClientData): Result {
  const cv = d.cover || {};
  const FY = cv.fy || "2024-25";
  const FYSTART = parseInt(FY.slice(0, 4), 10);
  const AATO = n(cv.aato);
  const TOL = isBlank(cv.tol) ? 100 : n(cv.tol);
  const BASIS = cv.basis || "Books";
  const ITCSRC = cv.itc_src || "Books";
  const FREQ = cv.freq || "Monthly";
  const flag = (x: number) => (Math.abs(x) <= TOL ? "OK" : "REVIEW");

  const codeInfo: Record<string, { sign: number; bucket: string; einv: string }> = {};
  for (const [c, , , s, b, e] of OUT_CODES) codeInfo[c] = { sign: s, bucket: b, einv: e };
  const signCol = (code: string, col: string): number => {
    const ci = codeInfo[code];
    if (!ci) return 0;
    switch (col) {
      case "TAXLIAB": return ["DOM", "ZR", "ECO"].includes(ci.bucket) ? ci.sign : 0;
      case "TURNOVER": return ci.bucket === "ECO" ? 0 : ci.sign;
      case "EINV": return ci.einv === "Y" ? ci.sign : 0;
      default: return ci.bucket === col ? ci.sign : 0;
    }
  };
  const books = d.IN_Books_Sales || [], g1 = d.IN_GSTR1 || [], itc = d.IN_Books_ITC || [];
  const rateEq = (r: SalesRow | ItcRow, rate?: number) => rate === undefined || n(r.rate) === rate;
  // s_sum with sign column, or plain SUMIFS when code given
  const sSum = (rows: SalesRow[], f: keyof SalesRow, opt: { sign?: string; month?: string; code?: string; rate?: number }) => {
    let t = 0;
    for (const r of rows) {
      if (opt.month && r.month !== opt.month) continue;
      if (!rateEq(r, opt.rate)) continue;
      if (opt.code) { if (r.code === opt.code) t += n(r[f]); continue; }
      t += n(r[f]) * signCol(r.code, opt.sign!);
    }
    return t;
  };
  const MSET = new Set<string>(MONTHS);
  const iSum = (f: keyof ItcRow, o: { nature?: string; type?: string; month?: string; elig?: string; claim?: string; claimMonths?: boolean; rate?: number; natures?: string[] }) => {
    let t = 0;
    for (const r of itc) {
      if (o.month && r.month !== o.month) continue;
      if (o.nature && r.nature !== o.nature) continue;
      if (o.natures && !o.natures.includes(r.nature)) continue;
      if (o.type && r.type !== o.type) continue;
      if (!rateEq(r, o.rate)) continue;
      if (o.elig && r.elig !== o.elig) continue;
      if (o.claim && r.claim !== o.claim) continue;
      if (o.claimMonths && !MSET.has(r.claim)) continue;
      t += n(r[f]);
    }
    return t;
  };
  const grid = (g: ClientData["IN_GSTR3B"]) => (key: string, mi?: number) => {
    if (mi !== undefined) return n(g?.[MONTHS[mi]]?.[key]);
    let t = 0;
    for (const m of MONTHS) t += n(g?.[m]?.[key]);
    return t;
  };
  const g3 = grid(d.IN_GSTR3B), g2 = grid(d.IN_GSTR2B), ge = grid(d.IN_EInv_EWB);
  const kv = (src: ClientData["IN_Adjustments"], key: string, f: string, firstField: string) => {
    const e = src?.[key];
    if (e === undefined || e === null) return undefined;
    if (typeof e !== "object") return f === firstField ? e : undefined;
    return (e as Record<string, unknown>)[f];
  };
  const ADJ_FIRST: Record<string, string> = {};
  const adjRaw = (key: string, f: string) => kv(d.IN_Adjustments, key, f, ADJ_FIRST[key] || "cgst");
  const adj = (key: string, f: string) => n(adjRaw(key, f));
  const FIN_FIRST: Record<string, string> = {};
  const finRaw = (key: string, f = "amount") => kv(d.IN_Financials, key, f, FIN_FIRST[key] || "amount");
  const fin = (key: string, f = "amount") => n(finRaw(key, f));
  const finT = (key: string) => { const v = finRaw(key, "text"); return isBlank(v) ? "" : String(v); };
  // first-field conventions of keyed sections (plain numbers go to the first column)
  for (const k of ["9_pen", "9_oth"]) ADJ_FIRST[k] = "payable";
  for (const k of ["10", "11", "12", "13", "16A", "16B", "16C"]) ADJ_FIRST[k] = "taxable";
  for (const k of ["14_igst", "14_cgst", "14_sgst", "14_cess", "14_int", "19A", "19B"]) ADJ_FIRST[k] = "payable";
  for (const k of ["17A", "17B", "17C"]) FIN_FIRST[k] = "payable";
  for (const k of ["r6a", "r6b", "r6c", "r8a", "r8b", "r8c", "r10a", "r10b", "r10c", "r13a", "r13b", "r13c", "r15a", "r15b", "r15c"]) FIN_FIRST[k] = "text";
  for (const k of ["t11_5", "t11_6", "t11_12", "t11_18", "t11_28", "t11_40", "t11_3", "t11_025", "t11_01", "t11_oth", "t11_eco", "t11_int", "t11_lf", "t11_pen", "t11_others", "pv_other_supp", "pv_refund", "pv_demand", "pv_other"]) FIN_FIRST[k] = "taxable";

  const block = (title: string, cols: [string, ((i: number, m: string, row: (number | string | null)[]) => number | string | null) | null, "num" | "flag" | "date" | "int"][], note?: string): Block => {
    const rows = MONTHS.map((m, i) => {
      const row: (number | string | null)[] = [];
      cols.forEach(([, fn]) => row.push(fn ? fn(i, m, row) : null));
      return row;
    });
    const total = cols.map(([, fn, k], j) => (k === "num" && fn ? rows.reduce((a, r) => a + n(r[j]), 0) : null));
    return { title, note, cols: cols.map((c) => c[0]), kinds: cols.map((c) => c[2]), rows, total };
  };
  const B = books, G = g1;

  // ---------------------------------------------------------------- R1
  const r1: Block[] = [];
  const b1 = block("1. Domestic taxable supplies vs 3B 3.1(a)", [
    ["Books - taxable (DOM)", (i, m) => sSum(B, "taxable", { sign: "DOM", month: m }), "num"],
    ["GSTR-1 - taxable (DOM)", (i, m) => sSum(G, "taxable", { sign: "DOM", month: m }), "num"],
    ["3B 3.1(a) taxable", (i) => g3("31a_taxable", i), "num"],
    ["Books - GSTR-1", (i, m, r) => n(r[0]) - n(r[1]), "num"],
    ["GSTR-1 - 3B", (i, m, r) => n(r[1]) - n(r[2]), "num"],
    ["Books - 3B", (i, m, r) => n(r[0]) - n(r[2]), "num"],
    ["Status", (i, m, r) => (Math.abs(n(r[4])) <= TOL && Math.abs(n(r[5])) <= TOL ? "OK" : "REVIEW"), "flag"],
  ], "Credit notes on exports/SEZ are not separable; tag them CN_TAX and explain any 3.1(b) difference.");
  b1.total[6] = Math.abs(n(b1.total[4])) <= TOL && Math.abs(n(b1.total[5])) <= TOL ? "OK" : "REVIEW";
  r1.push(b1);
  const m3b: Record<Head, string[]> = { igst: ["31a_igst", "31b_igst", "311i_igst"], cgst: ["31a_cgst", "311i_cgst"], sgst: ["31a_sgst", "311i_sgst"], cess: ["31a_cess", "31b_cess", "311i_cess"] };
  const cols2: Parameters<typeof block>[1] = [];
  HEADS.forEach((h, k) => {
    const L = h.toUpperCase();
    cols2.push([`${L} Books`, (i, m) => sSum(B, h, { sign: "TAXLIAB", month: m }), "num"]);
    cols2.push([`${L} GSTR-1`, (i, m) => sSum(G, h, { sign: "TAXLIAB", month: m }), "num"]);
    cols2.push([`${L} 3B`, (i) => m3b[h].reduce((a, x) => a + g3(x, i), 0), "num"]);
    cols2.push([`${L} GSTR-1 - 3B`, (i, m, r) => n(r[k * 5 + 1]) - n(r[k * 5 + 2]), "num"]);
    cols2.push([`${L} Books - 3B`, (i, m, r) => n(r[k * 5]) - n(r[k * 5 + 2]), "num"]);
  });
  const b2 = block("2. Output tax by head (DOM + zero-rated with tax + ECO 9(5))", cols2, "Positive differences = tax short-declared in 3B (potential DRC-03).");
  r1.push(b2);
  const b3 = block("3. Zero-rated supplies vs 3B 3.1(b)", [
    ["Books - zero rated", (i, m) => sSum(B, "taxable", { sign: "ZR", month: m }), "num"],
    ["GSTR-1 - zero rated", (i, m) => sSum(G, "taxable", { sign: "ZR", month: m }), "num"],
    ["3B 3.1(b) value", (i) => g3("31b_taxable", i), "num"],
    ["GSTR-1 - 3B", (i, m, r) => n(r[1]) - n(r[2]), "num"],
    ["Books - GSTR-1", (i, m, r) => n(r[0]) - n(r[1]), "num"],
    ["GSTR-1 IGST (exp/SEZ WP)", (i, m) => sSum(G, "igst", { sign: "ZR", month: m }), "num"],
    ["3B 3.1(b) IGST", (i) => g3("31b_igst", i), "num"],
    ["IGST diff", (i, m, r) => n(r[5]) - n(r[6]), "num"],
  ]);
  r1.push(b3);
  const b4 = block("4. Nil/exempt and non-GST vs 3B 3.1(c), 3.1(e)", [
    ["Books - nil/exempt", (i, m) => sSum(B, "taxable", { sign: "NT", month: m }), "num"],
    ["GSTR-1 - nil/exempt", (i, m) => sSum(G, "taxable", { sign: "NT", month: m }), "num"],
    ["3B 3.1(c)", (i) => g3("31c_taxable", i), "num"],
    ["GSTR-1 - 3B", (i, m, r) => n(r[1]) - n(r[2]), "num"],
    ["Books - non-GST", (i, m) => sSum(B, "taxable", { sign: "NG", month: m }), "num"],
    ["GSTR-1 - non-GST", (i, m) => sSum(G, "taxable", { sign: "NG", month: m }), "num"],
    ["3B 3.1(e)", (i) => g3("31e_taxable", i), "num"],
    ["GSTR-1 - 3B", (i, m, r) => n(r[5]) - n(r[6]), "num"],
  ]);
  r1.push(b4);
  r1.push(block("5. E-commerce u/s 9(5) and outward RCM", [
    ["GSTR-1 via ECO 9(5)", (i, m) => sSum(G, "taxable", { sign: "ECOSUP", month: m }), "num"],
    ["3B 3.1.1(ii)", (i) => g3("311ii_taxable", i), "num"],
    ["Diff", (i, m, r) => n(r[0]) - n(r[1]), "num"],
    ["GSTR-1 ECO pays 9(5)", (i, m) => sSum(G, "taxable", { sign: "ECO", month: m }), "num"],
    ["3B 3.1.1(i)", (i) => g3("311i_taxable", i), "num"],
    ["Diff", (i, m, r) => n(r[3]) - n(r[4]), "num"],
    ["Books - outward RCM", (i, m) => sSum(B, "taxable", { sign: "RCMOUT", month: m }), "num"],
    ["GSTR-1 - outward RCM", (i, m) => sSum(G, "taxable", { sign: "RCMOUT", month: m }), "num"],
    ["Diff", (i, m, r) => n(r[6]) - n(r[7]), "num"],
  ]));
  const b6 = block("6. E-invoice, e-way bill, TCS and TDS", [
    ["GSTR-1 e-invoice-able value", (i, m) => sSum(G, "taxable", { sign: "EINV", month: m }), "num"],
    ["E-invoice (IRN) value", (i) => ge("einv_taxable", i), "num"],
    ["GSTR-1 - IRN", (i, m, r) => n(r[0]) - n(r[1]), "num"],
    ["Status", (i, m, r) => (n(r[1]) === 0 ? "No IRN data" : flag(n(r[2]))), "flag"],
    ["Turnover per GSTR-1", (i, m) => sSum(G, "taxable", { sign: "TURNOVER", month: m }), "num"],
    ["Outward EWB value", (i) => ge("ewb_out_value", i), "num"],
    ["GSTR-8 TCS value", (i) => ge("tcs_net_value", i), "num"],
    ["GSTR-7 TDS value", (i) => ge("tds_value", i), "num"],
  ], "EWB value includes tax and non-supply movements - indicator only.");
  b6.total[3] = n(b6.total[1]) === 0 ? "No IRN data" : flag(n(b6.total[2]));
  r1.push(b6);

  // ---------------------------------------------------------------- R2
  const r2: Block[] = [];
  const cols21: Parameters<typeof block>[1] = [];
  HEADS.forEach((h, k) => {
    const L = h.toUpperCase();
    cols21.push([`${L} Books (eligible DOM)`, (i, m) => iSum(h, { nature: "DOM", month: m, elig: "ELIGIBLE" }), "num"]);
    cols21.push([`${L} 2B`, (i) => g2("b2b_" + h, i) + g2("cdnr_" + h, i), "num"]);
    cols21.push([`${L} 3B 4A(5)`, (i) => g3("4a5_" + h, i), "num"]);
    cols21.push([`${L} 3B - 2B`, (i, m, r) => n(r[k * 5 + 2]) - n(r[k * 5 + 1]), "num"]);
    cols21.push([`${L} cumulative`, (i, m, r) => 0, "num"]);
  });
  const rb1 = block("1. Domestic ITC: Books vs 2B vs 3B 4A(5)", cols21);
  HEADS.forEach((h, k) => {
    let c = 0;
    rb1.rows.forEach((r) => { c += n(r[k * 5 + 3]); r[k * 5 + 4] = c; });
    rb1.total[k * 5 + 4] = null;
  });
  r2.push(rb1);
  r2.push(block("2. Imports and ISD", [
    ["Books IGST imports", (i, m) => iSum("igst", { nature: "IMP_G", month: m }), "num"],
    ["2B IMPG + IMPGSEZ", (i) => g2("impg_igst", i) + g2("impgsez_igst", i), "num"],
    ["3B 4A(1) IGST", (i) => g3("4a1_igst", i), "num"],
    ["3B - 2B", (i, m, r) => n(r[2]) - n(r[1]), "num"],
    ["Books - 3B", (i, m, r) => n(r[0]) - n(r[2]), "num"],
    ["ISD 2B", (i) => HEADS.reduce((a, h) => a + g2("isd_" + h, i), 0), "num"],
    ["ISD 3B 4A(4)", (i) => HEADS.reduce((a, h) => a + g3("4a4_" + h, i), 0), "num"],
    ["ISD 3B - 2B", (i, m, r) => n(r[6]) - n(r[5]), "num"],
  ]));
  const rb3 = block("3. Reverse charge: tax paid vs ITC taken vs books", [
    ["3B 3.1(d) RCM tax", (i) => HEADS.reduce((a, h) => a + g3("31d_" + h, i), 0), "num"],
    ["3B 4A(2)+4A(3) ITC", (i) => g3("4a2_igst", i) + g3("4a2_cess", i) + HEADS.reduce((a, h) => a + g3("4a3_" + h, i), 0), "num"],
    ["ITC - tax paid", (i, m, r) => n(r[1]) - n(r[0]), "num"],
    ["Books RCM tax", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { month: m, natures: ["RCM_URD", "RCM_REG", "IMP_S"] }), 0), "num"],
    ["Books - 3B 3.1(d)", (i, m, r) => n(r[3]) - n(r[0]), "num"],
    ["Status", (i, m, r) => (n(r[2]) > TOL ? "REVIEW - ITC > RCM paid" : flag(n(r[4]))), "flag"],
  ], "RCM ITC can be taken only after the RCM tax is paid in cash.");
  rb3.total[5] = n(rb3.total[2]) > TOL ? "REVIEW - ITC > RCM paid" : flag(n(rb3.total[4]));
  r2.push(rb3);
  const rb4 = block("4. Reversals and blocked credit", [
    ["3B 4B(1)", (i) => HEADS.reduce((a, h) => a + g3("4b1_" + h, i), 0), "num"],
    ["3B 4B(2)", (i) => HEADS.reduce((a, h) => a + g3("4b2_" + h, i), 0), "num"],
    ["3B 4D(1) reclaimed", (i) => HEADS.reduce((a, h) => a + g3("4d1_" + h, i), 0), "num"],
    ["Books blocked 17(5) availed", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { elig: "BLK_17_5", claim: m }), 0), "num"],
    ["Books other-ineligible availed", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { elig: "INELIG_OTHER", claim: m }), 0), "num"],
    ["Ineligible availed - 4B(1)", (i, m, r) => n(r[3]) + n(r[4]) - n(r[0]), "num"],
    ["2B ITC not available", (i) => HEADS.reduce((a, h) => a + g2("na_" + h, i), 0), "num"],
  ]);
  r2.push(rb4);
  r2.push(block("5. Timing: next FY, not availed, lapsed", [
    ["ITC availed next FY (DOM)", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { nature: "DOM", month: m, claim: "NEXTFY" }), 0), "num"],
    ["Not availed", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { month: m, claim: "NOTAVAILED" }), 0), "num"],
    ["Lapsed u/s 16(4)", (i, m) => HEADS.reduce((a, h) => a + iSum(h, { month: m, claim: "LAPSED" }), 0), "num"],
    ["Rows not in 2B (count)", (i, m) => itc.filter((r) => r.month === m && r.in_2b === "N").length, "int"],
  ]));
  r2[4].total[3] = r2[4].rows.reduce((a, r) => a + n(r[3]), 0);

  // ---------------------------------------------------------------- R3
  const pay = ["pigst", "pcgst", "psgst", "pcess"];
  const paidK: Record<string, string[]> = { pigst: ["itc_igst", "itc_cgst", "itc_sgst"], pcgst: ["itc_igst", "itc_cgst"], psgst: ["itc_igst", "itc_sgst"], pcess: ["itc_cess"] };
  const capLF = AATO <= 15000000 ? 2000 : AATO <= 50000000 ? 5000 : 10000;
  const rb31 = block("Month-wise liability, payment, interest and late fee", [
    ["3B tax payable", (i) => pay.reduce((a, p) => a + g3(p + "_payable", i), 0), "num"],
    ["Paid via ITC", (i) => pay.reduce((a, p) => a + paidK[p].reduce((b, x) => b + g3(`${p}_${x}`, i), 0), 0), "num"],
    ["Paid in cash", (i) => pay.reduce((a, p) => a + g3(p + "_cash", i), 0), "num"],
    ["Short paid", (i, m, r) => n(r[0]) - n(r[1]) - n(r[2]), "num"],
    ["Liability per GSTR-1 + RCM", (i, m) => HEADS.reduce((a, h) => a + sSum(G, h, { sign: "TAXLIAB", month: m }), 0) + HEADS.reduce((a, h) => a + g3("31d_" + h, i), 0), "num"],
    ["GSTR-1 based - 3B", (i, m, r) => n(r[4]) - n(r[0]), "num"],
    ["Default due date", (i) => fmtDate(Date.UTC(FYSTART + (i >= 9 ? 1 : 0), (i + 3) % 12 + 1, FREQ === "QRMP" ? 22 : 20)), "date"],
    ["Due date used", (i, m, r) => { const o = d.R3_TaxPaid?.due_override?.[m as never]; return o ? fmtDate(parseDate(o)) : r[6]; }, "date"],
    ["Date filed", (i, m) => fmtDate(parseDate(d.IN_GSTR3B?.[m as never]?.["oth_filed_on"])), "date"],
    ["Days delayed", (i, m, r) => (r[8] ? Math.max(0, Math.round((parseDate(r[8])! - parseDate(r[7])!) / DAY)) : 0), "int"],
    ["Interest @18%", (i, m, r) => r0((n(r[2]) * 0.18 * n(r[9])) / 365), "num"],
    ["Late fee computed", (i, m, r) => (n(r[9]) === 0 ? 0 : n(r[0]) === 0 ? Math.min(n(r[9]) * 20, 500) : Math.min(n(r[9]) * 50, capLF)), "num"],
    ["Interest paid", (i) => g3("oth_interest", i), "num"],
    ["Interest short", (i, m, r) => Math.max(0, n(r[10]) - n(r[12])), "num"],
    ["Late fee paid", (i) => g3("oth_latefee", i), "num"],
    ["Late fee short", (i, m, r) => Math.max(0, n(r[11]) - n(r[14])), "num"],
  ], "Interest on tax paid in cash after the due date (net-cash basis). QRMP due dates approximate.");
  rb31.total[9] = rb31.rows.reduce((a, r) => a + n(r[9]), 0);
  const r3 = [rb31];

  // ---------------------------------------------------------------- GSTR-9
  const lines: G9Line[] = [];
  const idx: Record<string, G9Line> = {};
  const V = (t: number | null, c: number | null, s: number | null, i: number | null, x: number | null): V5 => ({ taxable: t, cgst: c, sgst: s, igst: i, cess: x });
  const add = (key: string, label: string, v: V5, extra: Partial<G9Line> = {}) => {
    const l: G9Line = { key, label, v, ...extra };
    lines.push(l);
    idx[extra.type ? `${key}_${extra.type}` : key] = l;
    if (!extra.type || !idx[key]) idx[key] = l;
    return l;
  };
  const get = (k: string) => idx[k].v;
  const hv = (f: (h: Head) => number): V5 => ({ taxable: null, cgst: f("cgst"), sgst: f("sgst"), igst: f("igst"), cess: f("cess") });
  const codeLine = (key: string, label: string, code: string) => {
    const pick = (rows: SalesRow[], f: keyof SalesRow) => sSum(rows, f, { code });
    const [P, O] = BASIS === "Books" ? [B, G] : [G, B];
    const v = V(pick(P, "taxable"), pick(P, "cgst"), pick(P, "sgst"), pick(P, "igst"), pick(P, "cess"));
    const ot = pick(O, "taxable"), ox = pick(O, "cgst") + pick(O, "sgst") + pick(O, "igst") + pick(O, "cess");
    add(key, label, v, { note: `Code ${code}`, other: { taxable: ot, tax: ox, dTaxable: n(v.taxable) - ot, dTax: n(v.cgst) + n(v.sgst) + n(v.igst) + n(v.cess) - ox } });
  };
  const sumV = (keys: string[], signs?: number[]): V5 => {
    const o = V(0, 0, 0, 0, 0);
    keys.forEach((k, j) => {
      const v = get(k), s = signs ? signs[j] : 1;
      (Object.keys(o) as (keyof V5)[]).forEach((f) => (o[f] = n(o[f]) + s * n(v[f])));
    });
    return o;
  };
  codeLine("4A", "Supplies made to un-registered persons (B2C)", "B2C");
  codeLine("4B", "Supplies made to registered persons (B2B)", "B2B");
  codeLine("4C", "Zero rated supply (export) on payment of tax", "EXP_WP");
  codeLine("4D", "Supply to SEZs on payment of tax", "SEZ_WP");
  codeLine("4E", "Deemed exports", "DEEMED");
  codeLine("4F", "Advances on which tax paid but invoice not issued", "ADV");
  {
    const v = V(g3("31d_taxable"), g3("31d_cgst"), g3("31d_sgst"), g3("31d_igst"), g3("31d_cess"));
    const bt = iSum("taxable", { natures: ["RCM_URD", "RCM_REG", "IMP_S"] });
    const bx = (["cgst", "sgst", "igst", "cess"] as Head[]).reduce((a, h) => a + iSum(h, { natures: ["RCM_URD", "RCM_REG", "IMP_S"] }), 0);
    add("4G", "Inward supplies on which tax is paid on reverse charge", v, { note: "3B 3.1(d); other = books RCM", other: { taxable: bt, tax: bx, dTaxable: n(v.taxable) - bt, dTax: n(v.cgst) + n(v.sgst) + n(v.igst) + n(v.cess) - bx } });
  }
  codeLine("4G1", "Supplies on which ECO pays tax u/s 9(5) [ECO to report]", "ECO95_OP");
  add("4H", "Sub-total (A to G1)", sumV(["4A", "4B", "4C", "4D", "4E", "4F", "4G", "4G1"]), { bold: true });
  codeLine("4I", "Credit notes in respect of (B) to (E) (-)", "CN_TAX");
  codeLine("4J", "Debit notes in respect of (B) to (E) (+)", "DN_TAX");
  codeLine("4K", "Supplies / tax declared through amendments (+)", "AMD_TAX_UP");
  codeLine("4L", "Supplies / tax reduced through amendments (-)", "AMD_TAX_DN");
  add("4M", "Sub-total (I to L)", sumV(["4I", "4J", "4K", "4L"], [-1, 1, 1, -1]), { bold: true });
  add("4N", "Supplies and advances on which tax is to be paid (H + M)", sumV(["4H", "4M"]), { bold: true });
  codeLine("5A", "Zero rated supply (export) without payment of tax", "EXP_WOP");
  codeLine("5B", "Supply to SEZs without payment of tax", "SEZ_WOP");
  codeLine("5C", "Supplies on which tax is paid by recipient (RCM)", "RCM_OUT");
  codeLine("5C1", "Supplies on which ECO pays tax u/s 9(5) [supplier]", "ECO95_SUP");
  codeLine("5D", "Exempted", "EXEMPT");
  codeLine("5E", "Nil rated", "NIL");
  codeLine("5F", "Non-GST supply", "NONGST");
  const tx = (k: string) => n(get(k).taxable);
  add("5G", "Sub-total (A to F)", V(["5A", "5B", "5C", "5C1", "5D", "5E", "5F"].reduce((a, k) => a + tx(k), 0), null, null, null, null), { bold: true });
  codeLine("5H", "Credit notes in respect of A to F (-)", "CN_NT");
  codeLine("5I", "Debit notes in respect of A to F (+)", "DN_NT");
  codeLine("5J", "Supplies declared through amendments (+)", "AMD_NT_UP");
  codeLine("5K", "Supplies reduced through amendments (-)", "AMD_NT_DN");
  add("5L", "Sub-total (H to K)", V(-tx("5H") + tx("5I") + tx("5J") - tx("5K"), null, null, null, null), { bold: true });
  add("5M", "Turnover on which tax is not to be paid (G + L)", V(tx("5G") + tx("5L"), null, null, null, null), { bold: true });
  add("5N", "Total turnover incl. advances (4N + 5M - 4G - 4G1)", V(tx("4N") + tx("5M") - tx("4G") - tx("4G1"), null, null, null, null), { bold: true });

  const tot4a = (h: Head) => (h === "igst" || h === "cess" ? ["4a1", "4a2", "4a3", "4a4", "4a5"] : ["4a3", "4a4", "4a5"]).reduce((a, k) => a + g3(`${k}_${h}`), 0);
  const bo = (h: Head, nature: string, type: string) => iSum(h, { nature, type, claimMonths: true });
  add("6A", "Total ITC availed through GSTR-3B (Table 4A)", hv(tot4a), { bold: true, note: "3B 4A(1)-(5)" });
  add("6A1", "ITC of preceding FY availed in this FY", hv((h) => adj("6A1", h)));
  add("6A2", "Net ITC of the financial year (A - A1)", hv((h) => n(get("6A")[h]) - n(get("6A1")[h])), { bold: true });
  add("6B", "Inward supplies (other than imports & RCM, incl. SEZ services)", hv((h) => (ITCSRC === "Books" ? bo(h, "DOM", "Inputs") : g3("4a5_" + h) - adj("6A1", h) - adj("6H", h) - bo(h, "DOM", "Capital Goods") - bo(h, "DOM", "Input Services"))), { type: "Inputs" });
  add("6B", "", hv((h) => bo(h, "DOM", "Capital Goods")), { type: "Capital Goods" });
  add("6B", "", hv((h) => bo(h, "DOM", "Input Services")), { type: "Input Services" });
  for (const t of ["Inputs", "Capital Goods", "Input Services"]) add("6C", t === "Inputs" ? "Inward supplies from unregistered persons (RCM)" : "", hv((h) => bo(h, "RCM_URD", t)), { type: t });
  add("6D", "Inward supplies from registered persons (RCM)", hv((h) => (ITCSRC === "Books" ? bo(h, "RCM_REG", "Inputs") : g3("4a3_" + h) - bo(h, "RCM_URD", "Inputs") - bo(h, "RCM_URD", "Capital Goods") - bo(h, "RCM_URD", "Input Services") - bo(h, "RCM_REG", "Capital Goods") - bo(h, "RCM_REG", "Input Services"))), { type: "Inputs" });
  add("6D", "", hv((h) => bo(h, "RCM_REG", "Capital Goods")), { type: "Capital Goods" });
  add("6D", "", hv((h) => bo(h, "RCM_REG", "Input Services")), { type: "Input Services" });
  add("6E", "Import of goods (including supplies from SEZ)", hv((h) => (h === "cgst" || h === "sgst" ? 0 : g3("4a1_" + h) - bo(h, "IMP_G", "Capital Goods"))), { type: "Inputs" });
  add("6E", "", hv((h) => (h === "cgst" || h === "sgst" ? 0 : bo(h, "IMP_G", "Capital Goods"))), { type: "Capital Goods" });
  add("6F", "Import of services (excluding SEZ)", hv((h) => (h === "cgst" || h === "sgst" ? 0 : g3("4a2_" + h))));
  add("6G", "Input tax credit received from ISD", hv((h) => g3("4a4_" + h)));
  add("6H", "ITC reclaimed under the Act", hv((h) => adj("6H", h)));
  const sixRows = ["6B_Inputs", "6B_Capital Goods", "6B_Input Services", "6C_Inputs", "6C_Capital Goods", "6C_Input Services", "6D_Inputs", "6D_Capital Goods", "6D_Input Services", "6E_Inputs", "6E_Capital Goods", "6F", "6G", "6H"];
  add("6I", "Sub-total (B to H)", hv((h) => sixRows.reduce((a, k) => a + n(get(k)[h]), 0)), { bold: true });
  add("6J", "Difference (I - A2) - should be nil", hv((h) => n(get("6I")[h]) - n(get("6A2")[h])), { bold: true });
  add("6K", "Transition credit through TRAN-I", hv((h) => adj("6K", h)));
  add("6L", "Transition credit through TRAN-II", hv((h) => adj("6L", h)));
  add("6M", "Other ITC through ITC-01 / 02 / 02A", hv((h) => adj("6M", h)));
  add("6N", "Sub-total (K to M)", hv((h) => ["6K", "6L", "6M"].reduce((a, k) => a + n(get(k)[h]), 0)), { bold: true });
  add("6O", "Total ITC availed (I + N)", hv((h) => n(get("6I")[h]) + n(get("6N")[h])), { bold: true });
  const t7: [string, string][] = [["7A", "As per Rule 37"], ["7A1", "As per Rule 37A"], ["7A2", "As per Rule 38"], ["7B", "As per Rule 39"], ["7C", "As per Rule 42"], ["7D", "As per Rule 43"], ["7E", "As per section 17(5)"], ["7F", "Reversal of TRAN-I credit"], ["7G", "Reversal of TRAN-II credit"], ["7H", "Other reversals"]];
  for (const [k, l] of t7) add(k, l, hv((h) => adj(k, h)));
  add("7I", "Total ITC reversed (A to H)", hv((h) => t7.reduce((a, [k]) => a + n(get(k)[h]), 0)), { bold: true });
  add("7J", "Net ITC available for utilisation (6O - 7I)", hv((h) => n(get("6O")[h]) - n(get("7I")[h])), { bold: true });
  if (d._8a) add("8A", "ITC as per GSTR-2B (Table 3 Part A I)", hv((h) => n(d._8a![h])), { note: "Portal Table 8A file" });
  else add("8A", "ITC as per GSTR-2B (Table 3 Part A I)", hv((h) => { const o = adjRaw("8A_ovr", h); return !isBlank(o) ? n(o) : g2("b2b_" + h) + g2("cdnr_" + h); }), { note: "8A override, else 2B" });
  add("8B", "ITC as per 6(B) above", hv((h) => ["6B_Inputs", "6B_Capital Goods", "6B_Input Services"].reduce((a, k) => a + n(get(k)[h]), 0)));
  add("8C", "ITC of the FY availed in next FY (till 30-Nov)", hv((h) => { const o = adjRaw("8C_ovr", h); return !isBlank(o) ? n(o) : iSum(h, { nature: "DOM", claim: "NEXTFY" }); }));
  add("8D", "Difference [A - (B + C)]", hv((h) => n(get("8A")[h]) - (n(get("8B")[h]) + n(get("8C")[h]))), { bold: true });
  add("8E", "ITC available but not availed", hv((h) => adj("8E", h)));
  add("8F", "ITC available but ineligible", hv((h) => adj("8F", h)));
  add("8G", "IGST paid on import of goods (incl. SEZ)", hv((h) => { if (h === "cgst" || h === "sgst") return 0; const o = adjRaw("8G_ovr", h); return !isBlank(o) ? n(o) : g2("impg_" + h) + g2("impgsez_" + h); }));
  add("8H", "IGST credit availed on import of goods (6E)", hv((h) => n(get("6E_Inputs")[h]) + n(get("6E_Capital Goods")[h])));
  add("8H1", "IGST credit on imports availed in next FY", hv((h) => adj("8H1", h)));
  add("8I", "Difference [G - (H + H1)]", hv((h) => n(get("8G")[h]) - (n(get("8H")[h]) + n(get("8H1")[h]))), { bold: true });
  add("8J", "ITC available but not availed on imports (= I)", hv((h) => n(get("8I")[h])));
  add("8K", "Total ITC to be lapsed (E + F + J)", hv((h) => n(get("8E")[h]) + n(get("8F")[h]) + n(get("8J")[h])), { bold: true });

  const t9: T9Line[] = [];
  const t9row = (key: string, label: string, payable: number, cash: number, c: number, s: number, i: number, x: number) => {
    const total = cash + c + s + i + x;
    t9.push({ key, label, payable, cash, c, s, i, x, total, diff: payable - total });
  };
  t9row("9_igst", "Integrated tax", g3("pigst_payable"), g3("pigst_cash"), g3("pigst_itc_cgst"), g3("pigst_itc_sgst"), g3("pigst_itc_igst"), 0);
  t9row("9_cgst", "Central tax", g3("pcgst_payable"), g3("pcgst_cash"), g3("pcgst_itc_cgst"), 0, g3("pcgst_itc_igst"), 0);
  t9row("9_sgst", "State/UT tax", g3("psgst_payable"), g3("psgst_cash"), 0, g3("psgst_itc_sgst"), g3("psgst_itc_igst"), 0);
  t9row("9_cess", "Cess", g3("pcess_payable"), g3("pcess_cash"), 0, 0, 0, g3("pcess_itc_cess"));
  t9row("9_int", "Interest", g3("oth_interest"), g3("oth_interest"), 0, 0, 0, 0);
  t9row("9_lf", "Late fee", g3("oth_latefee"), g3("oth_latefee"), 0, 0, 0, 0);
  t9row("9_pen", "Penalty", adj("9_pen", "payable"), adj("9_pen", "paid_cash"), 0, 0, 0, 0);
  t9row("9_oth", "Other", adj("9_oth", "payable"), adj("9_oth", "paid_cash"), 0, 0, 0, 0);
  const T9 = Object.fromEntries(t9.map((r) => [r.key, r]));

  for (const [k, l] of [["10", "Supplies / tax declared through invoices / DN / amendments (+)"], ["11", "Supplies / tax reduced through amendments / CN (-)"], ["12", "Reversal of ITC of the FY in next FY"], ["13", "ITC of the FY availed in next FY"]] as const)
    add(k, l, V(k === "10" || k === "11" ? adj(k, "taxable") : null, adj(k, "cgst"), adj(k, "sgst"), adj(k, "igst"), adj(k, "cess")));
  const t14 = ([["14_igst", "Integrated tax"], ["14_cgst", "Central tax"], ["14_sgst", "State/UT tax"], ["14_cess", "Cess"], ["14_int", "Interest"]] as const).map(([k, l]) => ({ key: k, label: l, payable: adj(k, "payable"), paid: adj(k, "paid"), diff: adj(k, "payable") - adj(k, "paid") }));
  const T14 = Object.fromEntries(t14.map((r) => [r.key, r]));
  const t15 = ([["15A", "Total refund claimed"], ["15B", "Total refund sanctioned"], ["15C", "Total refund rejected"], ["15D", "Total refund pending"], ["15E", "Total demand of taxes"], ["15F", "Total taxes paid in respect of E"], ["15G", "Total demands pending out of E"]] as const)
    .map(([k, l]) => ({ key: k, label: l, vals: ["cgst", "sgst", "igst", "cess", "interest", "penalty", "latefee"].map((f) => adj(k, f)) }));
  for (const [k, l] of [["16A", "Supplies received from composition taxpayers"], ["16B", "Deemed supply under section 143"], ["16C", "Goods sent on approval basis but not returned"]] as const)
    add(k, l, V(adj(k, "taxable"), adj(k, "cgst"), adj(k, "sgst"), adj(k, "igst"), adj(k, "cess")));
  const hsnSum = (rows: ClientData["IN_HSN_Out"]) => V(rows.reduce((a, r) => a + n(r.taxable), 0), rows.reduce((a, r) => a + n(r.cgst), 0), rows.reduce((a, r) => a + n(r.sgst), 0), rows.reduce((a, r) => a + n(r.igst), 0), rows.reduce((a, r) => a + n(r.cess), 0));
  const hOut = (d.IN_HSN_Out || []).filter((r) => !isBlank(r.hsn)), hIn = (d.IN_HSN_In || []).filter((r) => !isBlank(r.hsn));
  add("17", "HSN summary of outward supplies - total", hsnSum(hOut), { bold: true });
  add("18", "HSN summary of inward supplies - total", hsnSum(hIn), { bold: true });
  const t19 = ([["19A", "Central tax"], ["19B", "State tax"]] as const).map(([k, l]) => ({ key: k, label: l, payable: adj(k, "payable"), paid: adj(k, "paid") }));

  // ---------------------------------------------------------------- GSTR-9C
  const c9: { key: string; label: string; vals: (number | string | null)[]; note?: string; bold?: boolean }[] = [];
  const C: Record<string, (number | string | null)[]> = {};
  const one = (key: string, label: string, val: number | string, bold = false, note?: string) => { const r = { key, label, vals: [val], bold, note }; c9.push(r); C[key] = r.vals; };
  const five = (key: string, label: string, vals: (number | string | null)[], bold = false, note?: string) => { const r = { key, label, vals, bold, note }; c9.push(r); C[key] = vals; };
  const cv1 = (k: string) => n(C[k][0]);
  one("5A", "Turnover as per audited financial statements", fin("rev_ops") + fin("add_supply") - fin("less_nonsupply") - fin("less_other_gstin"));
  const s5: [string, number, string][] = [["5B", 1, "Unbilled revenue at the beginning of FY (+)"], ["5C", 1, "Unadjusted advances at the end of FY (+)"], ["5D", 1, "Deemed supply under Schedule I (+)"], ["5E", -1, "Credit notes after FY-end reflected in annual return (-)"], ["5F", 1, "Trade discounts not permissible under GST (+)"], ["5G", -1, "Turnover April-June 2017 (-)"], ["5H", -1, "Unbilled revenue at the end of FY (-)"], ["5I", -1, "Unadjusted advances at the beginning of FY (-)"], ["5J", 1, "Credit notes not permissible under GST (+)"], ["5K", -1, "Supply of goods by SEZ units to DTA (-)"], ["5L", -1, "Turnover under composition scheme (-)"], ["5M", 0, "Adjustments under s.15 and rules (+/-)"], ["5N", 0, "Foreign exchange fluctuations (+/-)"], ["5O", 0, "Other adjustments (+/-)"]];
  for (const [k, s, l] of s5) one(k, l, s === -1 ? -fin(k) : fin(k));
  one("5P", "Annual turnover after adjustments", ["5A", ...s5.map((x) => x[0])].reduce((a, k) => a + cv1(k), 0), true);
  one("5Q", "Turnover as declared in GSTR-9 [5N + 10 - 11]", tx("5N") + tx("10") - tx("11"), true);
  one("5R", "Un-reconciled turnover (Q - P) [AT 1]", cv1("5Q") - cv1("5P"), true);
  for (const [k, r] of [["6A", "r6a"], ["6B", "r6b"], ["6C", "r6c"]]) one(k, `Reason ${k[1]}`, finT(r));
  one("7A", "Annual turnover after adjustments (5P)", cv1("5P"));
  one("7B", "Exempted, nil, non-GST, no-supply turnover", tx("5D") + tx("5E") + tx("5F") - tx("5H") + tx("5I") + tx("5J") - tx("5K"));
  one("7C", "Zero rated supplies without payment of tax", tx("5A") + tx("5B"));
  one("7D", "Supplies on which recipient pays (RCM)", tx("5C"));
  one("7D1", "Supplies on which ECO pays u/s 9(5)", tx("5C1"));
  one("7E", "Taxable turnover as per adjustments", cv1("7A") - cv1("7B") - cv1("7C") - cv1("7D") - cv1("7D1"), true);
  one("7F", "Taxable turnover as per liability in GSTR-9", tx("4N") - tx("4G") - tx("4G1") + tx("10") - tx("11"), true);
  one("7G", "Un-reconciled taxable turnover (F - E) [AT 2]", cv1("7F") - cv1("7E"), true);
  for (const [k, r] of [["8A", "r8a"], ["8B", "r8b"], ["8C", "r8c"]]) one(k, `Reason ${k[1]}`, finT(r));
  const flds: ("taxable" | Head)[] = ["taxable", "cgst", "sgst", "igst", "cess"];
  const rateRows: [string, string, number, boolean][] = [["9A", "5%", 5, false], ["9B", "5% (RC)", 5, true], ["9B-1", "6%", 6, false], ["9C", "12%", 12, false], ["9D", "12% (RC)", 12, true], ["9E", "18%", 18, false], ["9F", "18% (RC)", 18, true], ["9G", "28%", 28, false], ["9H", "28% (RC)", 28, true], ["9G-40", "40%", 40, false], ["9H-40", "40% (RC)", 40, true], ["9I", "3%", 3, false], ["9J", "0.25%", 0.25, false], ["9K", "0.10%", 0.1, false]];
  const rcN = ["RCM_URD", "RCM_REG", "IMP_S"];
  const t9rows: string[] = [];
  for (const [k, l, rate, rc] of rateRows) {
    five(k, l, flds.map((f) => (rc ? iSum(f, { rate, natures: rcN }) : sSum(B, f, { sign: "TAXLIAB", rate }))));
    t9rows.push(k);
  }
  five("9K-1", "Others", flds.map((f, j) => sSum(B, f, { sign: "TAXLIAB" }) + iSum(f, { natures: rcN }) - t9rows.reduce((a, k) => a + n(C[k][j]), 0)));
  five("9K-2", "Supplies where ECO pays tax u/s 9(5)", ["NA", ...(["cgst", "sgst", "igst", "cess"] as Head[]).map((h) => sSum(B, h, { sign: "ECO" }))]);
  for (const [k, l, tk] of [["9L", "Interest", "9_int"], ["9M", "Late fee", "9_lf"], ["9N", "Penalty", "9_pen"], ["9O", "Others", "9_oth"]]) five(k, l, [null, T9[tk].payable, null, null, null]);
  const t9all = [...t9rows, "9K-1", "9K-2", "9L", "9M", "9N", "9O"];
  five("9P", "Total amount to be paid as per tables above", [null, ...[1, 2, 3, 4].map((j) => t9all.reduce((a, k) => a + n(C[k][j]), 0))], true);
  const ex = T9["9_int"].payable + T9["9_lf"].payable + T9["9_pen"].payable + T9["9_oth"].payable + T14["14_int"].payable;
  five("9Q", "Total amount payable as declared in GSTR-9", [null, T9["9_cgst"].payable + T14["14_cgst"].payable + ex, T9["9_sgst"].payable + T14["14_sgst"].payable, T9["9_igst"].payable + T14["14_igst"].payable, T9["9_cess"].payable + T14["14_cess"].payable], true);
  five("9R", "Un-reconciled payment (Q - P) [PT 1]", [null, ...[1, 2, 3, 4].map((j) => n(C["9Q"][j]) - n(C["9P"][j]))], true);
  for (const [k, r] of [["10A", "r10a"], ["10B", "r10b"], ["10C", "r10c"]]) one(k, `Reason ${k[2]}`, finT(r));
  const t11 = ["t11_5", "t11_6", "t11_12", "t11_18", "t11_28", "t11_40", "t11_3", "t11_025", "t11_01", "t11_oth", "t11_eco", "t11_int", "t11_lf", "t11_pen", "t11_others"];
  const t11l = ["5%", "6%", "12%", "18%", "28%", "40%", "3%", "0.25%", "0.10%", "Others", "ECO u/s 9(5)", "Interest", "Late fee", "Penalty", "Others (specify)"];
  t11.forEach((k, i) => five("11_" + k, t11l[i], flds.map((f) => fin(k, f))));
  five("11T", "Total of Table 11", [null, ...[1, 2, 3, 4].map((j) => t11.reduce((a, k) => a + n(C["11_" + k][j]), 0))], true);
  one("12A", "ITC availed as per audited financial statements / books", fin("12A"));
  one("12B", "ITC booked in earlier FYs claimed in current FY (+)", fin("12B"));
  one("12C", "ITC booked in current FY to be claimed later (-)", fin("12C"));
  one("12D", "ITC as per AFS or books (A + B - C)", cv1("12A") + cv1("12B") - cv1("12C"), true);
  one("12E", "ITC claimed in GSTR-9 (Table 7J)", H4.reduce((a, h) => a + n(get("7J")[h]), 0), true);
  one("12F", "Un-reconciled ITC (E - D) [ITC 1]", cv1("12E") - cv1("12D"), true);
  for (const [k, r] of [["13A", "r13a"], ["13B", "r13b"], ["13C", "r13c"]]) one(k, `Reason ${k[2]}`, finT(r));
  const l14 = ["Purchases", "Freight / carriage", "Power and fuel", "Imported goods (incl. SEZ)", "Rent and insurance", "Goods lost, stolen, destroyed, written off, gifts, free samples", "Royalties", "Employees' cost", "Conveyance charges", "Bank charges", "Entertainment charges", "Stationery (incl. postage)", "Repair and maintenance", "Other miscellaneous expenses", "Capital goods", "Any other expense 1", "Any other expense 2"];
  l14.forEach((l, i) => { const k = "14" + String.fromCharCode(65 + i); five(k, l, [fin(k, "amount"), fin(k, "total_itc"), fin(k, "eligible_itc")]); });
  const e14 = l14.reduce((a, _, i) => a + n(C["14" + String.fromCharCode(65 + i)][2]), 0);
  five("14R", "Total eligible ITC availed", [null, null, e14], true);
  five("14S", "ITC claimed in GSTR-9", [null, null, cv1("12E")]);
  five("14T", "Un-reconciled ITC [ITC 2]", [null, null, e14 === 0 ? 0 : cv1("12E") - e14], true);
  for (const [k, r] of [["15A", "r15a"], ["15B", "r15b"], ["15C", "r15c"]]) one(k, `Reason ${k[2]}`, finT(r));
  for (const [k, l] of [["16_cgst", "Central tax"], ["16_sgst", "State/UT tax"], ["16_igst", "Integrated tax"], ["16_cess", "Cess"], ["16_int", "Interest"], ["16_pen", "Penalty"]]) one(k, l, fin(k));
  const pv: string[] = [];
  t11.slice(0, 11).forEach((k, i) => { five("PV_" + k, t11l[i], [...C["11_" + k]]); pv.push("PV_" + k); });
  five("PV_itc", "Input tax credit (Table 16)", [null, cv1("16_cgst"), cv1("16_sgst"), cv1("16_igst"), cv1("16_cess")]); pv.push("PV_itc");
  const s4 = (k: string) => fin(k, "cgst") + fin(k, "sgst") + fin(k, "igst") + fin(k, "cess");
  five("PV_int", "Interest", [null, s4("t11_int") + cv1("16_int"), null, null, null]); pv.push("PV_int");
  five("PV_lf", "Late fee", [null, s4("t11_lf"), null, null, null]); pv.push("PV_lf");
  five("PV_pen", "Penalty", [null, s4("t11_pen") + cv1("16_pen"), null, null, null]); pv.push("PV_pen");
  for (const [k, l] of [["pv_other_supp", "Other amount for supplies not in GSTR-9"], ["pv_refund", "Erroneous refund to be paid back"], ["pv_demand", "Outstanding demands to be settled"], ["pv_other", "Other (specify)"]]) { five("PV_" + k, l, flds.map((f) => fin(k, f))); pv.push("PV_" + k); }
  five("PVT", "Total additional liability (Pt. V)", [null, ...[1, 2, 3, 4].map((j) => pv.reduce((a, k) => a + n(C[k][j]), 0))], true);
  for (const [k, l] of [["17A", "Late fee - Integrated tax"], ["17B", "Late fee - Central tax"], ["17C", "Late fee - State/UT tax"]]) five(k, l, [fin(k, "payable"), fin(k, "paid")]);

  // ---------------------------------------------------------------- checks
  const T = (b: Block, j: number) => n(b.total[j]);
  const sumH = (k: string) => H4.reduce((a, h) => a + n(get(k)[h]), 0);
  const raw: [string, number, number, string][] = [
    ["Domestic taxable value: GSTR-1 vs 3B 3.1(a)", T(b1, 1), T(b1, 2), "Explain or report net difference in GSTR-9 4/10/11; pay via DRC-03 if under-declared."],
    ["Domestic taxable value: Books vs GSTR-1", T(b1, 0), T(b1, 1), "Missed invoices/CN in GSTR-1 - amend by 30-Nov or report in GSTR-9 Pt V."],
    ["Output tax (all heads): GSTR-1 vs 3B", [0, 1, 2, 3].reduce((a, k) => a + T(b2, k * 5 + 3), 0), 0, "Positive = tax short paid in 3B -> DRC-03 with interest."],
    ["Output tax (all heads): Books vs 3B", [0, 1, 2, 3].reduce((a, k) => a + T(b2, k * 5 + 4), 0), 0, "Positive = tax short paid as per books."],
    ["Zero rated: GSTR-1 vs 3B 3.1(b)", T(b3, 1), T(b3, 2), "Check export invoices, shipping bills and LUT."],
    ["Nil/exempt: GSTR-1 vs 3B 3.1(c)", T(b4, 1), T(b4, 2), "Reporting difference only; correct in GSTR-9 Table 5."],
    ["E-invoice value vs GSTR-1 (e-invoice-able)", T(b6, 0), T(b6, 1), "Missing IRNs or IRNs not in GSTR-1 - verify (ASMT-10 trigger)."],
    ["GSTR-9 6J (I - A2) all heads", sumH("6J"), 0, "Should be nil: check 6A1, 6H and 6B-6G split."],
    ["GSTR-9 8D (2B - (6B + 8C)) all heads", sumH("8D"), 0, "Negative = ITC over 2B (reverse/pay). Positive = explain in 8E/8F."],
    ["GSTR-9 8E + 8F vs 8D (when 8D positive)", Math.max(0, sumH("8D")), sumH("8E") + sumH("8F"), "Ideally 8E + 8F = 8D."],
    ["Imports 8I (G - H - H1)", sumH("8I"), 0, "Unavailed import IGST lapses (8J) - check BoE in ICEGATE."],
    ["Table 7I vs 3B 4B(1)+4B(2)", sumH("7I"), ["4b1", "4b2"].reduce((a, p) => a + HEADS.reduce((b, h) => b + g3(`${p}_${h}`), 0), 0), "Rule-wise break-up must add up to 3B reversals."],
    ["Blocked/ineligible ITC availed vs 4B(1) reversed", T(rb4, 3) + T(rb4, 4), T(rb4, 0), "Positive = blocked credit not reversed."],
    ["RCM: ITC taken vs RCM tax paid", T(rb3, 1), T(rb3, 0), "ITC cannot exceed RCM tax paid."],
    ["Table 9: tax payable vs paid (all heads)", t9.slice(0, 4).reduce((a, r) => a + r.payable, 0), t9.slice(0, 4).reduce((a, r) => a + r.total, 0), "Unpaid liability -> DRC-03."],
    ["Part II tax (4N) vs Table 9 payable (excl. RCM)", sumH("4N") - sumH("4G"), t9.slice(0, 4).reduce((a, r) => a + r.payable, 0) - sumH("4G"), "Liability declared vs paid during the year."],
    ["HSN outward total (Table 17) vs total turnover 5N", tx("17"), tx("5N"), "HSN summary should cover all outward supplies."],
    ["Interest short paid (R3)", T(rb31, 13), 0, "Pay via DRC-03 (interest)."],
    ["Late fee short paid (R3)", T(rb31, 15), 0, "Check auto-computed late fee in next 3B."],
    ["9C 5R: un-reconciled gross turnover (AT1)", cv1("5R"), 0, "Give reasons in Table 6."],
    ["9C 7G: un-reconciled taxable turnover (AT2)", cv1("7G"), 0, "Give reasons in Table 8; tax in Table 11 if short."],
    ["9C 9R: un-reconciled payment (PT1)", [1, 2, 3, 4].reduce((a, j) => a + n(C["9R"][j]), 0), 0, "Negative = books liability exceeds GSTR-9: reasons in Table 10; pay via Table 11."],
    ["9C 12F: un-reconciled ITC (ITC1)", cv1("12F"), 0, "Give reasons in Table 13; tax in Table 16 if excess."],
  ];
  const checks: Check[] = raw.map(([c, v1, v2, a], i) => ({ no: i + 1, check: c, v1, v2, diff: v1 - v2, status: flag(v1 - v2) as "OK" | "REVIEW", action: a }));

  // ---------------------------------------------------------------- DRC-03
  const inc = d.Review_DRC03?.include || {};
  const rx = d.Review_DRC03?.rcm_excess || {};
  const hIdx: Record<Head, number> = { igst: 0, cgst: 1, sgst: 2, cess: 3 };
  const rawD: [string, (h: Head) => number, string][] = [
    ["Output tax short in 3B vs GSTR-1 (annual, by head)", (h) => Math.max(0, T(b2, hIdx[h] * 5 + 3)), "R1 block 2"],
    ["Output tax short in 3B vs books (excess over GSTR-1 short)", (h) => Math.max(0, T(b2, hIdx[h] * 5 + 4) - Math.max(0, T(b2, hIdx[h] * 5 + 3))), "R1 block 2"],
    ["ITC availed in 3B over 2B (domestic, annual)", (h) => Math.max(0, T(rb1, hIdx[h] * 5 + 3)), "R2 block 1 - confirm no 8C / timing items first"],
    ["Blocked / ineligible ITC availed and not reversed", (h) => Math.max(0, iSum(h, { elig: "BLK_17_5", claimMonths: true }) + iSum(h, { elig: "INELIG_OTHER", claimMonths: true }) - g3("4b1_" + h)), "Books vs 3B 4B(1)"],
    ["RCM ITC taken in excess of RCM tax paid", (h) => n(rx[h]), "Entered manually if R2 block 3 flags"],
  ];
  const drc: DrcItem[] = rawD.map(([item, f, basis], i) => ({ no: i + 1, item, igst: f("igst"), cgst: f("cgst"), sgst: f("sgst"), cess: f("cess"), include: inc[String(i + 1)] || "N", basis }));
  const drcTotal = { igst: 0, cgst: 0, sgst: 0, cess: 0 } as Record<Head, number>;
  for (const it of drc) if (it.include === "Y") HEADS.forEach((h) => (drcTotal[h] += it[h]));
  const pd = parseDate(d.Review_DRC03?.payment_date);
  const days = pd === null ? 0 : Math.max(0, Math.round((pd - Date.UTC(FYSTART, 9, 1)) / DAY));
  const drcInterest = Object.fromEntries(HEADS.map((h) => [h, pd === null ? 0 : r0((drcTotal[h] * 0.18 * days) / 365)])) as Record<Head, number>;

  return {
    meta: {
      fyStart: FYSTART,
      gstr9: AATO > 20000000 ? "Mandatory (AATO above Rs. 2 crore)" : "Optional - exempt (AATO up to Rs. 2 crore)",
      gstr9c: AATO > 50000000 ? "Mandatory - self-certified (AATO above Rs. 5 crore)" : "Not required (AATO up to Rs. 5 crore)",
      dueDate: `${FYSTART + 1}-12-31`, cutoff: `${FYSTART + 1}-11-30`,
      formatNote: FY === "2024-25" ? "Per notified FY 2024-25 format (56th GSTC: 6A1/6A2, 8H1, 4G1/5C1, 9C Table 17)" : "FY 2025-26: structure assumed same as FY 2024-25 - verify against the notified form; 40% slab added",
    },
    r1, r2, r3,
    g9: { lines, t9, t14, t15, t19, hsnCount: { out: hOut.length, in: hIn.length } },
    g9c: { lines: c9 },
    checks, reviewCount: checks.filter((c) => c.status === "REVIEW").length, drc, drcTotal, drcInterest,
    idx: { g9: idx, g9c: C },
  };
}
