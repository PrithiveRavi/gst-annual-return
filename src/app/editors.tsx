import { useState } from "react";
import meta from "../engine/meta.json";
import { ClientData, MONTHS, OUT_CODES, ITC_NATURES, ITC_TYPES, ELIG, CLAIM } from "../engine/types";
import { inr } from "./api";

type Upd = (f: (d: ClientData) => void) => void;
const toNum = (s: string) => { if (s.trim() === "") return null; const v = Number(s.replace(/,/g, "")); return isFinite(v) ? v : null; };

function NumCell({ v, on }: { v: unknown; on: (x: number | null) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <input className="cell" value={edit ?? (v === null || v === undefined || v === "" ? "" : inr(v, 2))}
      onFocus={() => setEdit(v === null || v === undefined ? "" : String(v))}
      onChange={(e) => setEdit(e.target.value)}
      onBlur={() => { if (edit !== null) on(toNum(edit)); setEdit(null); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

export function GridEditor({ sheet, d, upd }: { sheet: "IN_GSTR3B" | "IN_GSTR2B" | "IN_EInv_EWB"; d: ClientData; upd: Upd }) {
  const groups = (meta.grids as Record<string, { g: string; label: string; fields: { key: string; label: string }[] }[]>)[sheet];
  const [gi, setGi] = useState(0);
  const g = groups[gi];
  return (
    <div>
      <div className="chips">{groups.map((x, i) => <button key={x.g} className={i === gi ? "chip on" : "chip"} onClick={() => setGi(i)}>{x.label}</button>)}</div>
      <table className="grid num edit">
        <thead><tr><th>Month</th>{g.fields.map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
        <tbody>
          {MONTHS.map((m) => (
            <tr key={m}><td className="m">{m}</td>{g.fields.map((f) => {
              const v = d[sheet]?.[m]?.[f.key];
              const isDate = f.key.endsWith("filed_on");
              return <td key={f.key}>{isDate
                ? <input type="date" className="cell" value={(v as string) || ""} onChange={(e) => upd((x) => { ((x[sheet][m] ||= {}) as Record<string, unknown>)[f.key] = e.target.value || null; })} />
                : <NumCell v={v} on={(nv) => upd((x) => { ((x[sheet][m] ||= {}) as Record<string, unknown>)[f.key] = nv; })} />}</td>;
            })}</tr>
          ))}
          <tr className="tot"><td>Total</td>{g.fields.map((f) => <td key={f.key}>{f.key.endsWith("filed_on") ? "" : inr(MONTHS.reduce((a, m) => a + (Number(d[sheet]?.[m]?.[f.key]) || 0), 0))}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

type Col = { k: string; label: string; kind: "num" | "text" | "date" | string[] };
const SALES_COLS: Col[] = [{ k: "month", label: "Month", kind: [...MONTHS] }, { k: "code", label: "Code", kind: OUT_CODES.map((c) => c[0]) }, { k: "rate", label: "Rate %", kind: "num" }, { k: "hsn", label: "HSN", kind: "text" }, { k: "ref", label: "Ref", kind: "text" }, { k: "taxable", label: "Taxable", kind: "num" }, { k: "igst", label: "IGST", kind: "num" }, { k: "cgst", label: "CGST", kind: "num" }, { k: "sgst", label: "SGST", kind: "num" }, { k: "cess", label: "Cess", kind: "num" }, { k: "remarks", label: "Remarks", kind: "text" }];
const ITC_COLS: Col[] = [{ k: "month", label: "Month", kind: [...MONTHS] }, { k: "nature", label: "Nature", kind: ITC_NATURES }, { k: "type", label: "Type", kind: ITC_TYPES }, { k: "rate", label: "Rate %", kind: "num" }, { k: "elig", label: "Eligibility", kind: ELIG }, { k: "claim", label: "Availed in 3B", kind: CLAIM }, { k: "gstin", label: "Supplier GSTIN", kind: "text" }, { k: "name", label: "Supplier", kind: "text" }, { k: "inv_no", label: "Invoice", kind: "text" }, { k: "inv_date", label: "Date", kind: "date" }, { k: "taxable", label: "Taxable", kind: "num" }, { k: "igst", label: "IGST", kind: "num" }, { k: "cgst", label: "CGST", kind: "num" }, { k: "sgst", label: "SGST", kind: "num" }, { k: "cess", label: "Cess", kind: "num" }, { k: "in_2b", label: "In 2B", kind: ["", "Y", "N"] }, { k: "remarks", label: "Remarks", kind: "text" }];
const HSN_COLS: Col[] = [{ k: "hsn", label: "HSN", kind: "text" }, { k: "desc", label: "Description", kind: "text" }, { k: "uqc", label: "UQC", kind: "text" }, { k: "qty", label: "Qty", kind: "num" }, { k: "taxable", label: "Taxable", kind: "num" }, { k: "rate", label: "Rate %", kind: "num" }, { k: "igst", label: "IGST", kind: "num" }, { k: "cgst", label: "CGST", kind: "num" }, { k: "sgst", label: "SGST", kind: "num" }, { k: "cess", label: "Cess", kind: "num" }, { k: "conc", label: "Concessional", kind: ["No", "Yes"] }];
export const LONG_COLS = { IN_Books_Sales: SALES_COLS, IN_GSTR1: SALES_COLS, IN_Books_ITC: ITC_COLS, IN_HSN_Out: HSN_COLS, IN_HSN_In: HSN_COLS };

export function LongEditor({ sheet, d, upd }: { sheet: keyof typeof LONG_COLS; d: ClientData; upd: Upd }) {
  const cols = LONG_COLS[sheet];
  const rows = (d[sheet] || []) as unknown as Record<string, unknown>[];
  const [page, setPage] = useState(0), [filter, setFilter] = useState("");
  const PS = 100;
  const idx = rows.map((_, i) => i).filter((i) => !filter || JSON.stringify(rows[i]).toLowerCase().includes(filter.toLowerCase()));
  const pages = Math.max(1, Math.ceil(idx.length / PS));
  const set = (i: number, k: string, v: unknown) => upd((x) => { ((x[sheet] as unknown as Record<string, unknown>[])[i])[k] = v; });
  const totals = cols.filter((c) => c.kind === "num" && c.k !== "rate" && c.k !== "qty").map((c) => [c.k, idx.reduce((a, i) => a + (Number(rows[i][c.k]) || 0), 0)] as const);
  return (
    <div>
      <div className="bar">
        <input className="search" placeholder="Filter rows" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} />
        <span className="muted small">{idx.length} of {rows.length} rows · totals: {totals.map(([k, v]) => `${k} ${inr(v)}`).join(" · ")}</span>
        <button onClick={() => upd((x) => { (x[sheet] as unknown as Record<string, unknown>[]).push(sheet === "IN_Books_ITC" ? { month: "Apr", nature: "DOM", type: "Inputs", elig: "ELIGIBLE", claim: "Apr" } : sheet.startsWith("IN_HSN") ? { hsn: "", conc: "No" } : { month: "Apr", code: "B2B" }); })}>+ Row</button>
        {rows.length > 0 && <button className="danger" onClick={() => { if (confirm(`Delete all ${rows.length} rows of this table?`)) upd((x) => { (x[sheet] as unknown[]).length = 0; }); }}>Clear table</button>}
      </div>
      <div className="scroll tall">
        <table className="grid num edit">
          <thead><tr><th>#</th>{cols.map((c) => <th key={c.k}>{c.label}</th>)}<th /></tr></thead>
          <tbody>
            {idx.slice(page * PS, page * PS + PS).map((i) => (
              <tr key={i}><td className="muted">{i + 1}</td>{cols.map((c) => {
                const v = rows[i][c.k];
                return <td key={c.k}>{Array.isArray(c.kind)
                  ? <select className="cell" value={(v as string) ?? ""} onChange={(e) => set(i, c.k, e.target.value)}>{!c.kind.includes(String(v ?? "")) && <option>{String(v ?? "")}</option>}{c.kind.map((o) => <option key={o}>{o}</option>)}</select>
                  : c.kind === "num" ? <NumCell v={v} on={(nv) => set(i, c.k, nv)} />
                  : <input className="cell" type={c.kind === "date" ? "date" : "text"} value={(v as string) ?? ""} onChange={(e) => set(i, c.k, e.target.value)} />}</td>;
              })}<td><button className="x" title="Delete row" onClick={() => upd((x) => { (x[sheet] as unknown[]).splice(i, 1); })}>×</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className="pager">{Array.from({ length: pages }, (_, p) => <button key={p} className={p === page ? "chip on" : "chip"} onClick={() => setPage(p)}>{p + 1}</button>)}</div>}
    </div>
  );
}

type Sec = { title: string; fields: string[]; fkeys?: string[]; rows: { key: string; label: string }[] };
export function KeyedEditor({ sheet, d, upd }: { sheet: "IN_Adjustments" | "IN_Financials"; d: ClientData; upd: Upd }) {
  const secs = ((meta.sections as Record<string, Sec[]>)[sheet]).filter((s) => s.rows.length);
  const get = (key: string, f: string) => { const e = d[sheet]?.[key]; return e && typeof e === "object" ? (e as Record<string, unknown>)[f] : undefined; };
  const set = (key: string, f: string, v: unknown) => upd((x) => { const cur = x[sheet][key]; const o = cur && typeof cur === "object" ? cur : {}; (o as Record<string, unknown>)[f] = v; x[sheet][key] = o; });
  return (
    <div>
      {secs.map((s) => (
        <section key={s.title} className="block">
          <h3>{s.title}</h3>
          <table className="grid num edit">
            <thead><tr><th className="l">Particulars</th>{(s.fkeys || []).map((f, j) => <th key={f}>{s.fields[j] || f}</th>)}</tr></thead>
            <tbody>{s.rows.map((r) => (
              <tr key={r.key}><td className="l">{r.label}</td>{(s.fkeys || []).map((f) => <td key={f} className={f === "text" ? "wide" : ""}>{f === "text"
                ? <input className="cell l" value={(get(r.key, f) as string) || ""} onChange={(e) => set(r.key, f, e.target.value)} />
                : <NumCell v={get(r.key, f)} on={(nv) => set(r.key, f, nv)} />}</td>)}</tr>
            ))}</tbody>
          </table>
        </section>
      ))}
      {sheet === "IN_Adjustments" && (
        <section className="block"><h3>Remarks / basis for 7H and overrides</h3>
          <textarea rows={3} value={(get("remarks", "text") as string) || ""} onChange={(e) => set("remarks", "text", e.target.value)} /></section>
      )}
    </div>
  );
}
