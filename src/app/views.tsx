import { Block, Result } from "../engine/engine";
import { MONTHS } from "../engine/types";
import { inr } from "./api";

const cls = (v: unknown, kind: string) => (kind === "flag" ? (String(v).startsWith("OK") ? "ok" : String(v).startsWith("REVIEW") ? "rev" : "muted") : typeof v === "number" && v < 0 ? "neg" : "");
export function BlockTable({ b }: { b: Block }) {
  return (
    <section className="block">
      <h3>{b.title}</h3>
      {b.note && <p className="muted small">{b.note}</p>}
      <div className="scroll">
        <table className="grid num">
          <thead><tr><th>Month</th>{b.cols.map((c, j) => <th key={j}>{c}</th>)}</tr></thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i}><td className="m">{MONTHS[i]}</td>{r.map((v, j) => <td key={j} className={cls(v, b.kinds[j])}>{b.kinds[j] === "num" ? inr(v) : (v as string) ?? ""}</td>)}</tr>
            ))}
            <tr className="tot"><td>Total</td>{b.total.map((v, j) => <td key={j} className={cls(v, b.kinds[j])}>{b.kinds[j] === "num" || b.kinds[j] === "int" ? inr(v) : (v as string) ?? ""}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ReconView({ res, which }: { res: Result; which: "r1" | "r2" | "r3" }) {
  return <div>{res[which].map((b, i) => <BlockTable key={i} b={b} />)}</div>;
}

export function Gstr9View({ res }: { res: Result }) {
  const g = res.g9;
  const sec = (from: string, to: string) => { const a = g.lines.findIndex((l) => l.key === from); let b = -1; g.lines.forEach((l, i) => { if (l.key === to) b = i; }); return g.lines.slice(a, b + 1); };
  const Part = ({ title, rows, typed, other }: { title: string; rows: typeof g.lines; typed?: boolean; other?: boolean }) => (
    <section className="block">
      <h3>{title}</h3>
      <div className="scroll">
        <table className="grid num">
          <thead><tr><th>Table</th><th className="l">Description</th><th>{typed ? "Type" : "Taxable value"}</th><th>Central tax</th><th>State/UT tax</th><th>Integrated tax</th><th>Cess</th>{other && <><th>Other source - taxable</th><th>Other source - tax</th><th>Diff taxable</th><th>Diff tax</th></>}</tr></thead>
          <tbody>{rows.map((l, i) => (
            <tr key={i} className={l.bold ? "tot" : ""}>
              <td>{l.label ? l.key : ""}</td><td className="l">{l.label}</td>
              <td>{typed ? l.type || "" : inr(l.v.taxable)}</td><td>{inr(l.v.cgst)}</td><td>{inr(l.v.sgst)}</td><td>{inr(l.v.igst)}</td><td>{inr(l.v.cess)}</td>
              {other && (l.other ? <><td>{inr(l.other.taxable)}</td><td>{inr(l.other.tax)}</td><td className={Math.abs(l.other.dTaxable) > 1 ? "rev" : ""}>{inr(l.other.dTaxable)}</td><td className={Math.abs(l.other.dTax) > 1 ? "rev" : ""}>{inr(l.other.dTax)}</td></> : <><td /><td /><td /><td /></>)}
            </tr>))}</tbody>
        </table>
      </div>
    </section>
  );
  return (
    <div>
      <p className="muted small">{res.meta.formatNote}. Part II basis and the other source are set on the Setup tab.</p>
      <Part title="Table 4 - supplies on which tax is payable" rows={sec("4A", "4N")} other />
      <Part title="Table 5 - supplies on which tax is not payable" rows={sec("5A", "5N")} other />
      <Part title="Table 6 - ITC availed" rows={sec("6A", "6O")} typed />
      <Part title="Table 7 - ITC reversed and ineligible" rows={sec("7A", "7J")} typed />
      <Part title="Table 8 - other ITC information" rows={sec("8A", "8K")} typed />
      <section className="block">
        <h3>Table 9 - tax paid</h3>
        <table className="grid num"><thead><tr><th className="l">Description</th><th>Tax payable</th><th>Paid in cash</th><th>ITC - Central</th><th>ITC - State/UT</th><th>ITC - Integrated</th><th>ITC - Cess</th><th>Total paid</th><th>Difference</th></tr></thead>
          <tbody>{g.t9.map((t) => <tr key={t.key}><td className="l">{t.label}</td>{[t.payable, t.cash, t.c, t.s, t.i, t.x, t.total, t.diff].map((v, j) => <td key={j} className={j === 7 && Math.abs(v) > 1 ? "rev" : ""}>{inr(v)}</td>)}</tr>)}</tbody></table>
      </section>
      <Part title="Part V - Tables 10 to 13 (declared in next FY)" rows={sec("10", "13")} />
      <section className="block"><h3>Table 14 - differential tax</h3>
        <table className="grid num"><thead><tr><th className="l">Head</th><th>Payable</th><th>Paid</th><th>Difference</th></tr></thead>
          <tbody>{g.t14.map((t) => <tr key={t.key}><td className="l">{t.label}</td><td>{inr(t.payable)}</td><td>{inr(t.paid)}</td><td>{inr(t.diff)}</td></tr>)}</tbody></table></section>
      <section className="block"><h3>Table 15 - demands and refunds</h3>
        <table className="grid num"><thead><tr><th className="l">Details</th><th>Central</th><th>State/UT</th><th>Integrated</th><th>Cess</th><th>Interest</th><th>Penalty</th><th>Late fee/others</th></tr></thead>
          <tbody>{g.t15.map((t) => <tr key={t.key}><td className="l">{t.key} {t.label}</td>{t.vals.map((v, j) => <td key={j}>{inr(v)}</td>)}</tr>)}</tbody></table></section>
      <Part title="Table 16 and HSN totals (17, 18)" rows={[...sec("16A", "16C"), ...sec("17", "18")]} />
      <p className="muted small">HSN rows: outward {g.hsnCount.out}, inward {g.hsnCount.in}. Detail goes to the GSTN tool's Table 17/18 sheets on export.</p>
      <section className="block"><h3>Table 19 - late fee</h3>
        <table className="grid num"><thead><tr><th className="l">Head</th><th>Payable</th><th>Paid</th></tr></thead>
          <tbody>{g.t19.map((t) => <tr key={t.key}><td className="l">{t.label}</td><td>{inr(t.payable)}</td><td>{inr(t.paid)}</td></tr>)}</tbody></table></section>
    </div>
  );
}

export function Gstr9cView({ res }: { res: Result }) {
  const L = res.g9c.lines;
  const grp = (pred: (k: string) => boolean) => L.filter((l) => pred(l.key));
  const One = ({ title, rows }: { title: string; rows: typeof L }) => (
    <section className="block"><h3>{title}</h3>
      <table className="grid num"><thead><tr><th>Table</th><th className="l">Description</th><th>Amount</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.bold ? "tot" : ""}><td>{r.key}</td><td className="l">{r.label}</td><td className={typeof r.vals[0] === "string" ? "l" : (["5R", "7G", "12F"].includes(r.key) && Math.abs(Number(r.vals[0])) > 1 ? "rev" : "")}>{typeof r.vals[0] === "string" ? r.vals[0] : inr(r.vals[0])}</td></tr>)}</tbody></table></section>
  );
  const Five = ({ title, rows, heads = ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"] }: { title: string; rows: typeof L; heads?: string[] }) => (
    <section className="block"><h3>{title}</h3><div className="scroll">
      <table className="grid num"><thead><tr><th>Table</th><th className="l">Description</th>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.bold ? "tot" : ""}><td>{r.key.replace(/^(11_|PV_)(t11_|pv_)?/, "")}</td><td className="l">{r.label}</td>{heads.map((_, j) => <td key={j}>{typeof r.vals[j] === "string" ? r.vals[j] : inr(r.vals[j])}</td>)}</tr>)}</tbody></table></div></section>
  );
  return (
    <div>
      <p className="muted small">{res.meta.gstr9c}</p>
      <One title="Table 5 - reconciliation of gross turnover" rows={grp((k) => /^5[A-R]$/.test(k))} />
      <One title="Table 6 - reasons" rows={grp((k) => /^6[ABC]$/.test(k))} />
      <One title="Table 7 - reconciliation of taxable turnover" rows={grp((k) => /^7(A|B|C|D|D1|E|F|G)$/.test(k))} />
      <One title="Table 8 - reasons" rows={grp((k) => /^8[ABC]$/.test(k))} />
      <Five title="Table 9 - rate-wise liability (books) vs GSTR-9" rows={grp((k) => /^9[A-R]/.test(k))} />
      <One title="Table 10 - reasons" rows={grp((k) => /^10[ABC]$/.test(k))} />
      <Five title="Table 11 - additional amount payable" rows={grp((k) => k.startsWith("11_") || k === "11T")} />
      <One title="Table 12 - reconciliation of net ITC" rows={grp((k) => /^12[A-F]$/.test(k))} />
      <One title="Table 13 - reasons" rows={grp((k) => /^13[ABC]$/.test(k))} />
      <Five title="Table 14 - ITC on expenses (optional)" rows={grp((k) => /^14[A-T]$/.test(k))} heads={["Value", "Total ITC", "Eligible ITC availed"]} />
      <One title="Table 16 - tax payable on un-reconciled ITC" rows={grp((k) => k.startsWith("16_"))} />
      <Five title="Part V - additional liability" rows={grp((k) => k.startsWith("PV"))} />
      <Five title="Table 17 - late fee" rows={grp((k) => /^17[ABC]$/.test(k))} heads={["Payable", "Paid"]} />
    </div>
  );
}
