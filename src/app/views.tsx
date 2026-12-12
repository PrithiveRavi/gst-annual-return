import { Block, Result } from "../engine/engine";
import { ClientData, MONTHS } from "../engine/types";
import { ActiveAlert, alertsForTable, SCRUTINY } from "../engine/law";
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

export function Flags({ alerts, keys }: { alerts: ActiveAlert[]; keys: string[] }) {
  const a = alertsForTable(alerts, keys);
  const sc = SCRUTINY.filter((x) => keys.includes(x.table));
  if (!a.length && !sc.length) return null;
  return (
    <details className="flags">
      <summary>{a.map((x) => <span key={x.id} className={"flag " + x.sev}>{x.sev === "change" ? "Changed" : x.sev === "risk" ? "Scrutiny risk" : x.sev === "deadline" ? "Time limit" : "Note"}: {x.title}</span>)}{sc.length > 0 && <span className="flag officer">Officer's view</span>}</summary>
      {a.map((x) => <p key={x.id} className="small"><b>{x.title}.</b> {x.text}{x.detail ? " " + x.detail : ""} <span className="muted">Source: {x.source}{x.verify ? " (verify)" : ""}</span></p>)}
      {sc.map((x) => <div key={x.table} className="small officerbox"><b>What the proper officer examines:</b><ul>{x.examines.map((e) => <li key={e}>{e}</li>)}</ul><b>Likely action:</b> {x.notice}<br /><b>Keep ready:</b> {x.keep.join("; ")}</div>)}
    </details>
  );
}

export function Gstr9View({ res, alerts, d }: { res: Result; alerts: ActiveAlert[]; d: ClientData }) {
  const g = res.g9;
  const P = d._portal9;
  const sec = (from: string, to: string) => { const a = g.lines.findIndex((l) => l.key === from); let b = -1; g.lines.forEach((l, i) => { if (l.key === to) b = i; }); return g.lines.slice(a, b + 1); };
  const Part = ({ title, rows, typed, other, keys = [] }: { title: string; rows: typeof g.lines; typed?: boolean; other?: boolean; keys?: string[] }) => (
    <section className="block">
      <h3>{title}</h3>
      <Flags alerts={alerts} keys={keys} />
      <div className="scroll">
        <table className="grid num">
          <thead><tr><th>Table</th><th className="l">Description</th><th>{typed ? "Type" : "Taxable value"}</th><th>Central tax</th><th>State/UT tax</th><th>Integrated tax</th><th>Cess</th>{other && <><th>Other source - taxable</th><th>Other source - tax</th><th>Diff taxable</th><th>Diff tax</th></>}{P && <><th>Portal {P.kind} - {typed ? "tax" : "taxable / tax"}</th><th>Working - portal</th></>}</tr></thead>
          <tbody>{rows.map((l, i) => (
            <tr key={i} className={l.bold ? "tot" : ""}>
              <td>{l.label ? l.key : ""}</td><td className="l">{l.label}</td>
              <td>{typed ? l.type || "" : inr(l.v.taxable)}</td><td>{inr(l.v.cgst)}</td><td>{inr(l.v.sgst)}</td><td>{inr(l.v.igst)}</td><td>{inr(l.v.cess)}</td>
              {other && (l.other ? <><td>{inr(l.other.taxable)}</td><td>{inr(l.other.tax)}</td><td className={Math.abs(l.other.dTaxable) > 1 ? "rev" : ""}>{inr(l.other.dTaxable)}</td><td className={Math.abs(l.other.dTax) > 1 ? "rev" : ""}>{inr(l.other.dTax)}</td></> : <><td /><td /><td /><td /></>)}
              {P && <PortalCells k={l.type ? `${l.key}_${l.type}` : l.key} v={l.v} typed={!!typed} />}
            </tr>))}</tbody>
        </table>
      </div>
    </section>
  );
  const PortalCells = ({ k, v, typed }: { k: string; v: (typeof g.lines)[number]["v"]; typed: boolean }) => {
    const pv = P!.rows[k];
    if (!pv) return <><td /><td /></>;
    const pt = (pv.cgst || 0) + (pv.sgst || 0) + (pv.igst || 0) + (pv.cess || 0), wt = (Number(v.cgst) || 0) + (Number(v.sgst) || 0) + (Number(v.igst) || 0) + (Number(v.cess) || 0);
    const dt = (Number(v.taxable) || 0) - (pv.taxable || 0), dx = wt - pt;
    return <><td>{typed ? inr(pt) : `${inr(pv.taxable)} / ${inr(pt)}`}</td><td className={Math.abs(dt) > 1 || Math.abs(dx) > 1 ? "rev" : ""}>{typed ? inr(dx) : `${inr(dt)} / ${inr(dx)}`}</td></>;
  };
  return (
    <div>
      <p className="muted small">{res.meta.formatNote}. Part II basis and the other source are set on the Setup tab.{P ? ` Portal GSTR-9 (${P.kind}) loaded: the last two columns compare it with this working.` : " Import the portal's system-drafted or filed GSTR-9 PDF to compare it here."}</p>
      <Flags alerts={alerts} keys={["cover"]} />
      <Part title="Table 4 - supplies on which tax is payable" rows={sec("4A", "4N")} other keys={["4", "4A", "4B", "4G", "4G1"]} />
      <Part title="Table 5 - supplies on which tax is not payable" rows={sec("5A", "5N")} other keys={["5", "5C1", "5D", "5E", "5H"]} />
      <Part title="Table 6 - ITC availed" rows={sec("6A", "6O")} typed keys={["6", "6A", "6A1", "6B", "6E", "6G", "6H", "6J"]} />
      <Part title="Table 7 - ITC reversed and ineligible" rows={sec("7A", "7J")} typed keys={["7"]} />
      <Part title="Table 8 - other ITC information" rows={sec("8A", "8K")} typed keys={["8", "8A", "8B", "8C", "8D", "8H1", "8I", "8J"]} />
      {d._8a && <p className="small muted">8A is the portal Table 8A file ({d._8a.docs} documents{d._8a.generated ? `, generated ${d._8a.generated}` : ""}). Not counted: {d._8a.excluded.map((e) => `${e.reason} ${e.count} docs, tax ${inr(e.tax)}`).join("; ") || "none"}.{d._8a.nextFyPeriods ? ` ITC ${inr(d._8a.nextFyPeriods)} reached 2B only in the next FY.` : ""}</p>}
      <section className="block">
        <h3>Table 9 - tax paid</h3>
        <Flags alerts={alerts} keys={["9"]} />
        <table className="grid num"><thead><tr><th className="l">Description</th><th>Tax payable</th><th>Paid in cash</th><th>ITC - Central</th><th>ITC - State/UT</th><th>ITC - Integrated</th><th>ITC - Cess</th><th>Total paid</th><th>Difference</th>{P && <><th>Portal payable</th><th>Working - portal</th></>}</tr></thead>
          <tbody>{g.t9.map((t) => { const pv = P?.t9[t.key]; return <tr key={t.key}><td className="l">{t.label}</td>{[t.payable, t.cash, t.c, t.s, t.i, t.x, t.total, t.diff].map((v, j) => <td key={j} className={j === 7 && Math.abs(v) > 1 ? "rev" : ""}>{inr(v)}</td>)}{P && <><td>{pv ? inr(pv.payable) : ""}</td><td className={pv && Math.abs(t.payable - pv.payable) > 1 ? "rev" : ""}>{pv ? inr(t.payable - pv.payable) : ""}</td></>}</tr>; })}</tbody></table>
      </section>
      <Part title="Part V - Tables 10 to 13 (declared in next FY)" rows={sec("10", "13")} keys={["10", "12", "13"]} />
      <section className="block"><h3>Table 14 - differential tax</h3>
        <table className="grid num"><thead><tr><th className="l">Head</th><th>Payable</th><th>Paid</th><th>Difference</th></tr></thead>
          <tbody>{g.t14.map((t) => <tr key={t.key}><td className="l">{t.label}</td><td>{inr(t.payable)}</td><td>{inr(t.paid)}</td><td>{inr(t.diff)}</td></tr>)}</tbody></table></section>
      <section className="block"><h3>Table 15 - demands and refunds</h3>
        <table className="grid num"><thead><tr><th className="l">Details</th><th>Central</th><th>State/UT</th><th>Integrated</th><th>Cess</th><th>Interest</th><th>Penalty</th><th>Late fee/others</th></tr></thead>
          <tbody>{g.t15.map((t) => <tr key={t.key}><td className="l">{t.key} {t.label}</td>{t.vals.map((v, j) => <td key={j}>{inr(v)}</td>)}</tr>)}</tbody></table></section>
      <Part title="Table 16 and HSN totals (17, 18)" rows={[...sec("16A", "16C"), ...sec("17", "18")]} keys={["16", "17", "18"]} />
      <p className="muted small">HSN rows: outward {g.hsnCount.out}, inward {g.hsnCount.in}. Detail goes to the GSTN tool's Table 17/18 sheets on export.</p>
      <section className="block"><h3>Table 19 - late fee</h3><Flags alerts={alerts} keys={["19"]} />
        <table className="grid num"><thead><tr><th className="l">Head</th><th>Payable</th><th>Paid</th></tr></thead>
          <tbody>{g.t19.map((t) => <tr key={t.key}><td className="l">{t.label}</td><td>{inr(t.payable)}</td><td>{inr(t.paid)}</td></tr>)}</tbody></table></section>
    </div>
  );
}

export function Gstr9cView({ res, alerts }: { res: Result; alerts: ActiveAlert[] }) {
  const L = res.g9c.lines;
  const grp = (pred: (k: string) => boolean) => L.filter((l) => pred(l.key));
  const One = ({ title, rows, keys = [] }: { title: string; rows: typeof L; keys?: string[] }) => (
    <section className="block"><h3>{title}</h3><Flags alerts={alerts} keys={keys} />
      <table className="grid num"><thead><tr><th>Table</th><th className="l">Description</th><th>Amount</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.bold ? "tot" : ""}><td>{r.key}</td><td className="l">{r.label}</td><td className={typeof r.vals[0] === "string" ? "l" : (["5R", "7G", "12F"].includes(r.key) && Math.abs(Number(r.vals[0])) > 1 ? "rev" : "")}>{typeof r.vals[0] === "string" ? r.vals[0] : inr(r.vals[0])}</td></tr>)}</tbody></table></section>
  );
  const Five = ({ title, rows, heads = ["Taxable value", "Central tax", "State/UT tax", "Integrated tax", "Cess"], keys = [] }: { title: string; rows: typeof L; heads?: string[]; keys?: string[] }) => (
    <section className="block"><h3>{title}</h3><Flags alerts={alerts} keys={keys} /><div className="scroll">
      <table className="grid num"><thead><tr><th>Table</th><th className="l">Description</th>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.bold ? "tot" : ""}><td>{r.key.replace(/^(11_|PV_)(t11_|pv_)?/, "")}</td><td className="l">{r.label}</td>{heads.map((_, j) => <td key={j}>{typeof r.vals[j] === "string" ? r.vals[j] : inr(r.vals[j])}</td>)}</tr>)}</tbody></table></div></section>
  );
  return (
    <div>
      <p className="muted small">{res.meta.gstr9c}</p>
      <One title="Table 5 - reconciliation of gross turnover" rows={grp((k) => /^5[A-R]$/.test(k))} keys={["9C:5"]} />
      <One title="Table 6 - reasons" rows={grp((k) => /^6[ABC]$/.test(k))} />
      <One title="Table 7 - reconciliation of taxable turnover" rows={grp((k) => /^7(A|B|C|D|D1|E|F|G)$/.test(k))} />
      <One title="Table 8 - reasons" rows={grp((k) => /^8[ABC]$/.test(k))} />
      <Five title="Table 9 - rate-wise liability (books) vs GSTR-9" rows={grp((k) => /^9[A-R]/.test(k))} keys={["9C:9"]} />
      <One title="Table 10 - reasons" rows={grp((k) => /^10[ABC]$/.test(k))} />
      <Five title="Table 11 - additional amount payable" rows={grp((k) => k.startsWith("11_") || k === "11T")} />
      <One title="Table 12 - reconciliation of net ITC" rows={grp((k) => /^12[A-F]$/.test(k))} keys={["9C:12"]} />
      <One title="Table 13 - reasons" rows={grp((k) => /^13[ABC]$/.test(k))} />
      <Five title="Table 14 - ITC on expenses (optional)" rows={grp((k) => /^14[A-T]$/.test(k))} heads={["Value", "Total ITC", "Eligible ITC availed"]} keys={["9C:14"]} />
      <One title="Table 16 - tax payable on un-reconciled ITC" rows={grp((k) => k.startsWith("16_"))} />
      <Five title="Part V - additional liability" rows={grp((k) => k.startsWith("PV"))} keys={["9C:PV"]} />
      <Five title="Table 17 - late fee" rows={grp((k) => /^17[ABC]$/.test(k))} heads={["Payable", "Paid"]} keys={["9C:17"]} />
    </div>
  );
}
