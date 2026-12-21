import { fetchOverpass, parseElements } from "/poi-core.js";
// "Nei dintorni": locali vicino alla palestra (dati OpenStreetMap tramite il Worker).
export const POI_CATS = [
  ["pizzeria", "🍕", "Pizzerie"],
  ["ristorante", "🍝", "Ristoranti"],
  ["osteria", "🍷", "Osterie e trattorie"],
  ["fastfood", "🥙", "Piadine e fast food"],
  ["bar", "☕", "Bar e caffetterie"],
  ["pub", "🍺", "Pub e birrerie"],
  ["pasticceria", "🧁", "Pasticcerie e gelaterie"],
  ["enoteca", "🥂", "Enoteche e aperitivi"],
  ["circolo", "🃏", "Circoli"],
  ["ludoteca", "🎲", "Ludoteche e giochi"],
];
export const POI_RADII = [300, 500, 1000, 2000, 3000, 5000];
const GQ = { pizzeria: "pizzerie", ristorante: "ristoranti", osteria: "osterie trattorie", fastfood: "piadinerie", bar: "bar caffetterie", pub: "pub", pasticceria: "pasticcerie", enoteca: "enoteche aperitivo", circolo: "circoli", ludoteca: "ludoteche" };
const cat = Object.fromEntries(POI_CATS.map(([k, e, l]) => [k, { e, l }]));
const cache = new Map();
let X; // contesto dall'app
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmtD = (d) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1).replace(".", ",")} km`);
const walk = (d) => { const m = Math.max(1, Math.round((d * 1.3) / 80)); return m <= 30 ? `${m} min a piedi` : `${Math.max(1, Math.round((d * 1.3) / 500))} min in auto`; };
const DAYS = { Mo: "Lun", Tu: "Mar", We: "Mer", Th: "Gio", Fr: "Ven", Sa: "Sab", Su: "Dom", PH: "festivi" };
const hours = (h) => h.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => DAYS[d]).replace(/\boff\b/g, "chiuso").replace(/;\s*/g, " · ");
const radius = () => X.S().poiR || 1000;
const cats = () => X.S().poiCats || POI_CATS.map((c) => c[0]);

function coordsFrom(u) {
  const m = String(u || "").match(/(?:query=|@|destination=|q=)(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i);
  return m ? { lat: +m[1], lon: +m[2] } : null;
}

// pulsante da mettere nelle schede partita
export function poiBtn(m, cls = "ghost") {
  if (!m.venue && !m.address && !m.maps) return "";
  const q = [m.venue, m.address].filter(Boolean).join(", ");
  return `<button type="button" class="btn sm ${cls}" data-poi data-q="${esc(q)}" data-q2="${esc(m.poiQ2 ?? m.address ?? "")}" data-v="${esc(m.venue || m.address || "palestra")}" data-maps="${esc(m.maps || "")}">🍽️ Nei dintorni</button>`;
}

function gmapsSearch(k, lat, lon) {
  const z = { 300: 17, 500: 16, 1000: 15, 2000: 14, 3000: 14, 5000: 13 }[radius()] || 15;
  return `https://www.google.com/maps/search/${encodeURIComponent(GQ[k])}/@${lat},${lon},${z}z`;
}

function itemHtml(it) {
  const c = cat[it.k];
  const q = encodeURIComponent([it.n, it.a || ""].filter(Boolean).join(", "));
  const place = it.a ? `https://www.google.com/maps/search/?api=1&query=${q}` : `https://www.google.com/maps/search/?api=1&query=${it.lat},${it.lon}`;
  const dir = `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}`;
  const web = it.w ? (/^https?:/i.test(it.w) ? it.w : "https://" + it.w) : "";
  return `<div class="poi" data-k="${it.k}">
    <div class="poi-ic">${c.e}</div>
    <div class="poi-tx">
      <a class="poi-n" href="${esc(place)}" target="_blank" rel="noopener">${esc(it.n)}</a>
      <div class="poi-m">${c.l} · <b>${fmtD(it.d)}</b> · ${walk(it.d)}</div>
      ${it.a ? `<div class="poi-m">${esc(it.a)}</div>` : ""}
      ${it.h ? `<div class="poi-m">🕒 ${esc(hours(it.h))}</div>` : ""}
      <div class="poi-b">
        <a class="btn sm" href="${esc(dir)}" target="_blank" rel="noopener">🧭 Portami</a>
        ${it.tel ? `<a class="btn sm ghost" href="tel:${esc(it.tel.replace(/[^\d+]/g, ""))}">📞 Chiama</a>` : ""}
        ${web ? `<a class="btn sm ghost" href="${esc(web)}" target="_blank" rel="noopener">🌐 Sito</a>` : ""}
      </div>
    </div></div>`;
}

async function geoBrowser(list) {
  for (const q of list.filter(Boolean)) {
    const k = "pv-geo:" + q.toLowerCase();
    try { const hit = JSON.parse(localStorage.getItem(k) || "null"); if (hit) return hit; } catch (e) {}
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&q=${encodeURIComponent(q)}`, { headers: { accept: "application/json" } });
      const a = await r.json();
      if (a && a[0]) { const g = { lat: +(+a[0].lat).toFixed(5), lon: +(+a[0].lon).toFixed(5) }; try { localStorage.setItem(k, JSON.stringify(g)); } catch (e) {} return g; }
    } catch (e) {}
  }
  return null;
}

async function openPoi(ds) {
  const r = radius(), sel = cats();
  X.openSheet(`Nei dintorni`, `<p class="muted small">Locali entro ${fmtD(r)} da <b>${esc(ds.v)}</b>. Raggio e tipi di locale si cambiano nelle Impostazioni.</p>
    <div id="poiBody"><div class="poi-load"><span class="spin"></span> Cerco i locali…</div></div>`);
  const c = coordsFrom(ds.maps);
  const qs = new URLSearchParams({ r });
  if (c) { qs.set("lat", c.lat); qs.set("lon", c.lon); } else { qs.set("q", ds.q); if (ds.q2) qs.set("q2", ds.q2); }
  const ask = async (qs) => {
    const key = qs.toString();
    if (cache.has(key)) return cache.get(key);
    const res = await fetch("/api/poi?" + key);
    const j = await res.json();
    if (!j.error) cache.set(key, j);
    return j;
  };
  let j;
  try { j = await ask(qs); } catch (e) { j = { error: "x" }; }
  if (j.error && !c) {
    // riserva: cerco la palestra direttamente dal telefono
    const g = await geoBrowser([ds.q2, ds.q]);
    if (g) { try { j = await ask(new URLSearchParams({ r, lat: g.lat, lon: g.lon })); } catch (e) { j = { error: "x" }; } }
    else if (j.error === "x" || !j.notFound) j = { error: "Servizio dei locali momentaneamente non raggiungibile." };
  }
  if (j.error && j.error !== "Non trovo la palestra sulla mappa") {
    // riserva: chiedo i locali direttamente dal telefono
    const g = c || await geoBrowser([ds.q2, ds.q]);
    if (g) {
      try {
        const items = parseElements(await fetchOverpass(g.lat, g.lon, r), g.lat, g.lon);
        j = { lat: g.lat, lon: g.lon, r, items };
        cache.set(qs.toString(), j);
      } catch (e) { j = { error: "x" }; }
    }
  }
  if (j.error === "x" || (j.error && /token|JSON|Overpass/i.test(j.error))) j = { error: "Servizio dei locali momentaneamente non raggiungibile. Riprova tra qualche minuto." };
  const body = document.getElementById("poiBody");
  if (!body) return;
  if (j.error) {
    const q = encodeURIComponent("ristoranti vicino a " + (ds.q || ds.v));
    body.innerHTML = `<p class="muted">${esc(j.error)}</p>
      <a class="btn sm" href="https://www.google.com/maps/search/${q}" target="_blank" rel="noopener">Cerca su Google Maps</a>`;
    return;
  }
  const items = j.items.filter((it) => sel.includes(it.k));
  const counts = {};
  items.forEach((it) => (counts[it.k] = (counts[it.k] || 0) + 1));
  const present = POI_CATS.filter(([k]) => counts[k]);
  let only = "";
  const draw = () => {
    const list = only ? items.filter((it) => it.k === only) : items;
    body.innerHTML = `
      ${present.length > 1 ? `<div class="filters poi-chips">
        <button type="button" class="chip ${only ? "" : "on"}" data-pk="" style="--c:var(--navy2, #20467F)">Tutti ${items.length}</button>
        ${present.map(([k, e, l]) => `<button type="button" class="chip ${only === k ? "on" : ""}" data-pk="${k}" style="--c:var(--navy2, #20467F)">${e} ${l} ${counts[k]}</button>`).join("")}
      </div>` : ""}
      ${list.length ? `<div class="poi-list">${list.slice(0, 60).map(itemHtml).join("")}</div>` :
        `<p class="muted">Nessun locale trovato entro ${fmtD(r)}. Prova ad allargare il raggio nelle Impostazioni.</p>`}
      <div class="poi-g"><span class="muted small">Cerca anche su Google Maps:</span>
        <div class="btns">${(only ? [only] : sel.slice(0, 4)).map((k) => `<a class="btn sm ghost" href="${esc(gmapsSearch(k, j.lat, j.lon))}" target="_blank" rel="noopener">${cat[k].e} ${cat[k].l}</a>`).join("")}</div></div>
      <p class="muted small poi-osm">Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>: alcuni locali possono mancare o avere orari non aggiornati.</p>`;
  };
  draw();
  document.getElementById("sheetBody").onclick = (e) => {
    const b = e.target.closest("[data-pk]");
    if (!b) return;
    e.preventDefault();
    only = b.dataset.pk;
    draw();
    document.getElementById("sheetBody").scrollTop = 0;
  };
}

function renderSettings() {
  const sel = cats();
  const rEl = document.getElementById("poiR"), cEl = document.getElementById("poiCats");
  if (!rEl) return;
  rEl.innerHTML = POI_RADII.map((r) => `<option value="${r}" ${r === radius() ? "selected" : ""}>${fmtD(r)}</option>`).join("");
  cEl.innerHTML = POI_CATS.map(([k, e, l]) => `<label class="toggle"><input type="checkbox" value="${k}" ${sel.includes(k) ? "checked" : ""}> ${e} ${l}</label>`).join("");
}

export function initPoi(ctx) {
  X = ctx;
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-poi]");
    if (!b) return;
    e.preventDefault();
    openPoi(b.dataset);
  });
  renderSettings();
  const rEl = document.getElementById("poiR"), cEl = document.getElementById("poiCats");
  if (!rEl) return;
  rEl.onchange = () => { X.S().poiR = +rEl.value; X.save(); X.toast(`Raggio: ${fmtD(+rEl.value)}`); };
  cEl.onchange = () => {
    const v = [...cEl.querySelectorAll("input:checked")].map((i) => i.value);
    if (!v.length) { X.toast("Scegli almeno un tipo di locale"); renderSettings(); return; }
    X.S().poiCats = v; X.save();
  };
}
