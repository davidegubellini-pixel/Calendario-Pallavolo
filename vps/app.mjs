// Collega il codice originale (src/worker.js, scritto per Cloudflare) a un normale server HTTP.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import worker from "../src/worker.js";
import { cleanIcsToken, cleanSubscription, createLimiter } from "./guard.mjs";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
const sha = (x, f) => createHash("sha256").update(x).digest(f);

// I file si leggono una volta all'avvio: un percorso che non è nell'elenco non esiste.
function loadAssets(dir = PUBLIC) {
  const files = new Map(), inline = new Set(), all = createHash("sha256");
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const full = join(e.parentPath, e.name), ext = extname(e.name), body = readFileSync(full);
    all.update(e.name).update(body);
    files.set("/" + relative(dir, full).split(sep).join("/"), { body, type: TYPES[ext] || "application/octet-stream", etag: `"${sha(body, "hex").slice(0, 20)}"` });
    // script scritti dentro le pagine: solo questi sono autorizzati, riconosciuti dalla loro impronta
    if (ext === ".html") for (const m of body.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)) inline.add(sha(m[1], "base64"));
    if (ext === ".html" || ext === ".js") for (const m of body.toString().matchAll(/\son[a-z]+="([^"$]+)"/g)) inline.add(sha(m[1], "base64"));
  }
  files.set("/", files.get("/index.html"));
  // la copia senza rete sul telefono cambia nome da sola a ogni modifica, senza numeri da aggiornare a mano
  const sw = files.get("/sw.js"), body = Buffer.from(sw.body.toString().replace(/const CACHE = "[^"]*"/, `const CACHE = "pv-${all.digest("hex").slice(0, 12)}"`));
  files.set("/sw.js", { ...sw, body, etag: `"${sha(body, "hex").slice(0, 20)}"` });
  return { files, inline: [...inline].map((h) => `'sha256-${h}'`).join(" ") };
}

export function createApp({ kv, db, origin, net = {}, importTimeout = 20000, version = "", limiter = createLimiter(), log = console }) {
  const { files, inline } = loadAssets();
  const env = { KV: kv, VAPID_SUBJECT: origin, ASSETS: { fetch: async () => new Response("Pagina non trovata", { status: 404 }) } };
  const quiet = (p) => Promise.resolve(p).catch((e) => log.error("attività in secondo piano:", e.message));
  const security = {
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), payment=()",
    "content-security-policy": [
      "default-src 'self'", `script-src 'self' https://cdn.jsdelivr.net 'unsafe-hashes' ${inline}`, "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:",
      "connect-src 'self' https://cdn.jsdelivr.net https://nominatim.openstreetmap.org https://overpass-api.de https://overpass.kumi.systems https://maps.mail.ru",
      "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join("; "),
  };
  const fail = (status, error) => Response.json({ error }, { status });

  let importing = 0;
  function importTour(url) {
    if (importing >= 3) return fail(503, "Troppi import in corso: riprova tra un minuto");
    importing++;
    return new Promise((ok) => {
      const w = new Worker(new URL("./import-worker.mjs", import.meta.url), { workerData: { db, url, net }, resourceLimits: { maxOldGenerationSizeMb: 96 } });
      let done = false;
      const end = (r) => { if (done) return; done = true; importing--; clearTimeout(t); w.terminate(); ok(r); };
      const t = setTimeout(() => end(fail(422, "La pagina del torneo è troppo complessa da leggere")), importTimeout);
      w.once("message", (out) => end(Response.json(out, { status: out.error && !out.matches?.length ? 422 : 200 })));
      w.once("error", (e) => { log.error("import torneo:", e.message); end(fail(422, "Non riesco a leggere la pagina del torneo")); });
      w.once("exit", () => end(fail(422, "Non riesco a leggere la pagina del torneo")));
    });
  }

  // Limiti al minuto per indirizzo. Larghi: in palestra molte famiglie escono dallo stesso indirizzo.
  function limited(path, method, who) {
    if (path === "/api/archive/create") return !limiter("crea", who, 10, 3600000);
    if (path === "/api/import") return !limiter("import", who, 30) || !limiter("import", "tutti", 120);
    if (path === "/api/poi" || path === "/api/campionati") return !limiter("esterni", who, 60) || !limiter("esterni", "tutti", 300);
    if (method === "POST") return !limiter("scrittura", who, 60);
    return !limiter("lettura", who, 600);
  }

  async function route({ method, path, query, body, who }) {
    if (path === "/healthz") { await kv.get("vapid"); return Response.json({ ok: true, version }); }
    const api = path.startsWith("/api/"), cal = path.startsWith("/cal/");
    if (!api && !cal) {
      const f = method === "POST" ? null : files.get(path);
      return f ? new Response(f.body, { headers: { "content-type": f.type, etag: f.etag, "cache-control": "no-cache" } }) : new Response("Pagina non trovata", { status: 404 });
    }
    // servono solo a chi sviluppa
    if (path === "/api/debug" || path === "/api/run") return fail(404, "Non trovato");
    if (limited(path, method, who)) return fail(429, "Troppe richieste: riprova tra poco");
    if (path === "/api/import") return importTour(query.get("url"));

    const url = new URL(path, origin);
    url.search = query.toString();
    if (path === "/api/campionato" && query.get("fresh")) {
      // «Aggiorna» rilegge la FIPAV al massimo ogni 2 minuti per campionato, chiunque lo tocchi
      if (!limiter("fresh", query.get("id"), 1, 120000)) url.searchParams.delete("fresh");
    }
    if (path === "/api/subscribe" && method === "POST") {
      let clean = null;
      try { clean = cleanSubscription(JSON.parse(body)); } catch { /* non è JSON */ }
      if (!clean) return fail(400, "Iscrizione non valida");
      body = JSON.stringify(clean);
    }
    if (cal) {
      const m = path.match(/^\/cal\/([A-Za-z0-9_-]+)\.ics$/), token = m && cleanIcsToken(m[1]);
      if (!token) return fail(404, "Calendario non valido");
      url.pathname = `/cal/${token}.ics`;
    }
    const req = new Request(url, { method: method === "POST" ? "POST" : "GET", ...(method === "POST" ? { body, headers: { "content-type": "application/json" } } : {}) });
    return worker.fetch(req, env, { waitUntil: quiet });
  }

  function readBody(req, max) {
    return new Promise((ok) => {
      const parts = []; let n = 0;
      req.on("data", (c) => { n += c.length; if (n > max) ok(null); else parts.push(c); });
      req.on("end", () => ok(Buffer.concat(parts)));
      req.on("error", () => ok(null));
    });
  }

  // Solo Caddy raggiunge questo server: l'ultimo indirizzo dell'intestazione è quello che ha visto lui.
  function client(req) {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",").pop().trim();
    return ip.includes(":") && !ip.includes(".") ? ip.split(":").slice(0, 4).join(":") : ip;
  }

  async function handler(req, res) {
    let out;
    try {
      const { pathname, searchParams } = new URL(req.url.replace(/^\/+/, "/"), origin);
      if (!["GET", "HEAD", "POST"].includes(req.method)) out = fail(405, "Metodo non consentito");
      else {
        const max = pathname === "/api/archive/publish" ? 400 * 1024 : 128 * 1024;
        const body = req.method === "POST" ? await readBody(req, max) : undefined;
        if (body === null) { res.setHeader("connection", "close"); out = fail(413, "Richiesta troppo grande"); }
        else out = await route({ method: req.method, path: pathname, query: searchParams, body, who: client(req) });
      }
    } catch (e) {
      log.error("errore:", e.message);
      out = fail(500, "Errore del server");
    }
    const buf = Buffer.from(await out.arrayBuffer());
    const headers = { ...Object.fromEntries(out.headers), ...security };
    if (headers.etag && req.headers["if-none-match"]?.includes(headers.etag)) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(out.status, { ...headers, "content-length": buf.length });
    res.end(req.method === "HEAD" ? undefined : buf);
  }

  let running = null;
  function reminders() {
    running ??= (async () => {
      const jobs = [];
      await worker.scheduled({}, env, { waitUntil: (p) => jobs.push(p) });
      return (await Promise.all(jobs))[0];
    })().finally(() => { running = null; });
    return running;
  }

  return { handler, reminders, busy: () => running, ready: () => worker.fetch(new Request(new URL("/api/vapid", origin)), env, { waitUntil: quiet }) };
}
