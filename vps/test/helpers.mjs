import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.mjs";
import { createKv } from "../kv.mjs";

export const ORIGIN = "https://calendario.test";
export const listen = (h) => new Promise((ok) => { const s = http.createServer(h); s.listen(0, "127.0.0.1", () => ok(s)); });
export const quiet = { error() {}, log() {} };

export async function start(t, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cal-")), db = join(dir, "x.db"), kv = createKv(db);
  const app = createApp({ kv, db, origin: ORIGIN, log: quiet, ...opts });
  const s = await listen(app.handler), base = `http://127.0.0.1:${s.address().port}`;
  t.after(() => { s.close(); s.closeAllConnections(); kv.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  // chiamata HTTP diretta: globalThis.fetch nei test viene sostituito
  const call = (path, { method = "GET", body, headers = {} } = {}) => new Promise((ok, ko) => {
    const r = http.request(base + path, { method, headers, agent: false }, (res) => {
      const p = []; res.on("data", (c) => p.push(c)); res.on("end", () => { const text = Buffer.concat(p).toString(); ok({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }); });
    });
    r.on("error", ko); r.end(body && typeof body === "object" ? JSON.stringify(body) : body);
  });
  return { app, kv, call, db };
}
