import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { api, DEMO, Me } from "./api";
import { resetDemo } from "./demo";
import { Login, Setup, ChangePassword } from "./auth";
import { Clients } from "./clients";
import { Workspace } from "./workspace";
import { Users, Settings } from "./admin";

function useHash() {
  const [h, setH] = useState(location.hash.slice(1) || "/");
  useEffect(() => { const f = () => setH(location.hash.slice(1) || "/"); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h;
}

if (DEMO) {
  window.confirm = () => true;
  window.prompt = (_m?: string, d?: string) => d ?? "";
  window.alert = (m?: unknown) => { window.dispatchEvent(new CustomEvent("gst-note", { detail: String(m) })); };
}
function Note() {
  const [n, setN] = useState("");
  useEffect(() => { const f = (e: Event) => { setN((e as CustomEvent).detail); setTimeout(() => setN(""), 9000); }; addEventListener("gst-note", f); return () => removeEventListener("gst-note", f); }, []);
  return n ? <div className="note" role="status">{n}<button className="x" onClick={() => setN("")}>×</button></div> : null;
}
function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [needsSetup, setNeedsSetup] = useState(false);
  const route = useHash();
  const load = async () => {
    try { const r = await api.get<{ user: Me }>("/me"); setMe(r.user); }
    catch { setMe(null); try { setNeedsSetup((await api.get<{ needsSetup: boolean }>("/setup/status")).needsSetup); } catch { /* */ } }
  };
  useEffect(() => { load(); const f = () => setMe(null); addEventListener("gst-signed-out", f); return () => removeEventListener("gst-signed-out", f); }, []);
  if (me === undefined) return <div className="center muted">Loading…</div>;
  if (!me) return needsSetup ? <Setup onDone={() => { setNeedsSetup(false); }} /> : <Login onIn={setMe} />;
  if (me.must_change) return <ChangePassword forced onDone={() => setMe(null)} />;
  const logout = async () => { await api.post("/logout"); setMe(null); };
  let page;
  const m = /^\/client\/(\d+)\/(20\d{2}-\d{2})$/.exec(route);
  if (m) page = <Workspace key={route} clientId={+m[1]} fy={m[2]} me={me} />;
  else if (route === "/users" && me.role === "admin") page = <Users me={me} />;
  else if (route === "/settings") page = <Settings me={me} />;
  else if (route === "/password") page = <ChangePassword onDone={() => setMe(null)} />;
  else page = <Clients me={me} />;
  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/">GST Annual Return <span>GSTR-9 · 9C · Recon</span></a>
        <nav>
          <a href="#/">Clients</a>
          {me.role === "admin" && <a href="#/users">Users</a>}
          <a href="#/settings">Settings</a>
          <span className="who">{me.full_name || me.username}</span>
          <a href="#/password">Password</a>
          <button className="link" onClick={logout}>Sign out</button>
        </nav>
      </header>
      {DEMO && <div className="demo">Preview with dummy data: everything runs in this page, nothing is sent anywhere. Changes stay in this browser only. <button className="link" onClick={() => { resetDemo(); location.hash = "#/"; location.reload(); }}>Reset preview</button></div>}
      <Note />
      <main>{page}</main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
