// Law / GST Council changes that affect the annual return, and the proper officer's
// view of each table (what is examined in scrutiny / audit and which notice follows).
// Each entry names its source. Entries marked verify:true are from GSTN advisories or
// amendments whose notification details should be confirmed before relying on them.
import { Result } from "./engine";
import { ClientData } from "./types";

export type Sev = "change" | "risk" | "deadline" | "info";
export interface LawAlert { id: string; title: string; text: string; tables: string[]; sev: Sev; fyFrom?: number; fyTo?: number; source: string; verify?: boolean }

export const LAW: LawAlert[] = [
  { id: "aato2cr", sev: "change", fyFrom: 2024, tables: ["cover"], title: "GSTR-9 optional up to Rs. 2 crore AATO", text: "Annual return in GSTR-9 is exempt for taxpayers with aggregate turnover up to Rs. 2 crore, from FY 2024-25 onwards (earlier given year by year).", source: "56th GST Council, Agenda 6(h), Annexure B" },
  { id: "6a1", sev: "change", fyFrom: 2024, tables: ["6A1", "6J"], title: "New Table 6A1 / 6A2 - prior-year ITC shown separately", text: "ITC of the preceding FY availed in this FY's 3B (Apr-Oct, filed by 30-Nov) goes in 6A1, including reclaims of non-rule 37/37A reversals. 6J now = 6I - 6A2 and should be nil.", source: "56th GSTC Agenda 6(h), Annexure C; GSTR-9 tool v2.1/v2.2" },
  { id: "6h", sev: "change", fyFrom: 2024, tables: ["6B", "6H", "7"], title: "Availed-reversed-reclaimed ITC: 6B once, 7 for reversal, 6H only for reclaim", text: "First availment stays in 6B, the reversal in Table 7 and only the reclaimed amount in 6H. Earlier-year rule 37/37A reclaims go in 6H, other earlier-year reclaims in 6A1.", source: "56th GSTC Agenda 6(h), para 4(1)(b); GSTR-9 instructions 6B/6H" },
  { id: "8b", sev: "change", fyFrom: 2024, tables: ["8B", "8D"], title: "8B now equals 6B only", text: "8B is auto-filled from 6B only (no longer 6B + 6H), so reclaimed ITC no longer distorts 8D.", source: "56th GSTC Agenda 6(h); GSTR-9 instruction 8B" },
  { id: "8h1", sev: "change", fyFrom: 2024, tables: ["8H1", "8I", "8J"], title: "New 8H1 - import IGST availed in next FY", text: "Import IGST of this FY taken in the next FY goes in 8H1 so that 8I/8J do not show it as lapsed.", source: "56th GSTC Agenda 6(h), para 4(1)(c)" },
  { id: "t7", sev: "change", fyFrom: 2024, tables: ["7"], title: "Table 7 break-up is mandatory again", text: "The option to report all reversals in 7H is withdrawn: report rule 37, 37A, 38, 39, 42, 43 and s.17(5) reversals in their own rows (7A to 7E).", source: "56th GSTC Agenda 6(h), Annexure A" },
  { id: "t1213", sev: "change", fyFrom: 2024, tables: ["12", "13"], title: "Tables 12 and 13 are mandatory", text: "Reversal of this FY's ITC in the next FY (12) and this FY's ITC availed in the next FY (13) must be reported.", source: "56th GSTC Agenda 6(h), Annexure A" },
  { id: "6e", sev: "change", fyFrom: 2024, tables: ["6E"], title: "6E import break-up relaxation withdrawn", text: "Import ITC must be split between inputs and capital goods in 6E.", source: "56th GSTC Agenda 6(h), Annexure A" },
  { id: "itcpay", sev: "change", fyFrom: 2024, tables: ["9", "14", "9C:PV"], title: "Additional liability may be paid from the credit ledger", text: "Tax declared as additional liability in GSTR-9 / 9C can be paid through the electronic credit ledger (s.49(4)) as well as cash; earlier instructions allowed cash only.", source: "56th GSTC Agenda 6(h), para 4(1)(d), 4(2)(b)" },
  { id: "t9net", sev: "change", fyFrom: 2024, tables: ["9"], title: "Table 9 payable is net of negative liability", text: "Tax payable in Table 9 is the net payable after the negative-liability ledger adjustment shown in 3B Table 6.1.", source: "GSTR-9 Offline Tool v2.2, Table 9 note" },
  { id: "9clf", sev: "change", fyFrom: 2024, tables: ["9C:17", "19"], title: "Late fee runs until both GSTR-9 and GSTR-9C are filed", text: "Late fee is computed from the GSTR-9 due date to the date the complete annual return (9 and, where required, 9C) is filed. 9C now has its own late-fee table.", source: "Circular 246/03/2025-GST; 56th GSTC Agenda 6(h), para 4(2)(c)" },
  { id: "eco95", sev: "change", fyFrom: 2023, tables: ["4G1", "5C1", "9C:9"], title: "ECO supplies u/s 9(5) reported separately", text: "4G1 (ECO pays tax), 5C1 (supplier through ECO) and 9C K-2 rows; 5N excludes 4G1.", source: "GSTR-9 tool v1.9; Notf. 26/2022-CT" },
  { id: "8a2b", sev: "info", fyFrom: 2023, tables: ["8A"], title: "8A is built from GSTR-2B, not 2A", text: "8A takes eligible documents from GSTR-2B of April to October of the next FY whose document date is within the FY. Reverse-charge, POS-in-supplier-state and s.16(4)-barred documents are excluded.", source: "GSTR-9 instruction 8A; portal Table 8A file notes" },
  { id: "relax", sev: "info", fyFrom: 2024, tables: ["5D", "5E", "5H", "15", "16", "18", "9C:5", "9C:14"], title: "Relaxations continued for FY 2024-25", text: "5D/5E may be combined; 5A-5F may be net of CN/DN/amendments; Tables 15, 16, 18 optional; 9C 5B-5N may be reported through 5O; 9C Table 14 optional.", source: "56th GSTC Agenda 6(h), Annexure A" },
  { id: "rates22", sev: "change", fyFrom: 2025, fyTo: 2025, tables: ["17", "9C:9"], title: "Rate rationalisation from 22-Sep-2025 (5% / 18% / 40%)", text: "Many HSNs changed rate mid-year. Table 17 and 9C Table 9 need HSN x rate rows split at 22-Sep-2025; check books rates for both periods.", source: "56th GST Council recommendations" },
  { id: "r31d", sev: "info", fyFrom: 2025, tables: ["4A", "4B", "17"], title: "Rule 31D - RSP-based value for pan masala / tobacco from 1-Feb-2026", text: "Only for goods notified under rule 31D: taxable value is the retail sale price less tax.", source: "Notification 20/2025-Central Tax" },
  { id: "16-4", sev: "deadline", tables: ["8C", "13", "6A1"], title: "ITC time limit - 30 November after the FY", text: "ITC of the FY can be availed only in returns filed up to 30 November of the next FY (s.16(4)). Later claims are time-barred.", source: "CGST Act s.16(4)" },
  { id: "2b", sev: "risk", tables: ["8A", "8D", "6B"], title: "ITC limited to what appears in GSTR-2B", text: "ITC is available only on documents furnished by suppliers (s.16(2)(aa), rule 36(4)). ITC in 3B above 2B is the first thing compared in scrutiny.", source: "CGST Act s.16(2)(aa); Rule 36(4)" },
  { id: "88d", sev: "risk", tables: ["8D", "6A"], title: "DRC-01C - ITC in 3B higher than GSTR-2B", text: "Where ITC availed exceeds ITC in 2B beyond the notified limit, the system issues DRC-01C; the taxpayer must pay or explain.", source: "Rule 88D" },
  { id: "88c", sev: "risk", tables: ["4", "9"], title: "DRC-01B - liability in GSTR-1 higher than 3B", text: "Where GSTR-1 liability exceeds 3B beyond the notified limit, DRC-01B is issued and GSTR-1 of the next period is blocked until explained or paid.", source: "Rule 88C" },
  { id: "int503", sev: "info", tables: ["9", "DRC03"], title: "Interest on ITC only when wrongly availed and utilised", text: "Interest on ineligible ITC is payable only if it was availed and utilised (s.50(3)); on late tax it is on the net cash portion (proviso to s.50(1)).", source: "CGST Act s.50(1), 50(3)" },
  { id: "ims", sev: "info", fyFrom: 2024, tables: ["8A", "6B"], title: "Invoice Management System (from October 2024)", text: "Accept / reject / pending actions in IMS decide what reaches GSTR-2B; credit notes carry 'ITC to be reduced'. Rejected or pending invoices are not in 2B and therefore not in 8A.", source: "GSTN IMS advisory", verify: true },
  { id: "einv30", sev: "risk", fyFrom: 2025, tables: ["4B", "einv"], title: "E-invoice: 30-day reporting limit for AATO >= Rs. 10 crore", text: "IRNs cannot be generated for invoices older than 30 days for taxpayers with AATO of Rs. 10 crore or more (from 1-Apr-2025). Unreported B2B invoices show as e-invoice gaps.", source: "GSTN e-invoice advisory", verify: true },
  { id: "isd", sev: "change", fyFrom: 2025, tables: ["6G"], title: "ISD mandatory for common input services (from 1-Apr-2025)", text: "Multi-GSTIN entities must distribute common input-service credit through ISD; cross-charge alone may be questioned.", source: "Finance Act 2024: s.2(61), s.20 CGST Act", verify: true },
  { id: "74a", sev: "deadline", fyFrom: 2024, tables: ["cover"], title: "Demand under s.74A for FY 2024-25 onwards", text: "Single section for demands: show-cause notice within 42 months of the annual-return due date, order within 12 months of the notice (extendable by 6 months).", source: "Finance (No. 2) Act 2024, s.74A CGST Act" },
  { id: "73-74", sev: "deadline", fyTo: 2023, tables: ["cover"], title: "Demand under s.73 / s.74", text: "Order within 3 years (s.73) or 5 years (s.74, fraud) of the annual-return due date; the notice at least 3 / 6 months before.", source: "CGST Act s.73(10), 74(10)" },
  { id: "3yr", sev: "deadline", tables: ["cover"], title: "Annual return cannot be filed 3 years after its due date", text: "Return filing is barred after three years from the due date (s.44(2) as amended); file well before the bar.", source: "Finance Act 2023, s.44(2) CGST Act; GSTN advisory", verify: true },
  { id: "lf9", sev: "info", tables: ["19", "9C:17"], title: "GSTR-9 late fee per day", text: "AATO up to Rs. 5 crore: Rs. 50/day, max 0.04% of turnover in the State; Rs. 5-20 crore: Rs. 100/day, max 0.04%; above Rs. 20 crore: Rs. 200/day, max 0.5% (CGST + SGST together).", source: "Notification 07/2023-Central Tax", verify: true },
];

// ---------------------------------------------------------------- officer's view per table
export interface Scrutiny { table: string; title: string; examines: string[]; notice: string; keep: string[] }
export const SCRUTINY: Scrutiny[] = [
  { table: "4", title: "Table 4 - taxable outward supplies", examines: ["GSTR-1 vs 3B liability month-wise (DRC-01B, rule 88C)", "E-invoice (IRN) and e-way bill values vs GSTR-1 B2B", "GSTR-7 TDS and GSTR-8 TCS values credited vs turnover declared", "Turnover in ITR / Form 26AS-AIS and audited accounts vs 5N"], notice: "ASMT-10 (s.61) then DRC-01 u/s 73/74 (FY up to 2023-24) or 74A (FY 2024-25 on), tax with interest u/s 50", keep: ["Month-wise GSTR-1 vs 3B reconciliation", "IRN / EWB reports", "Reasons for each difference (amendments, CN timing, advances)"] },
  { table: "4G", title: "4G - reverse charge inward supplies", examines: ["RCM tax paid (3.1(d)) vs RCM expense heads in P&L: legal, GTA, security, sponsorship, rent from unregistered, director fees, import of services", "RCM ITC (6C/6D/6F) not exceeding RCM tax paid in cash"], notice: "DRC-01 for unpaid RCM with interest; ITC on it allowed only after payment", keep: ["Ledger-wise RCM working", "Cash challans / 3B 6.1(B)"] },
  { table: "5", title: "Table 5 - exempt, nil, zero-rated, non-GST", examines: ["Exports and SEZ supplies vs shipping bills / LUT / SEZ endorsements", "Exempt supplies vs rule 42/43 reversal in 7C/7D", "Non-GST and 'no supply' items in books treated as supplies"], notice: "DRC-01 on exports without LUT or unsupported exemption; reversal under rule 42/43", keep: ["LUT, shipping bills, BRC/FIRC", "Exemption notification for each exempt item"] },
  { table: "6", title: "Table 6 - ITC availed", examines: ["6J difference (should be nil)", "6A1 prior-year ITC within the s.16(4) time limit", "Capital goods vs fixed-asset additions", "ISD credit (6G) vs ISD returns"], notice: "DRC-01 for excess ITC with interest u/s 50(3) if utilised; penalty u/s 73/74/74A", keep: ["3B 4A month-wise", "Purchase register with GSTR-2B match", "Fixed-asset register"] },
  { table: "7", title: "Table 7 - reversals", examines: ["Blocked credits u/s 17(5) in expense ledgers (vehicles, food, works contract, gifts)", "Rule 42/43 annual re-computation", "Rule 37 reversal for suppliers unpaid beyond 180 days; rule 37A where supplier did not file 3B"], notice: "DRC-01 for reversal with interest", keep: ["Rule 42/43 working", "Creditors ageing (rule 37)", "17(5) ledger review"] },
  { table: "8", title: "Table 8 - ITC vs GSTR-2B", examines: ["8D negative: ITC availed above 2B - DRC-01C (rule 88D) and demand", "8D positive: ITC not taken, explained in 8E/8F (lapses)", "Imports: 8G vs ICEGATE BoE IGST; 8H1 next-FY availment"], notice: "DRC-01C intimation, then DRC-01 for ITC not supported by 2B (s.16(2)(aa))", keep: ["Invoice-level 2B / 8A reconciliation", "Supplier confirmations for 2B gaps", "BoE copies"] },
  { table: "9", title: "Table 9 - tax paid", examines: ["Tax payable vs paid in cash and ITC (difference column)", "RCM tax paid in cash only", "Interest u/s 50 on delayed filing (system-computed interest in 3B 5.1)", "Late fee paid"], notice: "DRC-01 / recovery u/s 79 for unpaid tax and interest", keep: ["3B 6.1 month-wise", "Cash and credit ledger extracts"] },
  { table: "10", title: "Tables 10-14 - next-year declarations", examines: ["Supplies of the FY declared in Apr-Oct of next FY (10/11) with tax paid (14)", "ITC of the FY reversed / availed in next FY (12/13) within 30-Nov limit"], notice: "Interest on tax of Table 14 paid late; disallowance of 13 beyond the time limit", keep: ["Next-FY GSTR-1 amendments and 3B extracts"] },
  { table: "17", title: "Table 17 - HSN summary", examines: ["Rate applied for each HSN against the rate schedule (classification disputes)", "HSN total vs turnover", "FY 2025-26: rate change on 22-Sep-2025"], notice: "DRC-01 for short rate with interest", keep: ["Item master with HSN and rate", "Rate notifications relied on"] },
  { table: "9C:5", title: "9C Table 5 - turnover vs audited accounts", examines: ["Audited revenue vs GSTR-9 turnover (AT1)", "Other income that is a supply (scrap, asset sale, rent)", "Unbilled revenue and advances"], notice: "ASMT-10 / audit u/s 65; DRC-01 on unexplained turnover", keep: ["Audited financials", "Reconciliation with reasons (Table 6)"] },
  { table: "9C:9", title: "9C Table 9 - rate-wise liability", examines: ["Rate-wise tax per books vs tax paid (PT1)", "Mixed-rate items and rate changes"], notice: "Additional liability through DRC-03 / Pt V, else DRC-01", keep: ["Rate-wise sales summary from books"] },
  { table: "9C:12", title: "9C Table 12 - ITC per books vs GSTR-9", examines: ["ITC per books (GST input ledgers) vs 7J (ITC1)", "ITC of earlier / later years (12B/12C)"], notice: "Tax on unreconciled ITC in Table 16 / DRC-01", keep: ["GST input ledgers", "Year-wise ITC working"] },
];

export const fyStart = (fy?: string) => parseInt((fy || "2024-25").slice(0, 4), 10);
const addMonths = (iso: string, m: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };

export interface ActiveAlert extends LawAlert { detail?: string }
/** Alerts that apply to this FY, with dates and data-driven detail filled in. */
export function activeAlerts(d: ClientData, res: Result): ActiveAlert[] {
  const y = fyStart(d.cover.fy);
  const due = res.meta.dueDate;
  const aato = Number(d.cover.aato) || 0;
  const out: ActiveAlert[] = [];
  for (const a of LAW) {
    if (a.fyFrom !== undefined && y < a.fyFrom) continue;
    if (a.fyTo !== undefined && y > a.fyTo) continue;
    let detail: string | undefined;
    if (a.id === "74a") detail = `For FY ${d.cover.fy}: notice by ${addMonths(due, 42)}; order within 12 months of the notice.`;
    if (a.id === "73-74") detail = `Order deadline s.73: ${addMonths(due, 36)}; s.74: ${addMonths(due, 60)}.`;
    if (a.id === "3yr") detail = `GSTR-9 for FY ${d.cover.fy} is barred after ${addMonths(due, 36)}.`;
    if (a.id === "16-4") detail = `For FY ${d.cover.fy}: 30-Nov-${y + 1}.`;
    if (a.id === "einv30" && aato && aato < 100000000) continue;
    if (a.id === "aato2cr" && aato > 20000000) continue;
    if (a.id === "r31d" && !/2106|240[1-4]/.test(JSON.stringify(d.IN_HSN_Out.map((h) => h.hsn)))) continue;
    out.push({ ...a, detail });
  }
  return out;
}
export const alertsForTable = (alerts: ActiveAlert[], keys: string[]) => alerts.filter((a) => a.tables.some((t) => keys.includes(t)));

// ---------------------------------------------------------------- exposure by table (from the computed result)
export interface Exposure { table: string; label: string; amount: number; level: "high" | "medium" | "ok"; note: string }
export function exposures(d: ClientData, res: Result): Exposure[] {
  const tol = Number(d.cover.tol ?? 100) || 100;
  const g = res.idx.g9, c = res.idx.g9c;
  const tax = (k: string) => (g[k] ? (["cgst", "sgst", "igst", "cess"] as const).reduce((a, h) => a + (Number(g[k].v[h]) || 0), 0) : 0);
  const n = (x: unknown) => (typeof x === "number" ? x : 0);
  const b2 = res.r1[1];
  const r1short = [0, 1, 2, 3].reduce((a, k) => a + Math.max(0, n(b2.total[k * 5 + 3])), 0);
  const bookshort = [0, 1, 2, 3].reduce((a, k) => a + Math.max(0, n(b2.total[k * 5 + 4])), 0);
  const lvl = (amt: number, hi = 100000): Exposure["level"] => (Math.abs(amt) <= tol ? "ok" : Math.abs(amt) >= hi ? "high" : "medium");
  const out: Exposure[] = [];
  out.push({ table: "4", label: "Output tax short in 3B vs GSTR-1", amount: r1short, level: lvl(r1short), note: "DRC-01B if above the notified limit; DRC-03 with interest" });
  out.push({ table: "4", label: "Output tax short in 3B vs books", amount: bookshort, level: lvl(bookshort), note: "Officer compares books / ITR turnover" });
  const einvGap = n(res.r1[5].total[2]);
  if (n(res.r1[5].total[1])) out.push({ table: "4", label: "GSTR-1 e-invoice-able value - IRN value", amount: einvGap, level: lvl(einvGap, 1000000), note: "Invoices without IRN / IRNs not in GSTR-1" });
  const tds = (["igst", "cgst", "sgst"] as const).reduce((a, h) => a + MONTHS_SUM(d.IN_EInv_EWB, `tds_${h}`), 0);
  const tdsVal = MONTHS_SUM(d.IN_EInv_EWB, "tds_value");
  if (tdsVal) { const b2b = n(g["4B"]?.v.taxable); out.push({ table: "4", label: "GSTR-7 TDS value not covered by 4B (B2B) turnover", amount: Math.max(0, tdsVal - b2b), level: lvl(Math.max(0, tdsVal - b2b), 1000000), note: `TDS deducted ${Math.round(tds)} on value ${Math.round(tdsVal)} - officer checks the deductee turnover` }); }
  const rcmGap = n(res.r2[2].total[2]);
  out.push({ table: "4G", label: "RCM ITC taken above RCM tax paid", amount: Math.max(0, rcmGap), level: lvl(Math.max(0, rcmGap)), note: "ITC on RCM only after cash payment" });
  out.push({ table: "6", label: "6J difference (6I - 6A2)", amount: tax("6J"), level: lvl(tax("6J")), note: "Should be nil" });
  const blk = n(res.r2[3].total[5]);
  out.push({ table: "7", label: "Blocked / ineligible ITC availed and not reversed", amount: Math.max(0, blk), level: lvl(Math.max(0, blk)), note: "s.17(5) / s.16(4) / POS" });
  out.push({ table: "8", label: "ITC availed above GSTR-2B (8D negative)", amount: Math.max(0, -tax("8D")), level: lvl(Math.max(0, -tax("8D"))), note: "DRC-01C / demand u/s 73-74A" });
  out.push({ table: "8", label: "Import IGST not availed (8I)", amount: tax("8I"), level: lvl(tax("8I"), 1000000), note: "Lapses unless 8H1 next-FY availment" });
  const t9 = res.g9.t9.slice(0, 4).reduce((a, r) => a + r.diff, 0);
  out.push({ table: "9", label: "Table 9 tax payable not paid", amount: Math.max(0, t9), level: lvl(Math.max(0, t9)), note: "Recovery with interest" });
  out.push({ table: "9", label: "Interest short paid on late 3B", amount: n(res.r3[0].total[13]), level: lvl(n(res.r3[0].total[13]), 50000), note: "s.50 on net cash tax" });
  if (n(g["17"].v.taxable)) out.push({ table: "17", label: "HSN total - turnover (5N)", amount: n(g["17"].v.taxable) - n(g["5N"].v.taxable), level: lvl(n(g["17"].v.taxable) - n(g["5N"].v.taxable), 1000000), note: "Rate classification is checked against HSN" });
  if (n(c["5A"]?.[0])) out.push({ table: "9C:5", label: "Unreconciled turnover (AT1)", amount: n(c["5R"][0]), level: lvl(n(c["5R"][0]), 1000000), note: "Reasons needed in 9C Table 6" });
  const pt1 = [1, 2, 3, 4].reduce((a, j) => a + n(c["9R"][j]), 0);
  out.push({ table: "9C:9", label: "Unreconciled payment (PT1, negative = short)", amount: pt1, level: lvl(Math.min(0, pt1)), note: "Pay through Pt V / DRC-03" });
  if (n(c["12A"]?.[0])) out.push({ table: "9C:12", label: "Unreconciled ITC (ITC1)", amount: n(c["12F"][0]), level: lvl(Math.max(0, n(c["12F"][0]))), note: "Positive = ITC in GSTR-9 above books" });
  if (d._portal9) for (const p of portalDiffs(d, res)) out.push(p);
  return out;
}
function MONTHS_SUM(g: ClientData["IN_EInv_EWB"], key: string) { return Object.values(g || {}).reduce((a, r) => a + (Number((r || {})[key]) || 0), 0); }

/** Differences between the portal's GSTR-9 (system drafted or filed) and the working. */
export function portalDiffs(d: ClientData, res: Result): Exposure[] {
  const p = d._portal9;
  if (!p) return [];
  const tol = Number(d.cover.tol ?? 100) || 100;
  const out: Exposure[] = [];
  const g = res.idx.g9;
  for (const [k, v] of Object.entries(p.rows)) {
    const w = g[k];
    if (!w) continue;
    const pt = (v.cgst || 0) + (v.sgst || 0) + (v.igst || 0) + (v.cess || 0);
    const wt = (["cgst", "sgst", "igst", "cess"] as const).reduce((a, f) => a + (Number(w.v[f]) || 0), 0);
    const dTax = wt - pt, dVal = v.taxable === undefined ? 0 : (Number(w.v.taxable) || 0) - v.taxable;
    if (Math.abs(dTax) <= tol && Math.abs(dVal) <= tol) continue;
    out.push({ table: k.replace(/^(\d+).*/, "$1"), label: `Portal ${p.kind} ${k.replace("_", " ")} vs working (tax)`, amount: dTax, level: Math.abs(dTax) > 100000 || Math.abs(dVal) > 1000000 ? "high" : "medium", note: `Portal: value ${Math.round(v.taxable || 0)}, tax ${Math.round(pt)} / working: value ${Math.round(Number(w.v.taxable) || 0)}, tax ${Math.round(wt)}` });
  }
  for (const [k, v] of Object.entries(p.t9)) {
    const w = res.g9.t9.find((r) => r.key === k);
    if (w && Math.abs(w.payable - v.payable) > tol) out.push({ table: "9", label: `Portal ${p.kind} Table 9 ${w.label} payable vs working`, amount: w.payable - v.payable, level: Math.abs(w.payable - v.payable) > 100000 ? "high" : "medium", note: `Portal ${Math.round(v.payable)} / working ${Math.round(w.payable)}` });
  }
  return out;
}
