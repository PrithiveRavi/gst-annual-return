// Accounting registers (Tally / Busy / ERP columnar exports): Sales, Purchase, Debit Note, Credit Note,
// Sales / Purchase Return, Journal, Advance Receipt. Each ledger column is classified from its name:
// tax (Input/Output CGST/SGST/IGST/Cess @ rate), value (Sales / Purchase / expense / asset ledgers) or ignored
// (Gross Total, Round Off, TDS). Each voucher becomes one row per value ledger with its share of the tax.
// Debit / credit notes are put on the sales or purchase side per voucher, from the ledgers it uses.
import { CellVal, colLet, excelDate, readXlsx } from "./xlsx";
import { periodOf } from "./importers";
import { ItcRow, Month, SalesRow } from "./types";

export type RegType = "sales" | "purchase" | "debit_note" | "credit_note" | "sales_return" | "purchase_return" | "journal" | "advance";
export const REG_LABEL: Record<RegType, string> = {
  sales: "Sales register", purchase: "Purchase register", debit_note: "Debit note register", credit_note: "Credit note register",
  sales_return: "Sales return register", purchase_return: "Purchase return register", journal: "Journal register (GST)", advance: "Advance receipt register",
};
type Head = "igst" | "cgst" | "sgst" | "cess";
interface ColInfo { j: number; name: string; kind: "tax" | "value" | "ignore"; head?: Head; dir?: "in" | "out" | "rcm"; rate?: number; sale?: boolean; capital?: boolean; service?: boolean; blocked?: boolean; exempt?: boolean; export?: boolean }

export function registerTypeFrom(title: string, filename: string): RegType | null {
  const t = `${title} ${filename}`.toLowerCase();
  if (/debit ?note/.test(t)) return "debit_note";
  if (/credit ?note/.test(t)) return "credit_note";
  if (/sales? ?return/.test(t)) return "sales_return";
  if (/purchase ?return/.test(t)) return "purchase_return";
  if (/advance/.test(t)) return "advance";
  if (/journal/.test(t)) return "journal";
  if (/purchase/.test(t)) return "purchase";
  if (/sales?\b|sale register/.test(t)) return "sales";
  return null;
}

const rateIn = (s: string) => { const m = /@\s*([\d.]+)|([\d.]+)\s*%/.exec(s); const v = m ? parseFloat(m[1] || m[2]) : NaN; return isFinite(v) ? v : undefined; };
export function classify(name: string, j: number): ColInfo {
  const n = name.replace(/_x000D_|\s+/g, " ").trim(), l = n.toLowerCase();
  if (!l || /^(gross total|total|round ?off|rounding|grand total|tds|tcs on|less ?:? ?tds|narration)/.test(l) || /\btds\b/.test(l)) return { j, name: n, kind: "ignore" };
  const hm = /\b(igst|cgst|sgst|utgst|cess)\b/.exec(l) || /(igst|cgst|sgst|utgst)/.exec(l);
  const isTaxLedger = hm && (/^(input|output|in put|out put|rcm|gst|igst|cgst|sgst|utgst|cess)\b/.test(l) || /\b(input|output|payable|receivable|rcm|reverse)\b/.test(l) || /^(i|c|s|ut)gst/.test(l));
  if (hm && isTaxLedger && !/\b(sales?|purchases?)\b/.test(l)) {
    const head = (hm[1] === "utgst" ? "sgst" : hm[1]) as Head;
    const dir = /rcm|reverse/.test(l) ? "rcm" : /output|payable/.test(l) ? "out" : /input|receivable/.test(l) ? "in" : undefined;
    return { j, name: n, kind: "tax", head, dir, rate: rateIn(l) };
  }
  if (/^cess\b/.test(l)) return { j, name: n, kind: "tax", head: "cess", rate: rateIn(l) };
  return {
    j, name: n, kind: "value", rate: rateIn(l), sale: /\bsales?\b|\bsale\b|income|export|turnover|service charges? received|revenue/.test(l) && !/promotion/.test(l),
    capital: /furniture|fitting|computer|laptop|\btab\b|car\b|cars\b|vehicle|machinery|machine\b|equipment|air ?condition|plant|fixed asset|building|mobile|printer|electrical installation/.test(l),
    blocked: /\bcars?\b|motor ?vehicle|vehicle|food|beverage|catering|club|gift|staff welfare|health insurance|life insurance|beauty|membership/.test(l),
    service: /charges|expense|courier|telephone|internet|transport|freight|fright|security|repair|maint|advertis|bank|insurance|forex|travel|hotel|rent|professional|legal|audit|consult|commission|software|service|promotion|printing|hire/.test(l),
    exempt: /exempt|nil ?rated|non ?gst/.test(l), export: /export|lut|sez/.test(l),
  };
}

export interface RegisterParse {
  type: RegType; title: string; period: string; headerRow: number; columns: ColInfo[];
  sales: SalesRow[]; itc: ItcRow[]; vouchers: number; missingDates: number; noGstin: number;
  check17_5: { ledger: string; tax: number }[]; grand: { expected: number; read: number } | null; warnings: string[];
}

const num = (x: CellVal) => (typeof x === "number" ? x : x === null || x === "" ? 0 : Number(String(x).replace(/[₹,\s]/g, "").replace(/^\((.*)\)$/, "-$1")) || 0);
const clean = (x: CellVal) => String(x ?? "").replace(/_x000D_|[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();
const STD = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
const nearest = (r: number) => STD.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a), 0);

/** Find a columnar register in the workbook; returns null when the layout is not a voucher register. */
export function parseRegister(bytes: Uint8Array, filename: string, fy: string, opts: { type?: RegType; defaultMonth?: Month } = {}): RegisterParse | null {
  const book = readXlsx(bytes);
  for (const sh of book.sheets) {
    let maxCol = 0;
    for (const k of sh.cells.keys()) maxCol = Math.max(maxCol, [...k.replace(/\d+/g, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0));
    const cell = (r: number, c: number) => sh.cells.get(colLet(c + 1) + r) ?? null;
    // header row: has Date + Particulars/Party + Voucher No (Tally) or Invoice No + some amount columns
    let hr = 0;
    for (let r = 1; r <= Math.min(sh.maxRow, 25) && !hr; r++) {
      const row = [...Array(maxCol)].map((_, c) => clean(cell(r, c)).toLowerCase());
      if (row.some((x) => /^date$|voucher date|invoice date/.test(x)) && row.some((x) => /particulars|party|supplier|buyer|customer|ledger/.test(x)) && row.some((x) => /vo?u?ch(er)? ?no|invoice no|bill no|doc(ument)? no/.test(x))) hr = r;
    }
    if (!hr) continue;
    const headers = [...Array(maxCol)].map((_, c) => clean(cell(hr, c)));
    const titleText = [...Array(hr - 1)].map((_, r) => clean(cell(r + 1, 0))).join(" ");
    const type = opts.type || registerTypeFrom(titleText, "") || registerTypeFrom(sh.name, "") || registerTypeFrom("", filename) || "sales";
    const period = (/(\d{1,2}-[A-Za-z]{3}-\d{2,4}\s*to\s*\d{1,2}-[A-Za-z]{3}-\d{2,4})/.exec(titleText) || [])[1] || "";
    const find = (re: RegExp) => headers.findIndex((h) => re.test(h.toLowerCase()));
    const cDate = find(/^date$|voucher date|invoice date/), cParty = find(/particulars|party|supplier|buyer|customer/), cVt = find(/voucher type|vch type/), cNo = find(/vo?u?ch(er)? ?no|invoice no|bill no|doc(ument)? no/), cG = find(/gstin|gst no/);
    const cSupInv = find(/supplier invoice|ref(erence)? no|original invoice/);
    const fixed = new Set([cDate, cParty, cVt, cNo, cG, cSupInv, find(/^narration$/), find(/^buyer$|^supplier$|^party name$/)].filter((x) => x >= 0));
    const columns = headers.map((h, j) => (fixed.has(j) ? { j, name: h, kind: "ignore" as const } : classify(h, j))).filter((c) => c.name);
    const taxCols = columns.filter((c) => c.kind === "tax"), valCols = columns.filter((c) => c.kind === "value");
    if (!valCols.length && !taxCols.length) continue;
    const out: RegisterParse = { type, title: titleText, period, headerRow: hr, columns, sales: [], itc: [], vouchers: 0, missingDates: 0, noGstin: 0, check17_5: [], grand: null, warnings: [] };
    const blocked = new Map<string, number>();
    let readTotal = 0;
    // dates: Tally prints a date on every voucher; Educational mode replaces most of them with the word "Educational".
    // A missing date is filled only from the vouchers around it: same month before and after = certain, else the previous month (uncertain).
    const known: (ReturnType<typeof periodOf>)[] = [];
    let educational = false;
    for (let r = hr + 1; r <= sh.maxRow; r++) { const v = cell(r, cDate); if (/educational/i.test(String(v ?? ""))) educational = true; known[r] = periodOf(v); }
    const fillMonth = (r: number): { month: Month | null; certain: boolean; fyOk: boolean } => {
      if (known[r]) return { month: known[r]!.month, certain: true, fyOk: known[r]!.fy === fy };
      let a = r - 1, b = r + 1;
      while (a > hr && !known[a]) a--;
      while (b <= sh.maxRow && !known[b]) b++;
      const pa = a > hr ? known[a] : null, pb = b <= sh.maxRow ? known[b] : null;
      if (pa && pb && pa.month === pb.month && pa.fy === pb.fy) return { month: pa.month, certain: true, fyOk: pa.fy === fy };
      const p = pa || pb;
      return { month: p ? p.month : opts.defaultMonth || "Mar", certain: false, fyOk: !p || p.fy === fy };
    };
    let uncertain = 0;
    // GSTIN missing on a voucher but present on another voucher of the same party: take it from there
    const partyKey = (r: number) => clean(cell(r, cParty)).toUpperCase().replace(/[.,]+$/, "");
    const partyGstin = new Map<string, Set<string>>();
    for (let r = hr + 1; r <= sh.maxRow; r++) { const g = clean(cell(r, cG)).toUpperCase(); if (/^[0-9]{2}[A-Z0-9]{13}$/.test(g)) { const k = partyKey(r); if (!partyGstin.has(k)) partyGstin.set(k, new Set()); partyGstin.get(k)!.add(g); } }
    let filledGstin = 0;
    const b2cParties = new Map<string, number>();
    for (let r = hr + 1; r <= sh.maxRow; r++) {
      const party = clean(cell(r, cParty));
      if (/^grand total$|^total$/i.test(party) || /^grand total$/i.test(clean(cell(r, 0)))) {
        const gt = headers.findIndex((h) => /^gross total$/i.test(h));
        if (gt >= 0) out.grand = { expected: num(cell(r, gt)), read: 0 };
        continue;
      }
      const vals = valCols.map((c) => ({ c, v: num(cell(r, c.j)) })).filter((x) => x.v);
      const taxes = taxCols.map((c) => ({ c, v: num(cell(r, c.j)) })).filter((x) => x.v);
      if (!vals.length && !taxes.length) continue;
      out.vouchers++;
      const fm = fillMonth(r);
      if (!fm.fyOk) continue; // another FY
      const month = fm.month as Month;
      if (!known[r]) { out.missingDates++; if (!fm.certain) uncertain++; }
      const mNote = !known[r] && !fm.certain ? " | month uncertain (no date)" : "";
      let gstin = clean(cell(r, cG)).toUpperCase(), gNote = "";
      if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) {
        const known = partyGstin.get(partyKey(r));
        if (known && known.size === 1) { gstin = [...known][0]; filledGstin++; gNote = " | GSTIN taken from the same party's other vouchers"; }
        else if (cG >= 0) out.noGstin++;
      }
      const vno = clean(cell(r, cNo)), vt = clean(cell(r, cVt));
      // side of this voucher
      const outTax = taxes.some((t) => t.c.dir === "out"), inTax = taxes.some((t) => t.c.dir === "in" || t.c.dir === "rcm"), saleVal = vals.some((x) => x.c.sale);
      const side: "sales" | "purchase" = outTax || (saleVal && !inTax) ? "sales" : inTax || vals.some((x) => !x.c.sale) ? "purchase" : type === "sales" || type === "credit_note" || type === "sales_return" || type === "advance" ? "sales" : "purchase";
      const rcm = taxes.some((t) => t.c.dir === "rcm");
      // allocate tax to value ledgers: same rate first (CGST/SGST at half rate), then proportionally
      const alloc = vals.map((x) => ({ ...x, tax: { igst: 0, cgst: 0, sgst: 0, cess: 0 } as Record<Head, number> }));
      const matchRate = (t: ColInfo, x: ColInfo) => x.rate !== undefined && t.rate !== undefined && (t.head === "igst" ? Math.abs(x.rate - t.rate) < 0.01 : Math.abs(x.rate - 2 * t.rate) < 0.01);
      for (const t of taxes) {
        let targets = alloc.filter((a) => matchRate(t.c, a.c));
        if (!targets.length) targets = alloc.filter((a) => a.c.rate === undefined);
        if (!targets.length) targets = alloc;
        const base = targets.reduce((s, a) => s + Math.abs(a.v), 0) || 1;
        if (!targets.length) { // tax with no value ledger (e.g. tax-only adjustment)
          alloc.push({ c: { j: -1, name: "Tax only", kind: "value" }, v: 0, tax: { igst: 0, cgst: 0, sgst: 0, cess: 0 } });
          alloc[alloc.length - 1].tax[t.c.head!] += t.v;
          continue;
        }
        for (const a of targets) a.tax[t.c.head!] += (t.v * Math.abs(a.v)) / base;
      }
      for (const a of alloc) {
        const tax = a.tax.igst + a.tax.cgst + a.tax.sgst + a.tax.cess;
        readTotal += a.v + tax;
        const rate = a.c.rate !== undefined ? a.c.rate : a.v ? nearest((Math.abs(a.tax.igst + a.tax.cgst + a.tax.sgst) / Math.abs(a.v)) * 100) : 0;
        const absv = { taxable: Math.abs(a.v), igst: Math.abs(a.tax.igst), cgst: Math.abs(a.tax.cgst), sgst: Math.abs(a.tax.sgst), cess: Math.abs(a.tax.cess) };
        const neg = a.v < 0 || tax < 0;
        const tag = `${REG_LABEL[type]} | ${a.c.name}`;
        if (side === "sales") {
          const taxed = tax !== 0 || rate > 0;
          const b2b = /^[0-9]{2}[A-Z0-9]{13}$/.test(gstin);
          let code: string;
          if (type === "credit_note" || type === "sales_return") code = neg ? (taxed ? "DN_TAX" : "DN_NT") : taxed ? "CN_TAX" : "CN_NT";
          else if (type === "debit_note") code = neg ? (taxed ? "CN_TAX" : "CN_NT") : taxed ? "DN_TAX" : "DN_NT";
          else if (type === "advance") code = "ADV";
          else if (neg) code = taxed ? "CN_TAX" : "CN_NT";
          else if (a.c.export) code = a.tax.igst ? "EXP_WP" : "EXP_WOP";
          else if (!taxed) code = a.c.exempt ? (/non ?gst/i.test(a.c.name) ? "NONGST" : "EXEMPT") : "NIL";
          else code = b2b ? "B2B" : "B2C";
          out.sales.push({ month, code, rate, ref: vno, taxable: absv.taxable, igst: absv.igst, cgst: absv.cgst, sgst: absv.sgst, cess: absv.cess, remarks: `${tag}${vt ? " | " + vt : ""}${party ? " | " + party : ""}${mNote}${gNote}` });
          if (code === "B2C") b2cParties.set(party, (b2cParties.get(party) || 0) + absv.taxable);
        } else {
          // purchase side: purchase / journal / credit note received = +ITC; debit note / purchase return = -ITC
          const sign = type === "debit_note" || type === "purchase_return" ? -1 : 1;
          const s = (neg ? -1 : 1) * sign;
          const blockedLedger = !!a.c.blocked;
          if (blockedLedger && tax) blocked.set(a.c.name, (blocked.get(a.c.name) || 0) + s * tax);
          const nature = rcm ? (/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin) ? "RCM_REG" : "RCM_URD") : /import|bill of entry|\bboe\b|customs/i.test(a.c.name) ? "IMP_G" : "DOM";
          out.itc.push({
            month, nature, type: a.c.capital ? "Capital Goods" : a.c.service ? "Input Services" : "Inputs", rate, elig: /\bcars?\b|motor ?vehicle|vehicle/i.test(a.c.name) ? "BLK_17_5" : "ELIGIBLE", claim: month,
            gstin, name: party, inv_no: vno, taxable: s * absv.taxable, igst: s * absv.igst, cgst: s * absv.cgst, sgst: s * absv.sgst, cess: s * absv.cess,
            remarks: `${tag}${vt ? " | " + vt : ""}${blockedLedger ? " | check s.17(5)" : ""}${mNote}${gNote}`,
          });
        }
      }
    }
    if (out.grand) { out.grand.read = readTotal; const ign = columns.filter((c) => c.kind === "ignore" && /round ?off|tds/i.test(c.name)); if (Math.abs(out.grand.expected - readTotal) > 1 && !ign.length) out.warnings.push(`Read total ${readTotal.toFixed(2)} differs from the register's Grand Total ${out.grand.expected.toFixed(2)}.`); }
    if (out.missingDates) out.warnings.unshift(`${educational ? "Exported from Tally Educational mode, which hides dates: " : ""}${out.missingDates} vouchers have no date. ${out.missingDates - uncertain} were placed with certainty (same month before and after); ${uncertain} were put in the previous dated month and marked "month uncertain". Annual totals are exact; for month-wise recon export the register from licensed Tally${educational ? "" : " with dates"}.`);
    if (filledGstin) out.warnings.push(`${filledGstin} vouchers had no GSTIN; it was taken from the same party's other vouchers in this register (marked in remarks).`);
    if (b2cParties.size) { const top = [...b2cParties.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6); out.warnings.push(`Treated as B2C because the customer GSTIN is blank: ${top.map(([p, v]) => `${p} (${Math.round(v).toLocaleString("en-IN")})`).join(", ")}${b2cParties.size > 6 ? ` and ${b2cParties.size - 6} more` : ""}. If any is registered, add its GSTIN in Tally or in Edit data (code B2B).`); }
    if (out.noGstin && out.itc.length) out.warnings.push(`${out.noGstin} purchase vouchers still have no supplier GSTIN - ITC on them cannot be matched with 2B; invoice matching will report them.`);
    if (blocked.size) { out.check17_5 = [...blocked.entries()].map(([ledger, tax]) => ({ ledger, tax })); out.warnings.push(`Possible blocked credit u/s 17(5) in ledgers: ${out.check17_5.map((b) => `${b.ledger} (tax ${Math.round(b.tax)})`).join(", ")} - review; motor-car ledgers are marked BLK_17_5.`); }
    const mixed = out.sales.length && out.itc.length;
    if (mixed) out.warnings.push(`This ${REG_LABEL[type].toLowerCase()} has both sides: ${out.itc.length} rows on the purchase side (ITC) and ${out.sales.length} on the sales side (turnover), decided per voucher from its ledgers.`);
    const ignoredNames = columns.filter((c) => c.kind === "ignore" && !fixed.has(c.j) && c.name).map((c) => c.name);
    if (ignoredNames.length) out.warnings.push(`Not counted: ${ignoredNames.join(", ")}.`);
    return out;
  }
  return null;
}

/** Excel serial or date-like value to ISO for display. */
export const isoDate = (v: CellVal) => (typeof v === "number" ? excelDate(v) : String(v ?? ""));
