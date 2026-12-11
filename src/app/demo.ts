// In-browser stand-in for the Worker API, used only by the preview build (VITE_DEMO=1).
// Data lives in memory (and this browser's localStorage when available); nothing leaves the page.
import sample from "../../test/sample.json";

type Store = { users: any[]; clients: any[]; returns: Record<string, { meta: any; data: any }>; files: any[]; log: any[]; seq: number }; // eslint-disable-line @typescript-eslint/no-explicit-any
const KEY = "gst-demo-v1";
let S: Store;
function load(): Store {
  try { const x = localStorage.getItem(KEY); if (x) return JSON.parse(x); } catch { /* */ }
  const now = Date.now();
  return {
    users: [{ id: 1, username: "demo.admin", full_name: "Demo Admin", role: "admin", active: 1, must_change: 0, created_at: now }],
    clients: [{ id: 1, name: "Demo Engineering Traders (dummy data)", gstin: "33AAAAA0000A1Z5", legal_name: "Demo Engineering Traders", trade_name: "DET", state: "Tamil Nadu", created_at: now }],
    returns: { "1|2024-25": { meta: { status: "Review", version: 1, updated_at: now }, data: sample } },
    files: [], log: [{ at: now, username: "demo.admin", action: "demo_started", detail: "" }], seq: 10,
  };
}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage unavailable */ } };
export function resetDemo() { try { localStorage.removeItem(KEY); } catch { /* */ } S = load(); }

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
class E extends Error { constructor(public status: number, m: string) { super(m); } }

export async function demoRequest(method: string, path: string, body?: unknown): Promise<unknown> {
  if (!S) S = load();
  const b = (body || {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const me = S.users[0];
  let m: RegExpExecArray | null;
  if (path === "/me") return { user: me };
  if (path === "/setup/status") return { needsSetup: false };
  if (path === "/login") return { user: me };
  if (path === "/logout") throw new E(400, "Sign-out is disabled in the preview.");
  if (path === "/me/password") throw new E(400, "Password changes are disabled in the preview.");
  if (path === "/clients" && method === "GET")
    return { clients: S.clients.map((c) => ({ ...c, returns: JSON.stringify(Object.entries(S.returns).filter(([k]) => k.startsWith(c.id + "|")).map(([k, r]) => ({ fy: k.split("|")[1], status: r.meta.status, summary: r.meta.summary ? JSON.stringify(r.meta.summary) : null, updated_at: r.meta.updated_at }))) })) };
  if (path === "/clients" && method === "POST") {
    if (!b.name) throw new E(400, "Client name is required");
    const id = ++S.seq; S.clients.push({ id, name: b.name, gstin: (b.gstin || "").toUpperCase(), legal_name: b.legal_name, trade_name: b.trade_name, state: b.state, created_at: Date.now() }); persist(); return { id };
  }
  if ((m = /^\/clients\/(\d+)$/.exec(path))) {
    const c = S.clients.find((x) => x.id === +m![1]);
    if (!c) throw new E(404, "Client not found");
    return { client: c, returns: [] };
  }
  if ((m = /^\/returns\/(\d+)\/(20\d{2}-\d{2})$/.exec(path))) {
    const k = `${m[1]}|${m[2]}`;
    if (method === "GET") return S.returns[k] ? clone(S.returns[k]) : { meta: null, data: null };
    const cur = S.returns[k];
    const v = (cur?.meta.version || 0) + 1;
    S.returns[k] = { meta: { status: b.status, version: v, updated_at: Date.now(), summary: b.summary }, data: b.data };
    S.log.unshift({ at: Date.now(), username: me.username, action: "return_saved", detail: k });
    persist(); return { ok: true, version: v };
  }
  if ((m = /^\/files\/(\d+)\/(20\d{2}-\d{2})/.exec(path))) {
    if (method === "GET") return { files: S.files.filter((f) => f.k === `${m![1]}|${m![2]}`) };
    const name = new URLSearchParams(path.split("?")[1] || "").get("name") || "file";
    const kind = new URLSearchParams(path.split("?")[1] || "").get("kind") || "source";
    S.files.unshift({ id: ++S.seq, k: `${m[1]}|${m[2]}`, kind, filename: name, size: (body as Blob)?.size || 0, uploaded_at: Date.now(), uploaded_by: me.username });
    persist(); return { id: S.seq };
  }
  if ((m = /^\/files\/item\/(\d+)$/.exec(path))) {
    if (method === "DELETE") { S.files = S.files.filter((f) => f.id !== +m![1]); persist(); return { ok: true }; }
    throw new E(400, "The preview keeps only file names, not file contents.");
  }
  if (path === "/assets") return { assets: [{ kind: "template", filename: "GST_Annual_Recon_Template.xlsx", version: "FY 2024-25", uploaded_at: Date.now() }, { kind: "gstr9", filename: "GSTR-9 Offline Tool (v2.2).xlsm", version: "v2.2", uploaded_at: Date.now() }, { kind: "gstr9c", filename: "GSTR_9C_Offline_Utility.xlsm", version: "v2.9", uploaded_at: Date.now() }] };
  if ((m = /^\/assets\/(template|gstr9c|gstr9)(?:$|\?)/.exec(path))) {
    if (method === "POST") throw new E(400, "Uploading tool versions is disabled in the preview.");
    const r = await fetch(`./files/${m[1]}.b64.txt`);
    if (!r.ok) throw new E(404, "File not available in the preview");
    const bin = atob((await r.text()).trim());
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  if (path === "/users" && method === "GET") return { users: S.users };
  if (path === "/users" || path.startsWith("/users/")) throw new E(400, "User management is disabled in the preview.");
  if (path === "/audit") return { log: S.log.slice(0, 100) };
  throw new E(404, "Not available in the preview");
}
