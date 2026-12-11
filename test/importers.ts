import { readFileSync } from "fs";
import { parse2B, parseGstr1Json, parseGstr3bJson, match2B, readTables, guessMap, registerToSales } from "../src/engine/importers";
const r = parse2B(new Uint8Array(readFileSync("test/fake2b.xlsx")));
console.log(r.month, r.grid, r.warnings, r.invoices.length);
const g1 = parseGstr1Json({ fp: "052024", b2b: [{ ctin: "33X", inv: [{ inum: "1", inv_typ: "R", rchrg: "N", itms: [{ num: 1, itm_det: { rt: 18, txval: 1000, camt: 90, samt: 90 } }] }, { inum: "2", inv_typ: "SEWOP", itms: [{ itm_det: { rt: 0, txval: 500 } }] }] }],
  b2cs: [{ rt: 12, txval: 200, camt: 12, samt: 12 }], cdnr: [{ nt: [{ ntty: "C", itms: [{ itm_det: { rt: 18, txval: 100, camt: 9, samt: 9 } }] }] }], nil: { inv: [{ sply_ty: "INTRB2B", expt_amt: 50, nil_amt: 0, ngsup_amt: 5 }] },
  hsn: { data: [{ hsn_sc: "7308", uqc: "KGS", qty: 10, txval: 1000, rt: 18, camt: 90, samt: 90 }] } });
console.log(JSON.stringify(g1.rows), g1.hsn.length, g1.warnings);
const g3 = parseGstr3bJson({ ret_period: "052024", sup_details: { osup_det: { txval: 1000, iamt: 0, camt: 90, samt: 90, csamt: 0 }, osup_zero: { txval: 500, iamt: 0, csamt: 0 } }, itc_elg: { itc_avl: [{ ty: "OTH", iamt: 1, camt: 2, samt: 2, csamt: 0 }, { ty: "IMPG", iamt: 5, csamt: 0 }], itc_rev: [{ ty: "RUL", iamt: 0, camt: 1, samt: 1, csamt: 0 }] } });
console.log(g3.month, g3.vals, g3.warnings);
const m = match2B([{ month: "May", nature: "DOM", type: "Inputs", elig: "ELIGIBLE", claim: "May", gstin: "33AAAPZ1111Q1Z1", inv_no: "AM-2", taxable: 1200000, cgst: 108000, sgst: 108000 }, { month: "May", nature: "DOM", type: "Inputs", elig: "ELIGIBLE", claim: "May", gstin: "33ZZZ", inv_no: "Q1", taxable: 10 }], r.invoices);
console.log("matched", m.matched, "booksOnly", m.booksOnly.length, "2bOnly", m.twoBOnly.map((x) => x.inv_no));
const csv = new TextEncoder().encode('Date,Party Name,GSTIN/UIN,Voucher No.,Voucher Type,Taxable Value,IGST,CGST,SGST\n02-04-2024,"ABC, Ltd",33ABCDE1234F1Z5,S1,Sales,1000,0,90,90\n15-04-2024,Cash,,S2,Sales,500,0,30,30\n20-05-2024,ABC,33ABCDE1234F1Z5,CN1,Credit Note,100,0,9,9\n');
const t = readTables(csv, "x.csv")[0]; const gm = guessMap(t.headers); console.log(t.headers, gm); console.log(registerToSales(t, gm).rows);
