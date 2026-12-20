// Parte comune (telefono e server): query Overpass e classificazione dei locali OpenStreetMap.
export const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

export function overpassQuery(lat, lon, r) {
  const a = `(around:${r},${lat},${lon})`;
  return `[out:json][timeout:25];(
nwr${a}["amenity"~"^(restaurant|fast_food|cafe|bar|pub|biergarten|ice_cream|social_centre|community_centre|toy_library)$"];
nwr${a}["shop"~"^(pastry|confectionery|wine|games)$"];
nwr${a}["leisure"~"^(social_club|amusement_arcade|indoor_play)$"];
nwr${a}["club"];
);out center tags 400;`;
}

export function dist(a, b, c, d) {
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

export function parseElements(els, lat, lon) {
  const seen = new Set(), items = [];
  for (const e of els || []) {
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
  return items.sort((x, y) => x.d - y.d);
}

// prova i server Overpass uno dopo l'altro; scarta le risposte che non sono JSON
export async function fetchOverpass(lat, lon, r, headers = {}) {
  const body = "data=" + encodeURIComponent(overpassQuery(lat, lon, r));
  let last;
  for (const url of OVERPASS) {
    try {
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tm = ctl ? setTimeout(() => ctl.abort(), 20000) : 0;
      const res = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body, signal: ctl?.signal });
      clearTimeout(tm);
      const txt = await res.text();
      if (res.ok && txt.trim().startsWith("{")) return JSON.parse(txt).elements || [];
      last = new Error(`Overpass ${res.status}`);
    } catch (e) { last = e; }
  }
  throw last || new Error("Servizio locali non disponibile");
}
