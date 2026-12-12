import { useMemo } from "react";
import { Result } from "../engine/engine";
import { activeAlerts, exposures, SCRUTINY } from "../engine/law";
import { ClientData } from "../engine/types";
import { inr } from "./api";

const SEV_LABEL = { change: "Law / form change", risk: "Scrutiny risk", deadline: "Time limit", info: "Note" } as const;

export function AlertsTab({ d, res }: { d: ClientData; res: Result }) {
  const alerts = useMemo(() => activeAlerts(d, res), [d, res]);
  const ex = useMemo(() => exposures(d, res), [d, res]);
  const high = ex.filter((e) => e.level === "high"), med = ex.filter((e) => e.level === "medium");
  const tables = [...new Set(SCRUTINY.map((s) => s.table))];
  return (
    <div>
      <div className="cards">
        <div className="card stat"><div className="big rev">{high.length}</div><div>high-exposure items</div></div>
        <div className="card stat"><div className="big warnc">{med.length}</div><div>medium items</div></div>
        <div className="card stat"><div className="big">{alerts.filter((a) => a.sev === "change").length}</div><div>law / form changes for FY {d.cover.fy}</div></div>
        <div className="card stat"><div className="big">{alerts.filter((a) => a.sev === "deadline").length}</div><div>time limits</div></div>
      </div>

      <section className="block">
        <h3>Possible assessment by the proper officer - table by table</h3>
        <p className="muted small">Each table shows what is examined in scrutiny (s.61, ASMT-10) or audit (s.65), the figure this working produces and the likely notice. Amounts are differences in the direction that creates liability.</p>
        {tables.map((t) => {
          const s = SCRUTINY.find((x) => x.table === t)!;
          const items = ex.filter((e) => e.table === t || (t === "8" && /^8/.test(e.table)) || (t === "4" && e.table === "4"));
          const worst = items.some((i) => i.level === "high") ? "high" : items.some((i) => i.level === "medium") ? "medium" : "ok";
          return (
            <details key={t} className={"scrut " + worst} open={worst !== "ok"}>
              <summary><span className={"dot " + worst} /> <b>{s.title}</b> <span className="muted small">{(() => { const bad = items.filter((i) => i.level !== "ok"); if (!items.length) return "no figure computed"; if (!bad.length) return "all within tolerance"; const top = [...bad].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]; return `${bad.length} item${bad.length > 1 ? "s" : ""} to explain - largest: ${top.label} ${inr(top.amount)}`; })()}</span></summary>
              <div className="two">
                <div>
                  <b className="small">Officer examines</b>
                  <ul className="small">{s.examines.map((e) => <li key={e}>{e}</li>)}</ul>
                  <div className="small"><b>Likely action:</b> {s.notice}</div>
                  <div className="small"><b>Keep ready:</b> {s.keep.join("; ")}</div>
                </div>
                <div>
                  {items.length > 0 && <table className="grid num small"><thead><tr><th className="l">This working</th><th>Amount</th><th>Level</th><th className="l">Note</th></tr></thead>
                    <tbody>{items.map((i, k) => <tr key={k}><td className="l">{i.label}</td><td>{inr(i.amount)}</td><td className={i.level === "high" ? "rev" : i.level === "medium" ? "warnc" : "ok"}>{i.level === "ok" ? "OK" : i.level}</td><td className="l">{i.note}</td></tr>)}</tbody></table>}
                  {[...alerts].filter((a) => a.tables.some((x) => x === t || x.startsWith(t) && t.length === 1 && /^\d/.test(x))).map((a) => <div key={a.id} className={"small flagline " + a.sev}><b>{SEV_LABEL[a.sev]}:</b> {a.title}{a.detail ? ` - ${a.detail}` : ""}</div>)}
                </div>
              </div>
            </details>
          );
        })}
        {d._portal9 && <PortalSummary d={d} res={res} />}
      </section>

      <section className="block">
        <h3>Law and GST Council changes that apply to FY {d.cover.fy}</h3>
        <table className="grid small">
          <thead><tr><th>Type</th><th className="l">Change</th><th className="l">Tables</th><th className="l">What it means</th><th className="l">Source</th></tr></thead>
          <tbody>{alerts.map((a) => (
            <tr key={a.id}><td className={"flagcell " + a.sev}>{SEV_LABEL[a.sev]}</td><td className="l"><b>{a.title}</b></td><td className="l">{a.tables.filter((x) => x !== "cover").join(", ") || "Whole return"}</td>
              <td className="l">{a.text}{a.detail ? <><br /><b>{a.detail}</b></> : null}</td><td className="l">{a.source}{a.verify ? <span className="warn"> - confirm the current notification / advisory</span> : null}</td></tr>
          ))}</tbody>
        </table>
        <p className="muted small">Main source for the FY 2024-25 form changes: 56th GST Council meeting agenda, item 6(h), Annexures A-D, and the GSTN offline tool release notes. Items marked "confirm" rely on GSTN advisories or amendments whose notification details should be checked before relying on them.</p>
      </section>
    </div>
  );
}

function PortalSummary({ d, res }: { d: ClientData; res: Result }) {
  const p = d._portal9!;
  const rows = ["4A", "4B", "4G", "4J", "5D", "6A", "6A1"].filter((k) => p.rows[k] && res.idx.g9[k]);
  const tax = (o: Record<string, unknown>) => ["cgst", "sgst", "igst", "cess"].reduce((a, h) => a + (Number(o[h]) || 0), 0);
  return (
    <details className="scrut medium" open>
      <summary><b>Portal GSTR-9 ({p.kind}) vs this working</b> <span className="muted small">the officer sees the portal figures first</span></summary>
      <table className="grid num small"><thead><tr><th>Table</th><th>Portal taxable</th><th>Working taxable</th><th>Portal tax</th><th>Working tax</th><th>Difference (tax)</th></tr></thead>
        <tbody>{rows.map((k) => { const pv = p.rows[k], w = res.idx.g9[k].v; const dx = tax(w) - tax(pv); return <tr key={k}><td>{k}</td><td>{inr(pv.taxable)}</td><td>{inr(w.taxable)}</td><td>{inr(tax(pv))}</td><td>{inr(tax(w))}</td><td className={Math.abs(dx) > 1 ? "rev" : "ok"}>{inr(dx)}</td></tr>; })}
          {Object.entries(p.t9).slice(0, 4).map(([k, v]) => { const w = res.g9.t9.find((x) => x.key === k)!; return <tr key={k}><td>9 {w.label}</td><td /><td /><td>{inr(v.payable)}</td><td>{inr(w.payable)}</td><td className={Math.abs(w.payable - v.payable) > 1 ? "rev" : "ok"}>{inr(w.payable - v.payable)}</td></tr>; })}</tbody></table>
    </details>
  );
}
