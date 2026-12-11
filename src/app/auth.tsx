import { FormEvent, useState } from "react";
import { api, Me } from "./api";

export function Login({ onIn }: { onIn: (u: Me) => void }) {
  const [u, setU] = useState(""), [p, setP] = useState(""), [e, setE] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true); setE("");
    try { const r = await api.post<{ user: Me }>("/login", { username: u, password: p }); onIn(r.user); }
    catch (x) { setE((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="card auth" onSubmit={submit}>
      <h1>GST Annual Return</h1>
      <p className="muted">Year-end reconciliation, GSTR-9 and GSTR-9C</p>
      <label>Username<input autoFocus value={u} onChange={(x) => setU(x.target.value)} autoComplete="username" /></label>
      <label>Password<input type="password" value={p} onChange={(x) => setP(x.target.value)} autoComplete="current-password" /></label>
      {e && <div className="error">{e}</div>}
      <button className="primary" disabled={busy || !u || !p}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function Setup({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ token: "", username: "", full_name: "", password: "", confirm: "" });
  const [e, setE] = useState(""), [ok, setOk] = useState(false);
  const set = (k: string) => (x: { target: { value: string } }) => setF({ ...f, [k]: x.target.value });
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setE("");
    if (f.password !== f.confirm) return setE("Passwords do not match");
    try { await api.post("/setup", f); setOk(true); } catch (x) { setE((x as Error).message); }
  };
  if (ok) return <div className="card auth"><h1>Admin created</h1><p>Sign in with the new admin account.</p><button className="primary" onClick={onDone}>Go to sign in</button></div>;
  return (
    <form className="card auth" onSubmit={submit}>
      <h1>First-time setup</h1>
      <p className="muted">Create the administrator account. You need the setup token given at deployment.</p>
      <label>Setup token<input value={f.token} onChange={set("token")} /></label>
      <label>Admin username<input value={f.username} onChange={set("username")} autoComplete="username" /></label>
      <label>Full name<input value={f.full_name} onChange={set("full_name")} /></label>
      <label>Password (10+ characters, letters and digits)<input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" /></label>
      <label>Confirm password<input type="password" value={f.confirm} onChange={set("confirm")} autoComplete="new-password" /></label>
      {e && <div className="error">{e}</div>}
      <button className="primary">Create admin</button>
    </form>
  );
}

export function ChangePassword({ forced, onDone }: { forced?: boolean; onDone: () => void }) {
  const [f, setF] = useState({ current: "", password: "", confirm: "" }), [e, setE] = useState("");
  const set = (k: string) => (x: { target: { value: string } }) => setF({ ...f, [k]: x.target.value });
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setE("");
    if (f.password !== f.confirm) return setE("Passwords do not match");
    try { await api.post("/me/password", f); alert("Password changed. Please sign in again."); onDone(); } catch (x) { setE((x as Error).message); }
  };
  return (
    <form className="card auth" onSubmit={submit}>
      <h1>Change password</h1>
      {forced && <p className="muted">Your administrator set a temporary password. Choose your own to continue.</p>}
      <label>Current password<input type="password" value={f.current} onChange={set("current")} autoComplete="current-password" /></label>
      <label>New password (10+ characters, letters and digits)<input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" /></label>
      <label>Confirm new password<input type="password" value={f.confirm} onChange={set("confirm")} autoComplete="new-password" /></label>
      {e && <div className="error">{e}</div>}
      <button className="primary">Change password</button>
    </form>
  );
}
