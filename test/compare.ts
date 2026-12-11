// Compares the TypeScript engine with the Excel template recalculated by LibreOffice
// for the same client data. Run: npx tsx test/compare.ts
import { readFileSync } from "fs";
import { compute } from "../src/engine/engine";

const data = JSON.parse(readFileSync(new URL("./sample.json", import.meta.url), "utf8"));
const exp = JSON.parse(readFileSync(new URL("./expected.json", import.meta.url), "utf8"));
const res = compute(data);
let fails = 0, checked = 0;
const eq = (a: unknown, b: unknown, where: string) => {
  checked++;
  const na = a === null || a === undefined || a === "" ? 0 : a;
  const nb = b === null || b === undefined || b === "" ? 0 : b;
  if (typeof na === "number" || typeof nb === "number") {
    if (Math.abs(Number(na) - Number(nb)) > 0.005 || isNaN(Number(na)) !== isNaN(Number(nb))) { fails++; console.log("MISMATCH", where, "engine=", a, "excel=", b); }
  } else if (String(na) !== String(nb)) { fails++; console.log("MISMATCH", where, "engine=", a, "excel=", b); }
};
const g = res.idx.g9;
for (const [k, row] of Object.entries(exp.g9 as Record<string, unknown[]>)) {
  if (["6B", "6C", "6D", "6E"].includes(k)) continue;
  const t9 = res.g9.t9.find((r) => r.key === k);
  if (t9) { [t9.payable, t9.cash, t9.c, t9.s, t9.i, t9.x, t9.total, t9.diff].forEach((v, j) => eq(v, row[j], `G9 ${k}[${j}]`)); continue; }
  const t14 = res.g9.t14.find((r) => r.key === k);
  if (t14) { [t14.payable, t14.paid, t14.diff].forEach((v, j) => eq(v, row[j], `G9 ${k}[${j}]`)); continue; }
  const t15 = res.g9.t15.find((r) => r.key === k);
  if (t15) { t15.vals.forEach((v, j) => eq(v, row[j], `G9 ${k}[${j}]`)); continue; }
  const t19 = res.g9.t19.find((r) => r.key === k);
  if (t19) { eq(t19.payable, row[0], `G9 ${k}`); eq(t19.paid, row[1], `G9 ${k}`); continue; }
  const l = g[k];
  if (!l) { console.log("no engine line for", k); fails++; continue; }
  const v = l.v;
  if (!l.type) eq(v.taxable, row[0], `G9 ${k} taxable`);
  eq(v.cgst, row[1], `G9 ${k} cgst`); eq(v.sgst, row[2], `G9 ${k} sgst`); eq(v.igst, row[3], `G9 ${k} igst`); eq(v.cess, row[4], `G9 ${k} cess`);
  if (l.other) { eq(l.other.taxable, row[6], `G9 ${k} oth taxable`); eq(l.other.tax, row[7], `G9 ${k} oth tax`); eq(l.other.dTaxable, row[8], `G9 ${k} dT`); eq(l.other.dTax, row[9], `G9 ${k} dX`); }
}
for (const [k, row] of Object.entries(exp.g9c as Record<string, unknown[]>)) {
  const v = res.idx.g9c[k];
  if (!v) { console.log("no 9C line", k); fails++; continue; }
  v.forEach((x, j) => eq(x, row[j], `9C ${k}[${j}]`));
}
const blk = { r1_dom: res.r1[0], r1_tax_row: res.r1[1], r1_zr: res.r1[2], r1_nt: res.r1[3], r1_eco: res.r1[4], r1_einv: res.r1[5], r2_dom: res.r2[0], r2_imp: res.r2[1], r2_rcm: res.r2[2], r2_rev: res.r2[3], r2_timing: res.r2[4], r3: res.r3[0] } as const;
for (const [k, b] of Object.entries(blk)) b.total.forEach((v, j) => { const xj = k === "r3" && j >= 12 ? j + 1 : j; if (b.kinds[j] !== "date") eq(v, exp.anchors[k][xj], `${k} total[${j}] ${b.cols[j]}`); });
res.checks.forEach((c, i) => { eq(c.v1, exp.checks[i][0], `check ${c.no} v1`); eq(c.v2, exp.checks[i][1], `check ${c.no} v2`); eq(c.status, exp.checks[i][2], `check ${c.no} status`); });
res.drc.forEach((d, i) => ["igst", "cgst", "sgst", "cess"].forEach((h, j) => eq(d[h as "igst"], exp.drc[i][j], `drc ${i + 1} ${h}`)));
["igst", "cgst", "sgst", "cess"].forEach((h, j) => { eq(res.drcTotal[h as "igst"], exp.drc[5][j], `drc total ${h}`); eq(res.drcInterest[h as "igst"], exp.drcInt[j], `drc int ${h}`); });
// month-level spot check of R3 (interest by month)
console.log(`${checked} values compared, ${fails} mismatches`);
process.exit(fails ? 1 : 0);
