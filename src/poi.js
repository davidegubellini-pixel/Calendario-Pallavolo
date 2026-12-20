// Locali vicino alla palestra: posizione da OpenStreetMap (Nominatim) e locali da Overpass.
// Tutto gratuito; i risultati restano in cache nel KV per non pesare sui servizi pubblici.

const UA = "VolleyCalendar/1.0 (app genitori pallavolo; calendario-pallavolo.workers.dev)";
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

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

function dist(a, b, c, d) {
  const R = 6371000, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

export function classify(t) {
  const n = (t.name || "").toLowerCase(), am = t.amenity, cu = (t.cuisine || "").toLowerCase();
  if (am === "toy_library" || t.leisure === "indoor_play" || t.leisure === "amusement_arcade" || t.shop === "games" || /ludotec/.test(n)) return "ludoteca";
  if (am === "social_centre" || am === "community_centre" || t.leisure === "social_club" || t.club || /circolo|\barci\b|\bacli\b/.test(n)) return "circolo";
  if (t.shop === "wine" || /enotec|wine|vineria|aperitiv|cocktail|lounge/.test(n) || /wine/.test(cu)) return "enoteca";
  if (t.shop === "pastry" || t.shop === "confectionery" || am === "ice_cream" || /pasticc|gelat/.test(n)) return "pasticceria";
  if ((am === "restaurant" || am === "fast_food") && (/pizza/.test(cu) || /pizz/.test(n))) return "pizzeria";
  if (am === "restaurant" && /osteria|trattoria|taverna|locanda|hostaria|agriturismo/.test(n)) return "osteria";
  if (am === "restaurant") return "ristorante";
  if (am === "fast_food") return "fastfood";
  if (am === "pub" || am === "biergarten" || /\bpub\b|birr|brew/.test(n)) return "pub";
  if (am === "cafe" || am === "bar") return "bar";
  return "";
}

function addr(t) {
  const s = [t["addr:street"] && [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" "), t["addr:city"]].filter(Boolean);
  return s.join(", ");
}

async function overpass(lat, lon, r) {
  const a = `(around:${r},${lat},${lon})`;
  const q = `[out:json][timeout:25];(
nwr${a}["amenity"~"^(restaurant|fast_food|cafe|bar|pub|biergarten|ice_cream|social_centre|community_centre|toy_library)$"];
nwr${a}["shop"~"^(pastry|confectionery|wine|games)$"];
nwr${a}["leisure"~"^(social_club|amusement_arcade|indoor_play)$"];
nwr${a}["club"];
);out center tags 400;`;
  let last;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "user-agent": UA, "content-type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) });
      if (res.ok) return (await res.json()).elements || [];
      last = new Error(`Overpass ${res.status}`);
    } catch (e) { last = e; }
  }
  throw last || new Error("Servizio locali non disponibile");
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
  const els = await overpass(lat, lon, r);
  const seen = new Set(), items = [];
  for (const e of els) {
    const t = e.tags || {};
    if (!t.name) continue;
    const k = classify(t);
    if (!k) continue;
    const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
    if (la == null) continue;
    const id = `${t.name.toLowerCase()}|${k}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ n: t.name, k, lat: +la.toFixed(6), lon: +lo.toFixed(6), d: dist(lat, lon, la, lo), a: addr(t),
      h: t.opening_hours || "", w: t.website || t["contact:website"] || "", tel: t.phone || t["contact:phone"] || "" });
  }
  items.sort((x, y) => x.d - y.d);
  const out = { lat, lon, r, items, at: Date.now() };
  await env.KV.put(key, JSON.stringify(out), { expirationTtl: 7 * 86400 });
  return out;
}
