// Client data model: same layout as the skill's client_data.json (references/data_schema.md).
export const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"] as const;
export type Month = (typeof MONTHS)[number];
export type Head = "igst" | "cgst" | "sgst" | "cess";
export const HEADS: Head[] = ["igst", "cgst", "sgst", "cess"];
export const H4: Head[] = ["cgst", "sgst", "igst", "cess"]; // GSTR-9 column order

export interface Cover {
  client_name?: string; gstin?: string; legal_name?: string; trade_name?: string; state?: string;
  fy?: string; aato?: number; freq?: "Monthly" | "QRMP"; basis?: "Books" | "GSTR-1"; itc_src?: "Books" | "3B";
  tol?: number; audit?: "Yes" | "No"; prepared_by?: string; prep_date?: string;
}
export interface SalesRow {
  month: string; code: string; rate?: number | null; hsn?: string; ref?: string;
  taxable?: number; igst?: number; cgst?: number; sgst?: number; cess?: number; remarks?: string;
}
export interface ItcRow {
  month: string; nature: string; type: string; rate?: number | null; elig: string; claim: string;
  gstin?: string; name?: string; inv_no?: string; inv_date?: string;
  taxable?: number; igst?: number; cgst?: number; sgst?: number; cess?: number; in_2b?: string; remarks?: string;
}
export interface HsnRow {
  hsn: string; desc?: string; uqc?: string; qty?: number; taxable?: number; rate?: number;
  igst?: number; cgst?: number; sgst?: number; cess?: number; conc?: string;
}
export type MonthGrid = Partial<Record<Month, Record<string, number | string | null>>>;
export type Keyed = Record<string, Record<string, number | string | null> | number | string | null>;

export interface ClientData {
  cover: Cover;
  IN_Books_Sales: SalesRow[];
  IN_GSTR1: SalesRow[];
  IN_Books_ITC: ItcRow[];
  IN_HSN_Out: HsnRow[];
  IN_HSN_In: HsnRow[];
  IN_GSTR3B: MonthGrid;
  IN_GSTR2B: MonthGrid;
  IN_EInv_EWB: MonthGrid;
  IN_Adjustments: Keyed;
  IN_Financials: Keyed;
  R3_TaxPaid?: { due_override?: Partial<Record<Month, string>> };
  Review_DRC03?: { payment_date?: string; include?: Record<string, string>; rcm_excess?: Partial<Record<Head, number>> };
  /** web tool extras (ignored by the Excel template) */
  _twoB?: Partial<Record<Month, { gstin: string; name: string; inv_no: string; date: string; taxable: number; igst: number; cgst: number; sgst: number; cess: number; section: string; rcm: boolean; available: boolean }[]>>;
  /** GSTR-9 as shown on the portal (system drafted or filed PDF) */
  _portal9?: { kind: "system drafted" | "filed"; fy: string; rows: Record<string, { taxable?: number; cgst?: number; sgst?: number; igst?: number; cess?: number }>; t9: Record<string, { payable: number; cash: number; c: number; s: number; i: number; x: number }> };
  /** Portal Table 8A file (R9_8A): ITC considered for 8A and why documents were excluded */
  _8a?: { igst: number; cgst: number; sgst: number; cess: number; docs: number; excluded: { reason: string; count: number; tax: number }[]; nextFyPeriods: number; generated?: string };
  _notes?: { obs?: Record<number, string>; open?: string; auditAct?: string };
}

export function emptyData(): ClientData {
  return {
    cover: { fy: "2024-25", freq: "Monthly", basis: "Books", itc_src: "Books", tol: 100, audit: "Yes" },
    IN_Books_Sales: [], IN_GSTR1: [], IN_Books_ITC: [], IN_HSN_Out: [], IN_HSN_In: [],
    IN_GSTR3B: {}, IN_GSTR2B: {}, IN_EInv_EWB: {}, IN_Adjustments: {}, IN_Financials: {},
    R3_TaxPaid: { due_override: {} }, Review_DRC03: { include: {}, rcm_excess: {} },
  };
}

// Outward codes: code, description, GSTR-9 row, sign, bucket, e-invoice flag
export const OUT_CODES: [string, string, string, number, string, "Y" | "N"][] = [
  ["B2C", "Supplies to unregistered persons (B2CL + B2CS)", "4A", 1, "DOM", "N"],
  ["B2B", "Supplies to registered persons (B2B)", "4B", 1, "DOM", "Y"],
  ["EXP_WP", "Exports on payment of tax (other than SEZ)", "4C", 1, "ZR", "Y"],
  ["SEZ_WP", "Supplies to SEZ on payment of tax", "4D", 1, "ZR", "Y"],
  ["DEEMED", "Deemed exports", "4E", 1, "DOM", "Y"],
  ["ADV", "Advances: tax paid, invoice not issued (net)", "4F", 1, "DOM", "N"],
  ["ECO95_OP", "You are the ECO paying tax u/s 9(5)", "4G1", 1, "ECO", "N"],
  ["CN_TAX", "Credit notes on taxable supplies (enter positive)", "4I", -1, "DOM", "Y"],
  ["DN_TAX", "Debit notes on taxable supplies", "4J", 1, "DOM", "Y"],
  ["AMD_TAX_UP", "Amendments increasing taxable supplies", "4K", 1, "DOM", "N"],
  ["AMD_TAX_DN", "Amendments reducing taxable supplies (positive)", "4L", -1, "DOM", "N"],
  ["EXP_WOP", "Exports without payment of tax (LUT)", "5A", 1, "ZR", "Y"],
  ["SEZ_WOP", "Supplies to SEZ without payment of tax", "5B", 1, "ZR", "Y"],
  ["RCM_OUT", "Outward supplies where recipient pays (RCM)", "5C", 1, "RCMOUT", "N"],
  ["ECO95_SUP", "Supplies via ECO who pays u/s 9(5)", "5C1", 1, "ECOSUP", "N"],
  ["EXEMPT", "Exempted supplies", "5D", 1, "NT", "N"],
  ["NIL", "Nil-rated supplies", "5E", 1, "NT", "N"],
  ["NONGST", "Non-GST supplies", "5F", 1, "NG", "N"],
  ["CN_NT", "Credit notes on 5A-5F (positive)", "5H", -1, "NT", "N"],
  ["DN_NT", "Debit notes on 5A-5F", "5I", 1, "NT", "N"],
  ["AMD_NT_UP", "Amendments increasing non-taxable", "5J", 1, "NT", "N"],
  ["AMD_NT_DN", "Amendments reducing non-taxable (positive)", "5K", -1, "NT", "N"],
];
export const ITC_NATURES = ["DOM", "RCM_URD", "RCM_REG", "IMP_G", "IMP_S", "ISD"];
export const ITC_TYPES = ["Inputs", "Capital Goods", "Input Services"];
export const ELIG = ["ELIGIBLE", "BLK_17_5", "INELIG_OTHER"];
export const CLAIM = [...MONTHS, "NEXTFY", "NOTAVAILED", "LAPSED"];
