import { FormEvent, useEffect, useState } from "react";
import { api, fmtTime, inr, Me } from "./api";
import { go } from "./api";

type Ret = { fy: string; status: string; summary: string | null; updated_at: number };
type Client = { id: number; name: string; gstin: string | null; legal_name: string | null; state: string | null; returns: string };
const FYS = ["2025-26", "2024-25"];

export function Clients({ me }: { me: Me }) {
  const [list, setList] = useState<Client[]>([]), [q, setQ] = useState(""), [adding, setAdding] = useState(false), [e, setE] = useState("");
  const load = () => api.get<{ clients: Client[] }>("/clients").then((r) => setList(r.clients)).catch((x) => setE(x.message));
  useEffect(() => { load(); }, []);
  const shown = list.filter((c) => (c.name + " " + (c.gstin || "")).toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="bar">
        <h2>Clients</h2>
        <input className="search" placeholder="Search name or GSTIN" value={q} onChange={(x) => setQ(x.target.value)} />
        <button className="primary" onClick={() => setAdding(true)}>+ New client</button>
      </div>
      {e && <div className="error">{e}</div>}
      {adding && <NewClient onDone={(id) => { setAdding(false); load(); if (id) go(`/client/${id}/${FYS[1]}`); }} />}
      <table className="grid">
        <thead><tr><th>Client</th><th>GSTIN</th><th>State</th>{FYS.map((f) => <th key={f}>FY {f}</th>)}</tr></thead>
        <tbody>
          {shown.map((c) => {
            const rets: Ret[] = JSON.parse(c.returns || "[]");
            return (
              <tr key={c.id}>
                <td><b>{c.name}</b>{c.legal_name && c.legal_name !== c.name && <div className="muted small">{c.legal_name}</div>}</td>
                <td className="mono">{c.gstin}</td><td>{c.state}</td>
                {FYS.map((fy) => {
                  const r = rets.find((x) => x.fy === fy);
                  const s = r?.summary ? JSON.parse(r.summary) : null;
                  return (
                    <td key={fy}>
                      <a href={`#/client/${c.id}/${fy}`} className={"pill " + (r ? "st-" + r.status.replace(/\s/g, "") : "st-none")}>{r ? r.status : "Start"}</a>
                      {s && <div className="small muted">{s.reviewCount} to review · DRC-03 ₹{inr(s.drcTotal)}<br />{fmtTime(r!.updated_at)}</div>}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {!shown.length && <tr><td colSpan={5} className="muted center">No clients yet. Add one to start.</td></tr>}
        </tbody>
      </table>
      {me.role !== "admin" && <p className="muted small">Ask an admin to archive clients.</p>}
    </div>
  );
}

function NewClient({ onDone }: { onDone: (id?: number) => void }) {
  const [f, setF] = useState({ name: "", gstin: "", legal_name: "", trade_name: "", state: "Tamil Nadu" }), [e, setE] = useState("");
  const set = (k: string) => (x: { target: { value: string } }) => setF({ ...f, [k]: x.target.value });
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setE("");
    try { const r = await api.post<{ id: number }>("/clients", f); onDone(r.id); } catch (x) { setE((x as Error).message); }
  };
  return (
    <form className="card row-form" onSubmit={submit}>
      <label>Client name*<input autoFocus value={f.name} onChange={set("name")} /></label>
      <label>GSTIN<input value={f.gstin} onChange={set("gstin")} maxLength={15} className="mono" /></label>
      <label>Legal name<input value={f.legal_name} onChange={set("legal_name")} /></label>
      <label>Trade name<input value={f.trade_name} onChange={set("trade_name")} /></label>
      <label>State<input value={f.state} onChange={set("state")} /></label>
      <div className="actions"><button className="primary">Create</button><button type="button" onClick={() => onDone()}>Cancel</button></div>
      {e && <div className="error">{e}</div>}
    </form>
  );
}
