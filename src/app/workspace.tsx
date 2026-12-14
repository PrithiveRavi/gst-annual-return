import { useEffect, useMemo, useRef, useState } from "react";
import { compute, Result } from "../engine/engine";
import { ClientData, emptyData, HEADS, MONTHS, Month } from "../engine/types";
import { readTemplate, writeTemplate } from "../engine/template";
import { exportUtilities } from "../engine/utility";
import { buildMemo } from "../engine/memo";
import { guessMap, match2B, parse2B, parseGstr1Json, parseGstr3bJson, readTables, registerToItc, registerToSales, PurchMap, Table } from "../engine/importers";
import { api, download, fmtTime, inr, Me } from "./api";
import { detectAll, Detected, KIND_LABEL } from "../engine/smart";
import { REG_LABEL, RegType } from "../engine/registers";
import { activeAlerts, exposures } from "../engine/law";
import { AlertsTab } from "./alerts";
import { GridEditor, KeyedEditor, LongEditor } from "./editors";
import { Gstr9cView, Gstr9View, ReconView } from "./views";

type Client = { id: number; name: string; gstin: string | null; legal_name: string | null; trade_name: string | null; state: string | null };
const TABS = ["Setup", "Import", "Edit data", "Recon", "GSTR-9", "GSTR-9C", "Review & DRC-03", "Alerts & officer view", "2B matching", "Downloads & files"] as const;
type Tab = (typeof TABS)[number];
const STATUSES = ["In progress", "Review", "Ready to file", "Filed"];

function normalise(d: Partial<ClientData> | null): ClientData {
  const e = emptyData();
  if (!d) return e;
  return { ...e, ...d, cover: { ...e.cover, ...(d.cover || {}) }, R3_TaxPaid: { due_override: {}, ...(d.R3_TaxPaid || {}) }, Review_DRC03: { include: {}, rcm_excess: {}, ...(d.Review_DRC03 || {}) } } as ClientData;
}

export function Workspace({ clientId, fy, me }: { clientId: number; fy: string; me: Me }) {
  const [client, setClient] = useState<Client | null>(null);
  const [data, setData] = useState<ClientData | null>(null);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [status, setStatus] = useState("In progress");
  const [dirty, setDirty] = useState(false), [saving, setSaving] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("Setup");
  useEffect(() => {
    (async () => {
      try {
        const c = await api.get<{ client: Client }>(`/clients/${clientId}`);
        setClient(c.client);
        const r = await api.get<{ meta: { status: string; version: number } | null; data: ClientData | null }>(`/returns/${clientId}/${fy}`);
        const d = normalise(r.data);
        if (!r.data) Object.assign(d.cover, { client_name: c.client.name, gstin: c.client.gstin || "", legal_name: c.client.legal_name || c.client.name, trade_name: c.client.trade_name || "", state: c.client.state || "", fy, prepared_by: me.full_name || me.username });
        d.cover.fy = fy;
        setData(d); setVersion(r.meta?.version); setStatus(r.meta?.status || "In progress");
        if (!r.data) setTab("Setup");
      } catch (x) { setErr((x as Error).message); }
    })();
  }, [clientId, fy]);
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); } }; addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [dirty]);
  const res: Result | null = useMemo(() => { if (!data) return null; try { return compute(data); } catch (x) { console.error(x); return null; } }, [data]);
  const upd = (f: (d: ClientData) => void) => { setData((cur) => { const n = structuredClone(cur!); f(n); return n; }); setDirty(true); };
  const save = async (st = status) => {
    if (!data || !res) return;
    setSaving(true); setErr("");
    try {
      const summary = { reviewCount: res.reviewCount, drcTotal: HEADS.reduce((a, h) => a + res.drcTotal[h], 0), turnover: res.idx.g9["5N"].v.taxable };
      const r = await api.put<{ version: number }>(`/returns/${clientId}/${fy}`, { data, summary, status: st, version });
      setVersion(r.version); setDirty(false); setStatus(st); setMsg("Saved"); setTimeout(() => setMsg(""), 2500);
    } catch (x) { setErr((x as Error).message); } finally { setSaving(false); }
  };
  if (err && !data) return <div className="error">{err}</div>;
  if (!data || !client) return <div className="muted center">Loading…</div>;
  return (
    <div>
      <div className="bar sticky">
        <div><a href="#/" className="muted small">← Clients</a><h2>{client.name} <span className="muted">· FY {fy}</span></h2><div className="muted small mono">{client.gstin}</div></div>
        <div className="spacer" />
        {res && <div className={"badge " + (res.reviewCount ? "rev" : "ok")}>{res.reviewCount ? `${res.reviewCount} checks to review` : "All checks OK"}</div>}
        {res && (() => { const h = exposures(data, res).filter((e) => e.level === "high").length; return h ? <button className="badge rev link" onClick={() => setTab("Alerts & officer view")}>{h} high scrutiny exposures</button> : null; })()}
        <select value={status} onChange={(e) => { setStatus(e.target.value); setDirty(true); }}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        <button className="primary" disabled={saving} onClick={() => save()}>{saving ? "Saving…" : dirty ? "Save changes" : "Save"}</button>
        {msg && <span className="ok small">{msg}</span>}
      </div>
      {err && <div className="error">{err}</div>}
      <div className="tabs">{TABS.map((t) => <button key={t} className={t === tab ? "tab on" : "tab"} onClick={() => setTab(t)}>{t}</button>)}</div>
      {!res && <div className="error">The calculation failed on the current data - check the last import.</div>}
      {tab === "Setup" && <SetupTab d={data} upd={(f) => { upd(f); setDirty(true); }} res={res} />}
      {tab === "Import" && <ImportTab d={data} upd={(f) => { upd(f); setDirty(true); }} clientId={clientId} fy={fy} />}
      {tab === "Edit data" && <EditTab d={data} upd={(f) => { upd(f); setDirty(true); }} />}
      {tab === "Recon" && res && <ReconTab res={res} d={data} />}
      {tab === "GSTR-9" && res && <Gstr9View res={res} d={data} alerts={activeAlerts(data, res)} />}
      {tab === "GSTR-9C" && res && <Gstr9cView res={res} alerts={activeAlerts(data, res)} />}
      {tab === "Alerts & officer view" && res && <AlertsTab d={data} res={res} />}
      {tab === "Review & DRC-03" && res && <ReviewTab d={data} res={res} upd={(f) => { upd(f); setDirty(true); }} />}
      {tab === "2B matching" && <MatchTab d={data} upd={(f) => { upd(f); setDirty(true); }} />}
      {tab === "Downloads & files" && res && <DownloadTab d={data} res={res} clientId={clientId} fy={fy} me={me} />}
    </div>
  );
}

// ------------------------------------------------------------------ Setup
function SetupTab({ d, upd, res }: { d: ClientData; upd: (f: (d: ClientData) => void) => void; res: Result | null }) {
  const c = d.cover;
  const F = ({ k, label, kind = "text", opts, help }: { k: keyof typeof c; label: string; kind?: string; opts?: string[]; help?: string }) => (
    <label>{label}
      {opts ? <select value={String(c[k] ?? "")} onChange={(e) => upd((x) => { (x.cover as Record<string, unknown>)[k] = e.target.value; })}>{opts.map((o) => <option key={o}>{o}</option>)}</select>
        : <input type={kind} value={String(c[k] ?? "")} onChange={(e) => upd((x) => { (x.cover as Record<string, unknown>)[k] = kind === "number" ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value; })} />}
      {help && <span className="muted small">{help}</span>}
    </label>
  );
  return (
    <div className="two">
      <div className="card form">
        <h3>Client and return settings</h3>
        <F k="client_name" label="Client name" />
        <F k="gstin" label="GSTIN" />
        <F k="legal_name" label="Legal name" />
        <F k="trade_name" label="Trade name" />
        <F k="state" label="State" />
        <F k="aato" label="Aggregate annual turnover of PAN (Rs.)" kind="number" help="Decides GSTR-9 / 9C applicability" />
        <F k="freq" label="GSTR-3B frequency" opts={["Monthly", "QRMP"]} />
        <F k="basis" label="Part II (Tables 4 & 5) basis" opts={["Books", "GSTR-1"]} help="The other source is shown alongside for comparison" />
        <F k="itc_src" label="Table 6 break-up basis" opts={["Books", "3B"]} help="3B: 6B Inputs = 3B residual, so 6J is nil for 6B" />
        <F k="tol" label="Tolerance for checks (Rs.)" kind="number" />
        <F k="audit" label="Liable to audit under any Act?" opts={["Yes", "No"]} />
        <F k="prepared_by" label="Prepared by" />
      </div>
      {res && <div className="card">
        <h3>Applicability</h3>
        <dl className="kv">
          <dt>GSTR-9</dt><dd>{res.meta.gstr9}</dd>
          <dt>GSTR-9C</dt><dd>{res.meta.gstr9c}</dd>
          <dt>Due date</dt><dd>{res.meta.dueDate}</dd>
          <dt>Next-FY cut-off</dt><dd>{res.meta.cutoff} (s.16(4) ITC, s.34 credit notes, s.37 amendments)</dd>
          <dt>Format</dt><dd>{res.meta.formatNote}</dd>
        </dl>
        <h3>Data loaded</h3>
        <ul className="small">
          <li>Sales (books): {d.IN_Books_Sales.length} rows · GSTR-1: {d.IN_GSTR1.length} rows</li>
          <li>ITC register: {d.IN_Books_ITC.length} rows · HSN out/in: {d.IN_HSN_Out.length}/{d.IN_HSN_In.length}</li>
          <li>GSTR-3B months: {MONTHS.filter((m) => Object.keys(d.IN_GSTR3B[m] || {}).length).join(", ") || "none"}</li>
          <li>GSTR-2B months: {MONTHS.filter((m) => Object.keys(d.IN_GSTR2B[m] || {}).length).join(", ") || "none"}</li>
        </ul>
        <p className="muted small">Order of work: Import → check Edit data → Recon → enter adjustments → Review & DRC-03 → Downloads.</p>
      </div>}
    </div>
  );
}

// ------------------------------------------------------------------ Import
async function fileBytes(f: File) { return new Uint8Array(await f.arrayBuffer()); }
function ImportTab({ d, upd, clientId, fy }: { d: ClientData; upd: (f: (d: ClientData) => void) => void; clientId: number; fy: string }) {
  const [log, setLog] = useState<string[]>([]);
  const [keepCopy, setKeepCopy] = useState(true);
  const [reg, setReg] = useState<{ kind: "sales" | "purchases"; tables: Table[]; name: string } | null>(null);
  const note = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} - ${s}`, ...l]);
  const store = async (f: File, kind: string) => { if (keepCopy) try { await api.upload(`/files/${clientId}/${fy}?kind=${kind}&name=${encodeURIComponent(f.name)}`, f); } catch (x) { note(`Could not store ${f.name}: ${(x as Error).message}`); } };
  const run = (kind: string, fn: (f: File) => Promise<void>) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    for (const f of files) { try { await fn(f); await store(f, kind); } catch (x) { note(`${f.name}: ${(x as Error).message}`); } }
  };
  const template = run("template", async (f) => {
    if (!confirm("Replace ALL data of this return with the uploaded template?")) return;
    const { data } = readTemplate(await fileBytes(f));
    data.cover.fy = fy;
    upd((x) => { Object.assign(x, data, { _twoB: x._twoB, _notes: x._notes }); });
    note(`${f.name}: template loaded (${data.IN_Books_Sales.length} sales rows, ${data.IN_Books_ITC.length} ITC rows)`);
  });
  const g1 = run("gstr1", async (f) => {
    const p = parseGstr1Json(JSON.parse(await f.text()));
    if (!p.month) throw new Error("return period not found");
    upd((x) => { x.IN_GSTR1 = x.IN_GSTR1.filter((r) => !(r.month === p.month && r.ref === "GSTR-1 JSON")).concat(p.rows); if (p.hsn.length) x.IN_HSN_Out = mergeHsn(x.IN_HSN_Out, p.hsn); });
    note(`${f.name}: GSTR-1 ${p.month} - ${p.rows.length} summary rows, ${p.hsn.length} HSN rows. ${p.warnings.join(" ")}`);
  });
  const g3 = run("gstr3b", async (f) => {
    const p = parseGstr3bJson(JSON.parse(await f.text()));
    if (!p.month) throw new Error("return period not found");
    upd((x) => { x.IN_GSTR3B[p.month!] = { ...(x.IN_GSTR3B[p.month!] || {}), ...p.vals }; });
    note(`${f.name}: GSTR-3B ${p.month} - ${Object.keys(p.vals).length} fields. ${p.warnings.join(" ")}`);
  });
  const g2 = run("gstr2b", async (f) => {
    const p = parse2B(await fileBytes(f));
    let month = p.month;
    if (!month) { const m = prompt(`${f.name}: tax period not found. Enter month (Apr..Mar):`) as Month | null; if (!m || !MONTHS.includes(m)) throw new Error("month not given"); month = m; }
    upd((x) => { x.IN_GSTR2B[month!] = p.grid; (x._twoB ||= {})[month!] = p.invoices; });
    note(`${f.name}: GSTR-2B ${month} - ${p.invoices.length} documents. ${p.warnings.join(" ")}`);
  });
  const register = (kind: "sales" | "purchases") => run(kind + "_register", async (f) => { setReg({ kind, tables: readTables(await fileBytes(f), f.name), name: f.name }); });
  return (
    <div>
      <label className="check"><input type="checkbox" checked={keepCopy} onChange={(e) => setKeepCopy(e.target.checked)} /> Keep a copy of each uploaded file in this return's file store</label>
      <SmartImport fy={fy} upd={upd} note={note} keep={async (name, bytes) => { if (keepCopy) try { await api.upload(`/files/${clientId}/${fy}?kind=source&name=${encodeURIComponent(name)}`, new Blob([bytes as BlobPart])); } catch (x) { note(`Could not store ${name}: ${(x as Error).message}`); } }} />
      <h3 className="sub">Other imports</h3>
      <div className="cards">
        <div className="card"><h3>Filled recon template</h3><p className="small muted">The Excel working file (GST_Annual_Recon_Template.xlsx) filled offline. Replaces all data.</p><input type="file" accept=".xlsx" onChange={template} /></div>
        <div className="card"><h3>GSTR-1 JSON (monthly)</h3><p className="small muted">Portal GSTR-1/IFF JSON. Replaces that month's GSTR-1 rows; HSN is added to Table 17.</p><input type="file" accept=".json" multiple onChange={g1} /></div>
        <div className="card"><h3>GSTR-3B JSON (monthly)</h3><p className="small muted">Portal GSTR-3B JSON. Fills that month; check payment and filing date in Edit data.</p><input type="file" accept=".json" multiple onChange={g3} /></div>
        <div className="card"><h3>GSTR-2B Excel (monthly)</h3><p className="small muted">Portal GSTR-2B .xlsx. Fills the 2B summary and keeps invoices for matching.</p><input type="file" accept=".xlsx" multiple onChange={g2} /></div>
        <div className="card"><h3>Sales register</h3><p className="small muted">Tally / ERP export (.xlsx or .csv). You map the columns next.</p><input type="file" accept=".xlsx,.csv" onChange={register("sales")} /></div>
        <div className="card"><h3>Purchase / ITC register</h3><p className="small muted">Tally / ERP export (.xlsx or .csv). You map the columns next.</p><input type="file" accept=".xlsx,.csv" onChange={register("purchases")} /></div>
      </div>
      {reg && <RegisterMapper reg={reg} onCancel={() => setReg(null)} onApply={(rows, mode) => {
        upd((x) => {
          if (reg.kind === "sales") x.IN_Books_Sales = mode === "replace" ? (rows as ClientData["IN_Books_Sales"]) : x.IN_Books_Sales.concat(rows as ClientData["IN_Books_Sales"]);
          else x.IN_Books_ITC = mode === "replace" ? (rows as ClientData["IN_Books_ITC"]) : x.IN_Books_ITC.concat(rows as ClientData["IN_Books_ITC"]);
        });
        note(`${reg.name}: ${rows.length} rows ${mode === "replace" ? "loaded (replaced)" : "appended"} to ${reg.kind === "sales" ? "sales (books)" : "ITC register"}`);
        setReg(null);
      }} />}
      <p className="muted small">The readers follow the portal layouts of GSTR-1/3B PDF and JSON and GSTR-2B Excel. Check the first import of each kind against the portal figures; anything not recognised is reported below.</p>
      <div className="log">{log.map((l, i) => <div key={i}>{l}</div>)}</div>
    </div>
  );
}
function SmartImport({ fy, upd, note, keep }: { fy: string; upd: (f: (d: ClientData) => void) => void; note: (s: string) => void; keep: (name: string, bytes: Uint8Array) => Promise<void> }) {
  const [items, setItems] = useState<Detected[]>([]), [busy, setBusy] = useState(""), [drag, setDrag] = useState(false);
  const raw = useRef<{ name: string; bytes: Uint8Array }[]>([]);
  const take = async (list: FileList | File[]) => {
    const files = [...list];
    if (!files.length) return;
    setBusy(`Reading ${files.length} file${files.length > 1 ? "s" : ""}…`);
    try {
      const loaded = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      raw.current.push(...loaded);
      const { pdfLines } = await import("../engine/pdfload");
      const det = await detectAll(loaded, fy, pdfLines);
      setItems((cur) => [...cur, ...det]);
    } catch (x) { note(`Import failed: ${(x as Error).message}`); }
    finally { setBusy(""); }
  };
  const apply = async () => {
    const sel = items.filter((i) => i.include && i.apply);
    upd((x) => { for (const i of sel) note(i.apply!(x)); });
    for (const f of raw.current) await keep(f.name, f.bytes);
    raw.current = [];
    setItems([]);
  };
  const n = items.filter((i) => i.include && i.apply).length;
  return (
    <div className={"card drop" + (drag ? " on" : "")} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files); }}>
      <h3>Import returns - drop files or a ZIP here</h3>
      <p className="small muted">Returns: GSTR-1, GSTR-3B and GSTR-9 (portal PDF or JSON), GSTR-2B (portal Excel or your consolidated workbook), GSTR-9 Table 8A file, GSTR-7 TDS. Books: Tally / ERP registers - sales, purchase, debit note, credit note, sales / purchase return, journal, advance receipt (.xlsx or .xls, ledger-wise columns are read automatically). The filled recon template, or a ZIP folder of any of these. Each file is identified and shown below before anything is changed.</p>
      <label className="btn primary">Choose files or ZIP<input type="file" multiple hidden accept=".pdf,.json,.xlsx,.xlsm,.csv,.zip" onChange={(e) => { const f = e.target.files; if (f) take(f); e.target.value = ""; }} /></label>
      {busy && <span className="muted small"> {busy}</span>}
      {items.length > 0 && <>
        <div className="scroll"><table className="grid small">
          <thead><tr><th>Use</th><th className="l">File</th><th>Read as</th><th>FY</th><th className="l">Months</th><th className="l">What was found</th></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}>
              <td><input type="checkbox" disabled={!i.apply} checked={i.include && !!i.apply} onChange={(e) => setItems((cur) => cur.map((x) => (x.id === i.id ? { ...x, include: e.target.checked } : x)))} /></td>
              <td className="l">{i.file}</td>
              <td>{i.regType && i.reparse
                ? <select value={i.regType} onChange={(e) => setItems((cur) => cur.map((x) => (x.id === i.id ? { ...x.reparse!(e.target.value as RegType), id: x.id } : x)))}>{Object.entries(REG_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : KIND_LABEL[i.kind]}<div className="muted">{i.format}</div></td><td>{i.fy || ""}</td>
              <td className="l">{i.months.join(", ")}</td>
              <td className="l">{i.summary}{i.warnings.map((w, k) => <div key={k} className="warn">{w}</div>)}</td>
            </tr>))}</tbody>
        </table></div>
        <div className="actions"><button className="primary" disabled={!n} onClick={apply}>Apply {n} file{n === 1 ? "" : "s"}</button><button onClick={() => { setItems([]); raw.current = []; }}>Clear</button></div>
      </>}
    </div>
  );
}
function mergeHsn(a: ClientData["IN_HSN_Out"], b: ClientData["IN_HSN_Out"]) {
  const m = new Map(a.map((r) => [`${r.hsn}|${r.uqc}|${r.rate}`, { ...r }]));
  for (const r of b) {
    const k = `${r.hsn}|${r.uqc}|${r.rate}`, cur = m.get(k);
    if (!cur) m.set(k, { ...r });
    else for (const f of ["qty", "taxable", "igst", "cgst", "sgst", "cess"] as const) cur[f] = (Number(cur[f]) || 0) + (Number(r[f]) || 0);
  }
  return [...m.values()];
}

function RegisterMapper({ reg, onCancel, onApply }: { reg: { kind: "sales" | "purchases"; tables: Table[]; name: string }; onCancel: () => void; onApply: (rows: unknown[], mode: "replace" | "append") => void }) {
  const [ti, setTi] = useState(0);
  const t = reg.tables[ti];
  const [map, setMap] = useState<PurchMap>(() => guessMap(t.headers));
  const [defs, setDefs] = useState({ nature: "DOM", type: "Inputs", elig: "ELIGIBLE" });
  useEffect(() => setMap(guessMap(t.headers)), [ti]);
  const fields: [keyof PurchMap, string][] = [["date", "Date (gives month)*"], ["gstin", "GSTIN"], ["inv", "Invoice / voucher no"], ["name", "Party name"], ["vtype", "Voucher type (sales: credit/debit/export)"], ["taxable", "Taxable value*"], ["igst", "IGST"], ["cgst", "CGST"], ["sgst", "SGST/UTGST"], ["cess", "Cess"], ["rate", "Rate % (optional)"], ["hsn", "HSN (optional)"]];
  const preview = useMemo(() => (reg.kind === "sales" ? registerToSales(t, map) : registerToItc(t, map, defs)), [t, map, defs]);
  return (
    <div className="card">
      <h3>Map columns - {reg.name}</h3>
      {reg.tables.length > 1 && <label>Sheet <select value={ti} onChange={(e) => setTi(+e.target.value)}>{reg.tables.map((x, i) => <option key={i} value={i}>{x.sheet} ({x.rows.length} rows)</option>)}</select></label>}
      <div className="mapgrid">
        {fields.map(([k, label]) => (
          <label key={k}>{label}<select value={map[k] ?? ""} onChange={(e) => setMap({ ...map, [k]: e.target.value === "" ? undefined : +e.target.value })}>
            <option value="">(none)</option>{t.headers.map((h, j) => <option key={j} value={j}>{h}</option>)}</select></label>
        ))}
        {reg.kind === "purchases" && <>
          <label>Nature for all rows<select value={defs.nature} onChange={(e) => setDefs({ ...defs, nature: e.target.value })}>{["DOM", "RCM_URD", "RCM_REG", "IMP_G", "IMP_S", "ISD"].map((o) => <option key={o}>{o}</option>)}</select></label>
          <label>Type for all rows<select value={defs.type} onChange={(e) => setDefs({ ...defs, type: e.target.value })}>{["Inputs", "Capital Goods", "Input Services"].map((o) => <option key={o}>{o}</option>)}</select></label>
          <label>Eligibility<select value={defs.elig} onChange={(e) => setDefs({ ...defs, elig: e.target.value })}>{["ELIGIBLE", "BLK_17_5", "INELIG_OTHER"].map((o) => <option key={o}>{o}</option>)}</select></label>
        </>}
      </div>
      <p className="small">{preview.rows.length} rows will be imported, {preview.skipped} skipped (no date or no amount). {reg.kind === "sales" ? "Codes: GSTIN → B2B, none → B2C, voucher type 'credit'/'debit'/'export' → CN/DN/export, no tax → NIL. Review in Edit data." : "'Availed in 3B' is set to the booking month - change it in Edit data where ITC was taken in another month."}</p>
      <div className="scroll"><table className="grid num small"><thead><tr>{Object.keys(preview.rows[0] || {}).map((k) => <th key={k}>{k}</th>)}</tr></thead>
        <tbody>{preview.rows.slice(0, 5).map((r, i) => <tr key={i}>{Object.values(r).map((v, j) => <td key={j}>{typeof v === "number" ? inr(v, 2) : String(v ?? "")}</td>)}</tr>)}</tbody></table></div>
      <div className="actions"><button className="primary" disabled={!preview.rows.length} onClick={() => onApply(preview.rows, "replace")}>Replace existing rows</button><button disabled={!preview.rows.length} onClick={() => onApply(preview.rows, "append")}>Append</button><button onClick={onCancel}>Cancel</button></div>
    </div>
  );
}

// ------------------------------------------------------------------ Edit
function EditTab({ d, upd }: { d: ClientData; upd: (f: (d: ClientData) => void) => void }) {
  const subs = [["IN_Books_Sales", "Sales (books)"], ["IN_GSTR1", "GSTR-1"], ["IN_Books_ITC", "ITC register"], ["IN_GSTR3B", "GSTR-3B"], ["IN_GSTR2B", "GSTR-2B"], ["IN_EInv_EWB", "E-inv / EWB / TDS / TCS"], ["IN_HSN_Out", "HSN outward"], ["IN_HSN_In", "HSN inward"], ["IN_Adjustments", "Adjustments (GSTR-9)"], ["IN_Financials", "Financials (9C)"], ["R3", "3B due-date overrides"]] as const;
  const [s, setS] = useState<string>("IN_Books_Sales");
  return (
    <div>
      <div className="chips">{subs.map(([k, l]) => <button key={k} className={k === s ? "chip on" : "chip"} onClick={() => setS(k)}>{l}</button>)}</div>
      {(s === "IN_Books_Sales" || s === "IN_GSTR1" || s === "IN_Books_ITC" || s === "IN_HSN_Out" || s === "IN_HSN_In") && <LongEditor key={s} sheet={s} d={d} upd={upd} />}
      {(s === "IN_GSTR3B" || s === "IN_GSTR2B" || s === "IN_EInv_EWB") && <GridEditor key={s} sheet={s} d={d} upd={upd} />}
      {(s === "IN_Adjustments" || s === "IN_Financials") && <KeyedEditor key={s} sheet={s} d={d} upd={upd} />}
      {s === "R3" && <table className="grid edit"><thead><tr><th>Month</th><th>Due date override</th></tr></thead><tbody>{MONTHS.map((m) => <tr key={m}><td>{m}</td><td><input type="date" className="cell" value={d.R3_TaxPaid?.due_override?.[m] || ""} onChange={(e) => upd((x) => { (x.R3_TaxPaid!.due_override ||= {})[m] = e.target.value || undefined; })} /></td></tr>)}</tbody></table>}
    </div>
  );
}

function BooksBuildUp({ d }: { d: ClientData }) {
  const NEG = /^(CN_|AMD_.*_DN)/;
  const group = <T extends { remarks?: string; taxable?: number; igst?: number; cgst?: number; sgst?: number; cess?: number }>(rows: T[], sign: (r: T) => number) => {
    const m = new Map<string, { n: number; v: number; t: number; unc: number }>();
    for (const r of rows) {
      const k = (r.remarks || "").includes(" | ") ? r.remarks!.split(" | ")[0] : "Entered / template / other";
      const g = m.get(k) || { n: 0, v: 0, t: 0, unc: 0 };
      const sg = sign(r);
      g.n++; g.v += sg * (r.taxable || 0); g.t += sg * ((r.igst || 0) + (r.cgst || 0) + (r.sgst || 0) + (r.cess || 0));
      if (/month uncertain/.test(r.remarks || "")) g.unc++;
      m.set(k, g);
    }
    return [...m.entries()];
  };
  const s = group(d.IN_Books_Sales, (r) => (NEG.test(r.code) ? -1 : 1));
  const p = group(d.IN_Books_ITC, () => 1);
  if (!s.length && !p.length) return null;
  const T = ({ title, rows, vl, tl }: { title: string; rows: [string, { n: number; v: number; t: number; unc: number }][]; vl: string; tl: string }) => (
    <table className="grid num small"><thead><tr><th className="l">{title}</th><th>Rows</th><th>{vl}</th><th>{tl}</th><th>Month uncertain</th></tr></thead>
      <tbody>{rows.map(([k, g]) => <tr key={k}><td className="l">{k}</td><td>{g.n}</td><td className={g.v < 0 ? "neg" : ""}>{inr(g.v)}</td><td className={g.t < 0 ? "neg" : ""}>{inr(g.t)}</td><td className={g.unc ? "warnc" : ""}>{g.unc || ""}</td></tr>)}
        <tr className="tot"><td className="l">Books total used in the recon</td><td>{rows.reduce((a, [, g]) => a + g.n, 0)}</td><td>{inr(rows.reduce((a, [, g]) => a + g.v, 0))}</td><td>{inr(rows.reduce((a, [, g]) => a + g.t, 0))}</td><td>{rows.reduce((a, [, g]) => a + g.unc, 0) || ""}</td></tr></tbody></table>
  );
  return (
    <section className="block">
      <h3>Books build-up - what each register adds or deducts before the recon</h3>
      <p className="muted small">Credit notes and sales returns reduce turnover; debit notes to customers add to it. Debit notes / purchase returns to suppliers reduce ITC. These net figures are the "Books" columns in R1 and R2 and the books basis of GSTR-9 Part II.</p>
      <div className="two">{s.length > 0 && <T title="Turnover side (IN_Books_Sales)" rows={s} vl="Net taxable value" tl="Net output tax" />}{p.length > 0 && <T title="ITC side (IN_Books_ITC)" rows={p} vl="Net taxable value" tl="Net ITC" />}</div>
    </section>
  );
}

function ReconTab({ res, d }: { res: Result; d: ClientData }) {
  const [w, setW] = useState<"r1" | "r2" | "r3">("r1");
  return (
    <div>
      <BooksBuildUp d={d} />
      <div className="chips">{([["r1", "R1 Outward: Books vs GSTR-1 vs 3B"], ["r2", "R2 ITC: Books vs 2B vs 3B"], ["r3", "R3 Tax paid, interest, late fee"]] as const).map(([k, l]) => <button key={k} className={k === w ? "chip on" : "chip"} onClick={() => setW(k)}>{l}</button>)}</div>
      <ReconView res={res} which={w} />
    </div>
  );
}

// ------------------------------------------------------------------ Review
function ReviewTab({ d, res, upd }: { d: ClientData; res: Result; upd: (f: (d: ClientData) => void) => void }) {
  return (
    <div>
      <section className="block">
        <h3>Exception checks ({res.reviewCount} to review, tolerance ₹{inr(d.cover.tol ?? 100)})</h3>
        <table className="grid num">
          <thead><tr><th>#</th><th className="l">Check</th><th>Value 1</th><th>Value 2</th><th>Difference</th><th>Status</th><th className="l">What to do</th><th className="l">Your note (goes to memo)</th></tr></thead>
          <tbody>{res.checks.map((c) => (
            <tr key={c.no}><td>{c.no}</td><td className="l">{c.check}</td><td>{inr(c.v1)}</td><td>{inr(c.v2)}</td><td>{inr(c.diff)}</td><td className={c.status === "OK" ? "ok" : "rev"}>{c.status}</td><td className="l small">{c.action}</td>
              <td className="wide"><input className="cell l" value={d._notes?.obs?.[c.no] || ""} onChange={(e) => upd((x) => { ((x._notes ||= {}).obs ||= {})[c.no] = e.target.value; })} /></td></tr>
          ))}</tbody>
        </table>
      </section>
      <section className="block">
        <h3>DRC-03 working</h3>
        <table className="grid num">
          <thead><tr><th>#</th><th className="l">Item</th><th>IGST</th><th>CGST</th><th>SGST</th><th>Cess</th><th>Pay?</th><th className="l">Basis</th></tr></thead>
          <tbody>
            {res.drc.map((it) => (
              <tr key={it.no}><td>{it.no}</td><td className="l">{it.item}</td>
                {HEADS.map((h) => <td key={h}>{it.no === 5 ? <input className="cell" value={d.Review_DRC03?.rcm_excess?.[h] ?? ""} onChange={(e) => upd((x) => { (x.Review_DRC03!.rcm_excess ||= {})[h] = Number(e.target.value) || 0; })} /> : inr(it[h])}</td>)}
                <td><select value={it.include} onChange={(e) => upd((x) => { (x.Review_DRC03!.include ||= {})[String(it.no)] = e.target.value; })}><option>N</option><option>Y</option></select></td>
                <td className="l small">{it.basis}</td></tr>
            ))}
            <tr className="tot"><td /><td className="l">Tax to pay via DRC-03 (items marked Y)</td>{HEADS.map((h) => <td key={h}>{inr(res.drcTotal[h])}</td>)}<td /><td /></tr>
            <tr><td /><td className="l">Interest payment date <input type="date" value={d.Review_DRC03?.payment_date || ""} onChange={(e) => upd((x) => { x.Review_DRC03!.payment_date = e.target.value; })} /> - indicative interest @18% from 1-Oct</td>{HEADS.map((h) => <td key={h}>{inr(res.drcInterest[h])}</td>)}<td /><td /></tr>
          </tbody>
        </table>
      </section>
      <section className="block">
        <h3>Open points for the client (memo)</h3>
        <textarea rows={5} value={d._notes?.open || ""} onChange={(e) => upd((x) => { (x._notes ||= {}).open = e.target.value; })} placeholder="One point per line" />
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ 2B matching
function MatchTab({ d, upd }: { d: ClientData; upd: (f: (d: ClientData) => void) => void }) {
  const all = MONTHS.flatMap((m) => d._twoB?.[m] || []);
  const [r, setR] = useState<ReturnType<typeof match2B> | null>(null);
  if (!all.length) return <p className="muted">Upload GSTR-2B Excel files on the Import tab first. Invoice-level matching needs the ITC register with supplier GSTIN and invoice numbers.</p>;
  const run = () => { const copy = structuredClone(d.IN_Books_ITC); const out = match2B(copy, all); setR(out); upd((x) => { x.IN_Books_ITC = copy; }); };
  return (
    <div>
      <p>{all.length} documents from GSTR-2B across {MONTHS.filter((m) => d._twoB?.[m]?.length).length} months. Matching uses supplier GSTIN + invoice number (ignoring spaces, slashes, dashes and leading zeros), then GSTIN + taxable value within ₹1. It sets "In 2B" on each ITC register row.</p>
      <button className="primary" onClick={run}>Run matching</button>
      {r && <>
        <p><b>{r.matched}</b> matched · <b>{r.booksOnly.length}</b> in books but not in 2B · <b>{r.twoBOnly.length}</b> in 2B but not in books · <b>{r.valueDiff.length}</b> tax differences</p>
        <MiniTable title="In books, not in 2B (supplier not filed / wrong GSTIN)" rows={r.booksOnly.map((x) => [x.month, x.gstin, x.name, x.inv_no, x.taxable, (x.igst || 0) + (x.cgst || 0) + (x.sgst || 0)])} />
        <MiniTable title="In 2B, not in books (unbooked purchases / ITC not taken)" rows={r.twoBOnly.map((x) => [x.section, x.gstin, x.name, x.inv_no, x.taxable, x.igst + x.cgst + x.sgst])} />
        <MiniTable title="Tax differences (books - 2B)" rows={r.valueDiff.map((x) => [x.row.month, x.row.gstin, x.row.name, x.row.inv_no, x.row.taxable, x.diff])} />
      </>}
    </div>
  );
}
function MiniTable({ title, rows }: { title: string; rows: (string | number | undefined)[][] }) {
  return (
    <section className="block"><h3>{title} ({rows.length})</h3>
      <div className="scroll"><table className="grid num"><thead><tr><th>Month / section</th><th>GSTIN</th><th className="l">Name</th><th>Invoice</th><th>Taxable</th><th>Tax</th></tr></thead>
        <tbody>{rows.slice(0, 300).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j === 2 ? "l" : ""}>{typeof v === "number" ? inr(v) : v}</td>)}</tr>)}</tbody></table></div>
      {rows.length > 300 && <p className="muted small">First 300 shown.</p>}
    </section>
  );
}

// ------------------------------------------------------------------ Downloads
type FileRow = { id: number; kind: string; filename: string; size: number; uploaded_at: number; uploaded_by: string };
function DownloadTab({ d, res, clientId, fy, me }: { d: ClientData; res: Result; clientId: number; fy: string; me: Me }) {
  const [files, setFiles] = useState<FileRow[]>([]), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [notes, setNotes] = useState<string[]>([]);
  const [editableOnly, setEditableOnly] = useState(false), [auditAct, setAuditAct] = useState(d._notes?.auditAct || "");
  const own9 = useRef<HTMLInputElement>(null), own9c = useRef<HTMLInputElement>(null);
  const load = () => api.get<{ files: FileRow[] }>(`/files/${clientId}/${fy}`).then((r) => setFiles(r.files)).catch(() => {});
  useEffect(() => { load(); }, []);
  const base = `${(d.cover.gstin || d.cover.client_name || "client").replace(/[^\w-]/g, "_")}_${fy}`;
  const keep = async (bytes: Uint8Array | Blob, name: string) => { try { await api.upload(`/files/${clientId}/${fy}?kind=output&name=${encodeURIComponent(name)}`, bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart])); load(); } catch { /* optional */ } };
  const act = (label: string, fn: () => Promise<void>) => async () => { setBusy(label); setErr(""); try { await fn(); } catch (x) { setErr((x as Error).message); } finally { setBusy(""); } };
  const recon = act("recon", async () => {
    const tpl = await api.bytes("/assets/template");
    const out = writeTemplate(tpl, d);
    download(out, `${base}_GST_Annual_Recon.xlsx`); await keep(out, `${base}_GST_Annual_Recon.xlsx`);
  });
  const util = act("util", async () => {
    const g9 = own9.current?.files?.[0] ? new Uint8Array(await own9.current.files[0].arrayBuffer()) : await api.bytes("/assets/gstr9");
    const g9c = own9c.current?.files?.[0] ? new Uint8Array(await own9c.current.files[0].arrayBuffer()) : await api.bytes("/assets/gstr9c");
    const out = exportUtilities(res, d, { gstr9: g9, gstr9c: g9c, editableOnly, auditAct });
    setNotes([...out.notes, ...Object.entries(out.skipped).map(([k, v]) => `${k}: ${v.length} locked cells kept (portal values)`)]);
    download(out.gstr9!, `GSTR9_${base}.xlsm`); await keep(out.gstr9!, `GSTR9_${base}.xlsm`);
    if (res.meta.gstr9c.startsWith("Mandatory") || confirm("GSTR-9C is not required for this AATO. Download the 9C utility anyway?")) { download(out.gstr9c!, `GSTR9C_${base}.xlsm`); await keep(out.gstr9c!, `GSTR9C_${base}.xlsm`); }
  });
  const memo = act("memo", async () => {
    const b = await buildMemo(res, d, { preparedBy: d.cover.prepared_by || me.full_name || me.username, openQuestions: d._notes?.open, observations: d._notes?.obs });
    download(b, `${base}_GST_Annual_Review_Memo.docx`); await keep(b, `${base}_GST_Annual_Review_Memo.docx`);
  });
  const json = () => download(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" }), `${base}_client_data.json`);
  return (
    <div>
      {err && <div className="error">{err}</div>}
      <div className="cards">
        <div className="card"><h3>Recon workbook (.xlsx)</h3><p className="small muted">The full working file with formulas (R1-R3, GSTR9, GSTR9C, Review). Excel recalculates on opening.</p><button className="primary" disabled={!!busy} onClick={recon}>{busy === "recon" ? "Building…" : "Download"}</button></div>
        <div className="card"><h3>GSTN offline tools (.xlsm)</h3>
          <p className="small muted">Pre-filled GSTR-9 Offline Tool and GSTR-9C Utility. Open in Excel on Windows → enable macros → Validate → Generate JSON.</p>
          <label className="small">Use my own tool file with the portal's GSTR-9 already imported (optional)<input type="file" accept=".xlsm" ref={own9} /></label>
          <label className="small">…and my own 9C utility (optional)<input type="file" accept=".xlsm" ref={own9c} /></label>
          <label className="check small"><input type="checkbox" checked={editableOnly} onChange={(e) => setEditableOnly(e.target.checked)} /> Fill editable cells only (keep portal values in locked cells)</label>
          <label className="small">Name of Act liable to audit (9C)<input value={auditAct} onChange={(e) => setAuditAct(e.target.value)} placeholder="Companies Act, 2013" /></label>
          <button className="primary" disabled={!!busy} onClick={util}>{busy === "util" ? "Filling…" : "Download GSTR-9 / 9C"}</button></div>
        <div className="card"><h3>Review memo (.docx)</h3><p className="small muted">Applicability, key figures, exceptions with your notes, DRC-03, 9C differences, open points, filing steps.</p><button className="primary" disabled={!!busy} onClick={memo}>{busy === "memo" ? "Writing…" : "Download"}</button></div>
        <div className="card"><h3>Data (.json)</h3><p className="small muted">All inputs in the skill's client_data.json layout - for backup or the Claude skill.</p><button onClick={json}>Download</button></div>
      </div>
      {notes.length > 0 && <div className="card"><h3>Export notes</h3><ul className="small">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>}
      <section className="block">
        <h3>Files stored for this return</h3>
        <table className="grid"><thead><tr><th className="l">File</th><th>Kind</th><th>Size</th><th>Uploaded</th><th>By</th><th /></tr></thead>
          <tbody>{files.map((f) => <tr key={f.id}><td className="l">{f.filename}</td><td>{f.kind}</td><td>{inr(Math.round(f.size / 1024))} KB</td><td>{fmtTime(f.uploaded_at)}</td><td>{f.uploaded_by}</td>
            <td><button onClick={async () => download(await api.bytes(`/files/item/${f.id}`), f.filename)}>Download</button>{" "}<button className="danger" onClick={async () => { if (confirm(`Delete ${f.filename}?`)) { await api.del(`/files/item/${f.id}`); load(); } }}>Delete</button></td></tr>)}
            {!files.length && <tr><td colSpan={6} className="muted center">No files yet.</td></tr>}</tbody></table>
      </section>
    </div>
  );
}
