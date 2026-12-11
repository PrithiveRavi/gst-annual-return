import { demoRequest } from "./demo";
export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
export const DEMO = import.meta.env.VITE_DEMO === "1";

async function req<T>(method: string, path: string, body?: unknown, raw?: { data: BodyInit; type: string }): Promise<T> {
  if (DEMO) {
    try { return (await demoRequest(method, path, raw ? raw.data : body)) as T; }
    catch (e) { throw new ApiError((e as { status?: number }).status || 500, (e as Error).message); }
  }
  const headers: Record<string, string> = { "X-Requested-With": "gst-app" };
  let b: BodyInit | undefined;
  if (raw) { headers["Content-Type"] = raw.type; b = raw.data; }
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; b = JSON.stringify(body); }
  const r = await fetch("/api" + path, { method, headers, body: b, credentials: "same-origin" });
  if (r.status === 401 && path !== "/login" && path !== "/me") { window.dispatchEvent(new Event("gst-signed-out")); }
  if (!r.ok) { let m = r.statusText; try { m = (await r.json()).error || m; } catch { /* */ } throw new ApiError(r.status, m); }
  const ct = r.headers.get("Content-Type") || "";
  return (ct.includes("application/json") ? r.json() : r.arrayBuffer()) as Promise<T>;
}
export const api = {
  get: <T>(p: string) => req<T>("GET", p),
  post: <T>(p: string, b?: unknown) => req<T>("POST", p, b ?? {}),
  put: <T>(p: string, b: unknown) => req<T>("PUT", p, b),
  patch: <T>(p: string, b: unknown) => req<T>("PATCH", p, b),
  del: <T>(p: string) => req<T>("DELETE", p),
  upload: <T>(p: string, data: BodyInit, type = "application/octet-stream") => req<T>("POST", p, undefined, { data, type }),
  bytes: async (p: string) => new Uint8Array(await req<ArrayBuffer>("GET", p)),
};
export type Me = { id: number; username: string; full_name: string | null; role: "admin" | "staff"; must_change: number };

export function download(data: Uint8Array | Blob, name: string, type = "application/octet-stream") {
  if (DEMO) { const size = data instanceof Blob ? data.size : data.byteLength; window.dispatchEvent(new CustomEvent("gst-note", { detail: `Built ${name} (${Math.round(size / 1024)} KB). Downloads are blocked inside this preview - on gst.taxchennai.org the file saves to your computer.` })); return; }
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
export const inr = (v: unknown, dec = 0) => (typeof v === "number" && isFinite(v) ? new Intl.NumberFormat("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v) : v === null || v === undefined ? "" : String(v));
export const fmtTime = (t: number | null | undefined) => (t ? new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "");
export const go = (p: string) => { location.hash = p; };
