import { fetchOverpass, parseElements, classify } from "../public/poi-core.js";
export { classify };
// Locali vicino alla palestra: posizione da OpenStreetMap (Nominatim) e locali da Overpass.
// Tutto gratuito; i risultati restano in cache nel KV per non pesare sui servizi pubblici.

const UA = "VolleyCalendar/1.0 (app genitori pallavolo; calendario-pallavolo.workers.dev)";

export const CATS = ["pizzeria", "ristorante", "osteria", "fastfood", "bar", "pub", "pasticceria", "enoteca", "circolo", "ludoteca"];

async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function getJson(url) {
  const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "it", accept: "application/json" } });
  if (!r.ok) return null;
  try { return await r.json(); } catch (e) { return null; } // a volte rispondono con una pagina d'errore
}

async function geocode(env, q) {
  const key = `geo:${await sha(q.toLowerCase())}`;
  const hit = await env.KV.get(key, "json");
  if (hit) return hit;
  let out = null, failed = false;
  // 1) Photon (OpenStreetMap, accetta le richieste dal server)
  try {
    const j = await getJson(`https://photon.komoot.io/api/?limit=1&lat=44.49&lon=11.34&q=${encodeURIComponent(q)}`);
    const c = j?.features?.[0]?.geometry?.coordinates;
    if (c) out = { lat: +c[1], lon: +c[0] }; else if (!j) failed = true;
  } catch (e) { failed = true; }
  // 2) Nominatim come riserva
  if (!out) {
    try {
      const j = await getJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&q=${encodeURIComponent(q)}`);
      if (j && j[0]) out = { lat: +j[0].lat, lon: +j[0].lon }; else if (!j) failed = true; else failed = false;
    } catch (e) {}
  }
  if (!out && failed) return { none: true }; // servizio non raggiungibile: non salvare in cache
  out = out || { none: true };
  await env.KV.put(key, JSON.stringify(out), { expirationTtl: out.none ? 86400 : 60 * 86400 });
  return out;
}

export async function findPoi(env, p) {
  const r = Math.min(5000, Math.max(200, parseInt(p.get("r"), 10) || 1000));
  let lat = parseFloat(p.get("lat")), lon = parseFloat(p.get("lon"));
  if (!isFinite(lat) || !isFinite(lon)) {
    const tries = [p.get("q2"), p.get("q")].map((x) => (x || "").trim()).filter(Boolean);
    let g = { none: true };
    for (const q of tries) { g = await geocode(env, q); if (!g.none) break; }
    if (g.none) return { error: "Non trovo la palestra sulla mappa", notFound: true };
    ({ lat, lon } = g);
  }
  const key = `poi:${lat.toFixed(4)},${lon.toFixed(4)},${r}`;
  const hit = await env.KV.get(key, "json");
  if (hit) return hit;
  const items = parseElements(await fetchOverpass(lat, lon, r, { "user-agent": UA }), lat, lon);
  const out = { lat, lon, r, items, at: Date.now() };
  await env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * 86400 });
  return out;
}
