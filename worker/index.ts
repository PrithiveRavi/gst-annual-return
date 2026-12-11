// Cloudflare Worker: API for the GST annual return tool (auth, clients, returns, files, assets).
// Static SPA is served by Workers static assets; /api/* runs here.
interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  SETUP_TOKEN?: string;
}
type User = { id: number; username: string; full_name: string | null; role: "admin" | "staff"; must_change: number };

const SESSION_HOURS = 12;
const MAX_FAILS = 5, LOCK_MIN = 15;
const now = () => Date.now();
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const randHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)).buffer);
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return hex(bits);
}
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const SEC_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};
const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...SEC_HEADERS, ...extra } });
const err = (status: number, message: string) => json({ error: message }, status);
const validPassword = (p: unknown) => typeof p === "string" && p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p);
const validFy = (fy: string) => /^20\d{2}-\d{2}$/.test(fy);
const cookie = (token: string, maxAge: number) => `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function audit(env: Env, user: number | null, action: string, detail?: unknown) {
  await env.DB.prepare("INSERT INTO audit_log (at, user_id, action, detail) VALUES (?, ?, ?, ?)").bind(now(), user, action, detail ? JSON.stringify(detail).slice(0, 2000) : null).run();
}
async function currentUser(req: Request, env: Env): Promise<User | null> {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.get("Cookie") || "");
  if (!m) return null;
  const th = await sha256(m[1]);
  const row = await env.DB.prepare("SELECT u.id, u.username, u.full_name, u.role, u.must_change, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND u.active = 1").bind(th).first<User & { expires_at: number }>();
  if (!row || row.expires_at < now()) return null;
  if (row.expires_at - now() < (SESSION_HOURS * 3600000) / 2) await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(now() + SESSION_HOURS * 3600000, th).run();
  return { id: row.id, username: row.username, full_name: row.full_name, role: row.role, must_change: row.must_change };
}
async function newSession(env: Env, userId: number) {
  const token = randHex(32);
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), userId, now() + SESSION_HOURS * 3600000, now()).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()).run();
  return token;
}
async function body<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { throw new HttpError(400, "Invalid JSON body"); }
}
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/^\/api/, "");
  const method = req.method;
  // CSRF: every state-changing request must carry the custom header (cannot be sent cross-site without CORS)
  if (method !== "GET" && method !== "HEAD" && req.headers.get("X-Requested-With") !== "gst-app") return err(403, "Missing request header");

  // ---------- setup & auth (no session needed)
  if (path === "/setup/status" && method === "GET") {
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    return json({ needsSetup: (c?.n || 0) === 0 });
  }
  if (path === "/setup" && method === "POST") {
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    if ((c?.n || 0) > 0) return err(409, "Setup already done");
    const b = await body<{ token: string; username: string; full_name?: string; password: string }>(req);
    if (!env.SETUP_TOKEN || !b.token || !safeEq(b.token, env.SETUP_TOKEN)) return err(403, "Invalid setup token");
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(b.username || "")) return err(400, "Username: 3-40 letters, digits, . _ -");
    if (!validPassword(b.password)) return err(400, "Password: at least 10 characters with letters and digits");
    const salt = randHex(16);
    const r = await env.DB.prepare("INSERT INTO users (username, full_name, pass_hash, pass_salt, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)").bind(b.username, b.full_name || null, await hashPassword(b.password, salt), salt, now()).run();
    await audit(env, r.meta.last_row_id as number, "setup_admin", { username: b.username });
    return json({ ok: true });
  }
  if (path === "/login" && method === "POST") {
    const b = await body<{ username: string; password: string }>(req);
    const u = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(b.username || "").first<Record<string, any>>(); // eslint-disable-line @typescript-eslint/no-explicit-any
    const generic = err(401, "Invalid username or password");
    if (!u || !u.active) { await hashPassword(b.password || "x", "00".repeat(16)); return generic; }
    if (u.locked_until && u.locked_until > now()) return err(429, `Account locked after failed attempts. Try again after ${new Date(u.locked_until).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}.`);
    const ok = safeEq(await hashPassword(b.password || "", u.pass_salt), u.pass_hash);
    if (!ok) {
      const fails = u.failed_count + 1;
      await env.DB.prepare("UPDATE users SET failed_count = ?, locked_until = ? WHERE id = ?").bind(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? now() + LOCK_MIN * 60000 : null, u.id).run();
      await audit(env, u.id, "login_failed");
      return generic;
    }
    await env.DB.prepare("UPDATE users SET failed_count = 0, locked_until = NULL WHERE id = ?").bind(u.id).run();
    const token = await newSession(env, u.id);
    await audit(env, u.id, "login");
    return json({ ok: true, user: { id: u.id, username: u.username, full_name: u.full_name, role: u.role, must_change: u.must_change } }, 200, { "Set-Cookie": cookie(token, SESSION_HOURS * 3600) });
  }

  const user = await currentUser(req, env);
  if (!user) return err(401, "Not signed in");
  const admin = () => { if (user.role !== "admin") throw new HttpError(403, "Admin only"); };

  if (path === "/logout" && method === "POST") {
    const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.get("Cookie") || "");
    if (m) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(m[1])).run();
    return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  }
  if (path === "/me" && method === "GET") return json({ user });
  if (path === "/me/password" && method === "POST") {
    const b = await body<{ current: string; password: string }>(req);
    const u = await env.DB.prepare("SELECT pass_hash, pass_salt FROM users WHERE id = ?").bind(user.id).first<{ pass_hash: string; pass_salt: string }>();
    if (!u || !safeEq(await hashPassword(b.current || "", u.pass_salt), u.pass_hash)) return err(400, "Current password is wrong");
    if (!validPassword(b.password)) return err(400, "Password: at least 10 characters with letters and digits");
    const salt = randHex(16);
    await env.DB.prepare("UPDATE users SET pass_hash = ?, pass_salt = ?, must_change = 0 WHERE id = ?").bind(await hashPassword(b.password, salt), salt, user.id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
    await audit(env, user.id, "password_changed");
    return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  }

  // ---------- users (admin)
  if (path === "/users" && method === "GET") {
    admin();
    const r = await env.DB.prepare("SELECT id, username, full_name, role, active, must_change, created_at, locked_until FROM users ORDER BY username").all();
    return json({ users: r.results });
  }
  if (path === "/users" && method === "POST") {
    admin();
    const b = await body<{ username: string; full_name?: string; password: string; role: string }>(req);
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(b.username || "")) return err(400, "Username: 3-40 letters, digits, . _ -");
    if (!validPassword(b.password)) return err(400, "Password: at least 10 characters with letters and digits");
    const role = b.role === "admin" ? "admin" : "staff";
    const salt = randHex(16);
    try {
      await env.DB.prepare("INSERT INTO users (username, full_name, pass_hash, pass_salt, role, must_change, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)").bind(b.username, b.full_name || null, await hashPassword(b.password, salt), salt, role, now()).run();
    } catch { return err(409, "Username already exists"); }
    await audit(env, user.id, "user_created", { username: b.username, role });
    return json({ ok: true });
  }
  let m = /^\/users\/(\d+)$/.exec(path);
  if (m && method === "PATCH") {
    admin();
    const id = +m[1];
    const b = await body<{ password?: string; role?: string; active?: boolean; full_name?: string }>(req);
    if (id === user.id && (b.active === false || (b.role && b.role !== "admin"))) return err(400, "You cannot disable or demote yourself");
    if (b.password !== undefined) {
      if (!validPassword(b.password)) return err(400, "Password: at least 10 characters with letters and digits");
      const salt = randHex(16);
      await env.DB.prepare("UPDATE users SET pass_hash = ?, pass_salt = ?, must_change = 1, failed_count = 0, locked_until = NULL WHERE id = ?").bind(await hashPassword(b.password, salt), salt, id).run();
      await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    }
    if (b.role) await env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(b.role === "admin" ? "admin" : "staff", id).run();
    if (b.full_name !== undefined) await env.DB.prepare("UPDATE users SET full_name = ? WHERE id = ?").bind(b.full_name, id).run();
    if (b.active !== undefined) {
      await env.DB.prepare("UPDATE users SET active = ? WHERE id = ?").bind(b.active ? 1 : 0, id).run();
      if (!b.active) await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    }
    await audit(env, user.id, "user_updated", { id, role: b.role, active: b.active, password: b.password !== undefined });
    return json({ ok: true });
  }

  // ---------- clients
  if (path === "/clients" && method === "GET") {
    const r = await env.DB.prepare(`SELECT c.*, (SELECT json_group_array(json_object('fy', r.fy, 'status', r.status, 'summary', r.summary, 'updated_at', r.updated_at)) FROM returns r WHERE r.client_id = c.id) AS returns
      FROM clients c WHERE c.archived = 0 ORDER BY c.name`).all();
    return json({ clients: r.results });
  }
  if (path === "/clients" && method === "POST") {
    const b = await body<{ name: string; gstin?: string; legal_name?: string; trade_name?: string; state?: string; notes?: string }>(req);
    if (!b.name || b.name.length > 200) return err(400, "Client name is required");
    const gstin = (b.gstin || "").toUpperCase().trim();
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return err(400, "GSTIN must be 15 characters");
    try {
      const r = await env.DB.prepare("INSERT INTO clients (name, gstin, legal_name, trade_name, state, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(b.name, gstin || null, b.legal_name || null, b.trade_name || null, b.state || null, b.notes || null, user.id, now()).run();
      await audit(env, user.id, "client_created", { name: b.name, gstin });
      return json({ id: r.meta.last_row_id });
    } catch { return err(409, "A client with this GSTIN already exists"); }
  }
  m = /^\/clients\/(\d+)$/.exec(path);
  if (m && method === "GET") {
    const c = await env.DB.prepare("SELECT * FROM clients WHERE id = ?").bind(+m[1]).first();
    if (!c) return err(404, "Client not found");
    const r = await env.DB.prepare("SELECT fy, status, summary, version, updated_at, (SELECT username FROM users WHERE id = updated_by) AS updated_by FROM returns WHERE client_id = ? ORDER BY fy DESC").bind(+m[1]).all();
    return json({ client: c, returns: r.results });
  }
  if (m && method === "PATCH") {
    const b = await body<Record<string, string>>(req);
    const fields = ["name", "gstin", "legal_name", "trade_name", "state", "notes"].filter((f) => b[f] !== undefined);
    if (b.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(b.gstin.toUpperCase())) return err(400, "GSTIN must be 15 characters");
    if (fields.length) await env.DB.prepare(`UPDATE clients SET ${fields.map((f) => `${f} = ?`).join(", ")} WHERE id = ?`).bind(...fields.map((f) => (f === "gstin" ? b[f].toUpperCase() : b[f])), +m[1]).run();
    await audit(env, user.id, "client_updated", { id: +m[1], fields });
    return json({ ok: true });
  }
  if (m && method === "DELETE") {
    admin();
    await env.DB.prepare("UPDATE clients SET archived = 1 WHERE id = ?").bind(+m[1]).run();
    await audit(env, user.id, "client_archived", { id: +m[1] });
    return json({ ok: true });
  }

  // ---------- returns (client x FY): data JSON in R2, summary in D1
  m = /^\/returns\/(\d+)\/(20\d{2}-\d{2})$/.exec(path);
  if (m) {
    const cid = +m[1], fy = m[2];
    if (!validFy(fy)) return err(400, "Bad FY");
    const key = `returns/${cid}/${fy}/data.json`;
    if (method === "GET") {
      const row = await env.DB.prepare("SELECT status, summary, version, updated_at FROM returns WHERE client_id = ? AND fy = ?").bind(cid, fy).first();
      const obj = await env.FILES.get(key);
      return json({ meta: row, data: obj ? await obj.json() : null });
    }
    if (method === "PUT") {
      const b = await body<{ data: unknown; summary?: unknown; status?: string; version?: number }>(req);
      const c = await env.DB.prepare("SELECT id FROM clients WHERE id = ?").bind(cid).first();
      if (!c) return err(404, "Client not found");
      const cur = await env.DB.prepare("SELECT version FROM returns WHERE client_id = ? AND fy = ?").bind(cid, fy).first<{ version: number }>();
      if (cur && b.version !== undefined && b.version !== cur.version) return err(409, "Someone else saved this return after you opened it. Reload to see their changes.");
      const text = JSON.stringify(b.data);
      if (text.length > 50 * 1024 * 1024) return err(413, "Data too large");
      await env.FILES.put(key, text, { httpMetadata: { contentType: "application/json" } });
      const v = (cur?.version || 0) + 1;
      const status = ["In progress", "Review", "Ready to file", "Filed"].includes(b.status || "") ? b.status : "In progress";
      await env.DB.prepare(`INSERT INTO returns (client_id, fy, status, summary, version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(client_id, fy) DO UPDATE SET status = excluded.status, summary = excluded.summary, version = excluded.version, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
        .bind(cid, fy, status, JSON.stringify(b.summary ?? null), v, user.id, now()).run();
      await audit(env, user.id, "return_saved", { cid, fy, v });
      return json({ ok: true, version: v });
    }
  }

  // ---------- files
  m = /^\/files\/(\d+)\/(20\d{2}-\d{2})$/.exec(path);
  if (m && method === "GET") {
    const r = await env.DB.prepare("SELECT f.id, f.kind, f.filename, f.size, f.uploaded_at, u.username AS uploaded_by FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE client_id = ? AND fy = ? ORDER BY uploaded_at DESC").bind(+m[1], m[2]).all();
    return json({ files: r.results });
  }
  if (m && method === "POST") {
    const kind = (url.searchParams.get("kind") || "source").slice(0, 40);
    const name = (url.searchParams.get("name") || "file").replace(/[^\w.\- ()]/g, "_").slice(0, 150);
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 60 * 1024 * 1024) return err(413, "File too large (max 60 MB)");
    const key = `files/${m[1]}/${m[2]}/${randHex(8)}-${name}`;
    await env.FILES.put(key, buf, { httpMetadata: { contentType: req.headers.get("Content-Type") || "application/octet-stream" } });
    const r = await env.DB.prepare("INSERT INTO files (client_id, fy, kind, filename, r2_key, size, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(+m[1], m[2], kind, name, key, buf.byteLength, user.id, now()).run();
    await audit(env, user.id, "file_uploaded", { cid: +m[1], fy: m[2], name, kind });
    return json({ id: r.meta.last_row_id });
  }
  m = /^\/files\/item\/(\d+)$/.exec(path);
  if (m) {
    const f = await env.DB.prepare("SELECT * FROM files WHERE id = ?").bind(+m[1]).first<{ r2_key: string; filename: string }>();
    if (!f) return err(404, "File not found");
    if (method === "GET") {
      const o = await env.FILES.get(f.r2_key);
      if (!o) return err(404, "File missing in storage");
      return new Response(o.body, { headers: { ...SEC_HEADERS, "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${f.filename.replace(/"/g, "")}"` } });
    }
    if (method === "DELETE") {
      await env.FILES.delete(f.r2_key);
      await env.DB.prepare("DELETE FROM files WHERE id = ?").bind(+m[1]).run();
      await audit(env, user.id, "file_deleted", { id: +m[1], name: f.filename });
      return json({ ok: true });
    }
  }

  // ---------- assets: recon template and GSTN offline tools
  if (path === "/assets" && method === "GET") {
    const r = await env.DB.prepare("SELECT kind, filename, version, uploaded_at FROM assets").all();
    return json({ assets: r.results });
  }
  m = /^\/assets\/(template|gstr9|gstr9c)$/.exec(path);
  if (m && method === "GET") {
    const a = await env.DB.prepare("SELECT * FROM assets WHERE kind = ?").bind(m[1]).first<{ r2_key: string; filename: string }>();
    if (!a) return err(404, "Not uploaded yet - an admin must upload it under Settings");
    const o = await env.FILES.get(a.r2_key);
    if (!o) return err(404, "Missing in storage");
    return new Response(o.body, { headers: { ...SEC_HEADERS, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(a.filename) } });
  }
  if (m && method === "POST") {
    admin();
    const name = (url.searchParams.get("name") || m[1]).replace(/[^\w.\- ()]/g, "_").slice(0, 150);
    const version = (url.searchParams.get("version") || "").slice(0, 40);
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 30 * 1024 * 1024) return err(413, "Too large");
    const key = `assets/${m[1]}/${randHex(6)}-${name}`;
    await env.FILES.put(key, buf);
    await env.DB.prepare("INSERT INTO assets (kind, filename, version, r2_key, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(kind) DO UPDATE SET filename = excluded.filename, version = excluded.version, r2_key = excluded.r2_key, uploaded_by = excluded.uploaded_by, uploaded_at = excluded.uploaded_at")
      .bind(m[1], name, version, key, user.id, now()).run();
    await audit(env, user.id, "asset_uploaded", { kind: m[1], name, version });
    return json({ ok: true });
  }
  if (path === "/audit" && method === "GET") {
    admin();
    const r = await env.DB.prepare("SELECT a.at, u.username, a.action, a.detail FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300").all();
    return json({ log: r.results });
  }
  return err(404, "Not found");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try { return await api(req, env, url); }
      catch (e) {
        if (e instanceof HttpError) return err(e.status, e.message);
        console.error(e);
        return err(500, "Server error");
      }
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
