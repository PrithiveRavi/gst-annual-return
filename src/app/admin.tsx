import { FormEvent, useEffect, useState } from "react";
import { api, fmtTime, Me } from "./api";
import { strFromU8, unzipSync } from "fflate";

type U = { id: number; username: string; full_name: string | null; role: string; active: number; must_change: number; created_at: number; locked_until: number | null };
export function Users({ me }: { me: Me }) {
  const [list, setList] = useState<U[]>([]), [e, setE] = useState(""), [f, setF] = useState({ username: "", full_name: "", password: "", role: "staff" });
  const load = () => api.get<{ users: U[] }>("/users").then((r) => setList(r.users)).catch((x) => setE(x.message));
  useEffect(() => { load(); }, []);
  const add = async (ev: FormEvent) => {
    ev.preventDefault(); setE("");
    try { await api.post("/users", f); setF({ username: "", full_name: "", password: "", role: "staff" }); load(); } catch (x) { setE((x as Error).message); }
  };
  const patch = async (id: number, b: Record<string, unknown>) => { try { await api.patch(`/users/${id}`, b); load(); } catch (x) { setE((x as Error).message); } };
  return (
    <div>
      <h2>Users</h2>
      {e && <div className="error">{e}</div>}
      <form className="card row-form" onSubmit={add}>
        <label>Username<input value={f.username} onChange={(x) => setF({ ...f, username: x.target.value })} /></label>
        <label>Full name<input value={f.full_name} onChange={(x) => setF({ ...f, full_name: x.target.value })} /></label>
        <label>Temporary password<input type="password" value={f.password} onChange={(x) => setF({ ...f, password: x.target.value })} autoComplete="new-password" /></label>
        <label>Role<select value={f.role} onChange={(x) => setF({ ...f, role: x.target.value })}><option value="staff">Staff</option><option value="admin">Admin</option></select></label>
        <div className="actions"><button className="primary">Add user</button></div>
        <p className="muted small">The user must change the temporary password at first sign-in. Passwords: 10+ characters with letters and digits.</p>
      </form>
      <table className="grid">
        <thead><tr><th className="l">Username</th><th className="l">Name</th><th>Role</th><th>Status</th><th>Created</th><th /></tr></thead>
        <tbody>{list.map((u) => (
          <tr key={u.id}><td className="l">{u.username}</td><td className="l">{u.full_name}</td><td>{u.role}</td>
            <td>{u.active ? (u.locked_until && u.locked_until > Date.now() ? "Locked" : u.must_change ? "Must change password" : "Active") : "Disabled"}</td><td>{fmtTime(u.created_at)}</td>
            <td>{u.id !== me.id && <>
              <button onClick={() => { const p = prompt(`New temporary password for ${u.username} (10+ chars, letters and digits):`); if (p) patch(u.id, { password: p }); }}>Reset password</button>{" "}
              <button onClick={() => patch(u.id, { role: u.role === "admin" ? "staff" : "admin" })}>{u.role === "admin" ? "Make staff" : "Make admin"}</button>{" "}
              <button className={u.active ? "danger" : ""} onClick={() => patch(u.id, { active: !u.active })}>{u.active ? "Disable" : "Enable"}</button></>}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

type A = { kind: string; filename: string; version: string; uploaded_at: number };
const KINDS: [string, string, string][] = [["template", "Recon template (.xlsx)", ".xlsx"], ["gstr9", "GSTR-9 Offline Tool (.xlsm)", ".xlsm"], ["gstr9c", "GSTR-9C Offline Utility (.xlsm)", ".xlsm"]];
export function Settings({ me }: { me: Me }) {
  const [assets, setAssets] = useState<A[]>([]), [log, setLog] = useState<{ at: number; username: string; action: string; detail: string }[]>([]), [e, setE] = useState(""), [busy, setBusy] = useState("");
  const load = () => { api.get<{ assets: A[] }>("/assets").then((r) => setAssets(r.assets)); if (me.role === "admin") api.get<{ log: typeof log }>("/audit").then((r) => setLog(r.log)).catch(() => {}); };
  useEffect(() => { load(); }, []);
  const up = (kind: string) => async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0]; ev.target.value = "";
    if (!f) return;
    setBusy(kind); setE("");
    try {
      let name = f.name, body: Blob = f, ver = "";
      if (/\.zip$/i.test(f.name)) {
        // GSTN tools come as a ZIP: take the workbook out and read the version from ReleaseNotes
        const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
        const wbName = Object.keys(files).find((n) => (kind === "template" ? /\.xlsx$/i : /\.xlsm$/i).test(n) && !/__MACOSX/.test(n));
        if (!wbName) throw new Error(`No ${kind === "template" ? ".xlsx" : ".xlsm"} file found in ${f.name}`);
        name = wbName.split("/").pop()!;
        body = new Blob([files[wbName] as BlobPart]);
        const rn = Object.keys(files).find((n) => /release ?notes/i.test(n));
        if (rn) ver = /Release\s+([\d.]+)\s*\(([^)]+)\)/i.exec(strFromU8(files[rn]))?.slice(1).join(" of ") || "";
      }
      const version = prompt("Version label (e.g. v2.2 / Aug 2026):", ver ? `v${ver}` : "") || ver;
      await api.upload(`/assets/${kind}?name=${encodeURIComponent(name)}&version=${encodeURIComponent(version)}`, body);
      load();
    } catch (x) { setE((x as Error).message); } finally { setBusy(""); }
  };
  return (
    <div>
      <h2>Settings</h2>
      {e && <div className="error">{e}</div>}
      <section className="block">
        <h3>Templates and GSTN offline tools</h3>
        <p className="muted small">When GSTN releases a new GSTR-9 / 9C offline tool, an admin uploads it here - the ZIP as downloaded from gst.gov.in → Downloads → Offline Tools, or the .xlsm inside it. Every user's export then uses the new version.</p>
        <table className="grid"><thead><tr><th className="l">File</th><th className="l">Current</th><th>Version</th><th>Uploaded</th><th /></tr></thead>
          <tbody>{KINDS.map(([k, label, acc]) => { const a = assets.find((x) => x.kind === k); return (
            <tr key={k}><td className="l">{label}</td><td className="l">{a?.filename || <span className="rev">not uploaded</span>}</td><td>{a?.version}</td><td>{fmtTime(a?.uploaded_at)}</td>
              <td>{me.role === "admin" ? <label className="btn">{busy === k ? "Uploading…" : "Upload new"}<input type="file" accept={acc + ",.zip"} hidden onChange={up(k)} /></label> : null}</td></tr>); })}</tbody></table>
      </section>
      {me.role === "admin" && <section className="block"><h3>Activity log (latest 300)</h3>
        <div className="scroll tall"><table className="grid small"><thead><tr><th>When</th><th>User</th><th>Action</th><th className="l">Detail</th></tr></thead>
          <tbody>{log.map((l, i) => <tr key={i}><td>{fmtTime(l.at)}</td><td>{l.username}</td><td>{l.action}</td><td className="l mono">{l.detail}</td></tr>)}</tbody></table></div></section>}
    </div>
  );
}
