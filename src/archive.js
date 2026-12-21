// Archivio online degli scouting: un codice per leggere, un PIN per pubblicare.
// Dati in KV: arch:<code> (info + PIN cifrato), archidx:<code> (elenco), scout:<code>:<id> (scouting completo).

const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // niente 0/O e 1/I per non confondersi
const MAX_SCOUT = 300 * 1024, MAX_ITEMS = 1000;

function rand(n, alph = ALPH) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => alph[x % alph.length]).join("");
}
async function sha(s) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...h].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const clean = (s, n = 80) => String(s || "").replace(/[<>]/g, "").trim().slice(0, n);

async function checkPin(env, code, pin) {
  const meta = await env.KV.get(`arch:${code}`, "json");
  if (!meta) return { err: "Archivio non trovato", status: 404 };
  const fails = +(await env.KV.get(`pinfail:${code}`)) || 0;
  if (fails >= 10) return { err: "Troppi tentativi sbagliati: riprova tra un'ora", status: 429 };
  if ((await sha(meta.salt + String(pin || ""))) !== meta.pin) {
    await env.KV.put(`pinfail:${code}`, String(fails + 1), { expirationTtl: 3600 });
    return { err: "PIN errato", status: 403 };
  }
  return { meta };
}

// Riassunto che va nell'elenco dell'archivio
function summary(s, id) {
  const sets = (s.sets || []).map((x) => `${x.us}-${x.them}`);
  return {
    id, level: s.level, date: clean(s.date, 10), camp: clean(s.camp, 40),
    us: clean(s.usName, 60), them: clean(s.themName, 60), sets,
    author: clean(s.author, 40), at: Date.now(),
  };
}

export async function handleArchive(request, env, path, json) {
  const url = new URL(request.url);
  if (path === "/api/archive/create" && request.method === "POST") {
    const { name } = await request.json();
    const nm = clean(name, 60);
    if (!nm) return json({ error: "Dai un nome all'archivio" }, 400);
    let code;
    for (let i = 0; i < 5; i++) { code = rand(8); if (!(await env.KV.get(`arch:${code}`))) break; }
    const pin = rand(6, "0123456789"), salt = rand(12);
    await env.KV.put(`arch:${code}`, JSON.stringify({ name: nm, salt, pin: await sha(salt + pin), created: Date.now() }));
    await env.KV.put(`archidx:${code}`, "[]");
    return json({ code, pin, name: nm });
  }
  if (path === "/api/archive/publish" && request.method === "POST") {
    const body = await request.text();
    if (body.length > MAX_SCOUT) return json({ error: "Scouting troppo grande" }, 413);
    const { code: c, pin, scout } = JSON.parse(body);
    const code = normCode(c);
    const chk = await checkPin(env, code, pin);
    if (chk.err) return json({ error: chk.err }, chk.status);
    if (!scout || ![1, 2, 3].includes(scout.level) || !Array.isArray(scout.sets)) return json({ error: "Scouting non valido" }, 400);
    const idx = (await env.KV.get(`archidx:${code}`, "json")) || [];
    // stesso scouting ripubblicato: sostituisce il precedente
    const id = scout.id && /^[A-Za-z0-9_-]{4,40}$/.test(scout.id) ? scout.id : rand(10);
    const rest = idx.filter((x) => x.id !== id);
    if (rest.length >= MAX_ITEMS) return json({ error: "Archivio pieno" }, 400);
    await env.KV.put(`scout:${code}:${id}`, JSON.stringify({ ...scout, id }));
    rest.unshift(summary(scout, id));
    await env.KV.put(`archidx:${code}`, JSON.stringify(rest));
    return json({ ok: true, id });
  }
  if (path === "/api/archive/delete" && request.method === "POST") {
    const { code: c, pin, id } = await request.json();
    const code = normCode(c);
    const chk = await checkPin(env, code, pin);
    if (chk.err) return json({ error: chk.err }, chk.status);
    const idx = ((await env.KV.get(`archidx:${code}`, "json")) || []).filter((x) => x.id !== id);
    await env.KV.put(`archidx:${code}`, JSON.stringify(idx));
    await env.KV.delete(`scout:${code}:${id}`);
    return json({ ok: true });
  }
  if (path === "/api/archive/check-pin" && request.method === "POST") {
    const { code: c, pin } = await request.json();
    const chk = await checkPin(env, normCode(c), pin);
    return chk.err ? json({ error: chk.err }, chk.status) : json({ ok: true });
  }
  const m = path.match(/^\/api\/archive\/([A-Za-z0-9-]{4,20})(?:\/([A-Za-z0-9_-]{4,40}))?$/);
  if (m && request.method === "GET") {
    const code = normCode(m[1]);
    const meta = await env.KV.get(`arch:${code}`, "json");
    if (!meta) return json({ error: "Archivio non trovato: controlla il codice" }, 404);
    if (m[2]) {
      const s = await env.KV.get(`scout:${code}:${m[2]}`, "json");
      return s ? json(s) : json({ error: "Scouting non trovato" }, 404);
    }
    return json({ code, name: meta.name, items: (await env.KV.get(`archidx:${code}`, "json")) || [] }, 200, { "cache-control": "no-store" });
  }
  return null;
}
