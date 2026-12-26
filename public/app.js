// Calendario Pallavolo – app (PWA). Tutte le scelte restano salvate su questo telefono.
import { ART, ART_NAMES } from "/art.js";
import { initPoi, poiBtn } from "/poi.js";
import { phaseInfo, placement, isConcluded } from "/phase-core.js";
import { clubMatches, clubTeams, sameGame } from "/club-core.js";
import { initTours, tourRefs, tourMatches, toursPrefs, refreshTours } from "/tours.js";

const PALETTE = ["#E8505B", "#14A3A3", "#7B5CD6", "#F2A516", "#2E86DE", "#E15FA0", "#3BAA5C", "#8D6E63"];
const BOLOGNA = { b: "https://bologna.federvolley.it", s: "2450", c: "70", p: "17192" };
// Configurazione iniziale: i 4 campionati di Pallavolo Ozzano 2026/27.
const DEFAULT = {
  title: "Volley Calendar",
  refs: [
    { ...BOLOGNA, id: "94702", t: "Ozzano", n: "Under 13 Eccellenza", sh: "U13", color: PALETTE[0] },
    { ...BOLOGNA, id: "93134", t: "Ozzano", n: "Under 14 Eccellenza", sh: "U14", color: PALETTE[1] },
    { ...BOLOGNA, id: "93140", t: "Ozzano", n: "Under 15 Femminile", sh: "U15", color: PALETTE[2] },
    { ...BOLOGNA, id: "93829", t: "Ozzano", n: "Trofeo Benuzzi", sh: "Benuzzi", color: PALETTE[3] },
  ],
  reminders: [3, 1, 0], hour: 9, changes: true, notif: false, theme: "classico", art: "ragazza", live: "",
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const GG = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

let S = load();
let DATA = {}; // id -> dati campionato
let CLUB = null; // amichevoli e tornei inseriti dalla società
try { CLUB = JSON.parse(localStorage.getItem("pv-club")); } catch (e) { /* prima apertura */ }
let hidden = new Set();
let calMonth = null, selDay = null;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem("pv-settings"));
    if (s && Array.isArray(s.refs)) {
      if (!s.title || s.title === "Pallavolo Ozzano") s.title = "Volley Calendar"; // vecchio titolo fisso
      return { ...DEFAULT, ...s };
    }
  } catch (e) { /* prima apertura */ }
  return structuredClone(DEFAULT);
}
function save() {
  try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (e) { /* spazio pieno o modalità privata */ }
  syncPush();
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2600);
}
const refKey = (r) => `${r.b || BOLOGNA.b}|${r.id}`;
const qs = (r) => new URLSearchParams({ id: r.id, s: r.s, c: r.c, p: r.p, base: r.b || BOLOGNA.b }).toString();
const teamOk = (m, t) => !t || m.home.toLowerCase().includes(t.toLowerCase()) || m.away.toLowerCase().includes(t.toLowerCase());
const isMe = (name, t) => t && name.toLowerCase().includes(t.toLowerCase());
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// ---------- tema ----------
const THEMES = ["classico", "tech", "manga", "notte"];
const THEME_COLOR = { classico: "#16325C", tech: "#070B16", manga: "#111111", notte: "#0B1B33" };
function applyTheme() {
  const t = THEMES.includes(S.theme) ? S.theme : "classico";
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = THEME_COLOR[t];
  $$(".theme-opt").forEach((b) => b.classList.toggle("on", b.dataset.themeOpt === t));
}
function setTheme(t) {
  S.theme = t; applyTheme();
  try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (e) { /* ignora */ }
}

// ---------- dati ----------
async function fetchRef(r, fresh) {
  const cacheKey = `pv-data:${refKey(r)}`;
  try {
    const res = await fetch(`/api/campionato?${qs(r)}${fresh ? "&fresh=1" : ""}`);
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || res.status);
    try { localStorage.setItem(cacheKey, JSON.stringify(j)); } catch (e) { /* ignora */ }
    return j;
  } catch (e) {
    const c = localStorage.getItem(cacheKey);
    if (c) return { ...JSON.parse(c), offline: true };
    throw e;
  }
}
async function loadAll(fresh = false) {
  $("#refresh").classList.add("spin");
  // mostra subito quello che c'è in memoria
  for (const r of S.refs) {
    const c = localStorage.getItem(`pv-data:${refKey(r)}`);
    if (c && !DATA[refKey(r)]) DATA[refKey(r)] = JSON.parse(c);
  }
  render();
  const errs = [];
  await Promise.all(S.refs.map(async (r) => {
    try { DATA[refKey(r)] = await fetchRef(r, fresh); } catch (e) { errs.push(`${r.sh || r.n}: ${e.message}`); }
  }));
  try {
    const res = await fetch("/api/club"); if (!res.ok) throw new Error(res.status);
    CLUB = await res.json(); localStorage.setItem("pv-club", JSON.stringify(CLUB));
  } catch (e) { /* senza rete: resta l'ultima copia */ }
  try { await refreshTours(fresh); } catch (e) { /* tornei: riprovo dopo */ }
  $("#refresh").classList.remove("spin");
  render();
  if (errs.length) toast(`Non riesco ad aggiornare ${errs.length === 1 ? errs[0] : errs.length + " campionati"}`);
  else if (fresh) toast("Calendario aggiornato");
}
// withOthers: aggiunge anche le partite delle altre squadre del campionato
// gare delle fasi finali del girone: camp = id della fase sul portale, che le distingue da quelle del girone
const phaseMatches = (d) => (d.phases || []).flatMap((p) => p.matches.map((m) => ({ ...m, camp: p.id, phase: p.label })));
function allMatches(withOthers = false) {
  const out = [], seen = new Set(S.refs.map((r) => String(r.id)));
  for (const r of S.refs) {
    const d = DATA[refKey(r)];
    if (!d) continue;
    for (const m of d.matches) {
      const mine = teamOk(m, r.t);
      if (mine || withOthers) out.push({ ...m, ref: r, mine });
    }
    for (const p of d.phases || []) {
      if (seen.has(p.id)) continue; // già seguita a parte, o già arrivata da un altro girone
      const ms = phaseMatches({ phases: [p] }).map((m) => ({ ...m, ref: r, mine: teamOk(m, r.t) }));
      if (ms.some((m) => m.mine)) seen.add(p.id); else continue;
      out.push(...ms.filter((m) => m.mine || withOthers));
    }
  }
  const tour = tourMatches(withOthers);
  out.push(...tour, ...clubShown().filter((m) => ![...out, ...tour].some((t) => t.mine && !t.maybe && sameGame({ ...m, ref: S.refs.includes(m.ref) ? m.ref : null }, t.date, t.time, `${t.home} ${t.away}`))));
  return out.sort((a, b) => `${a.date || "9"}${a.time || ""}`.localeCompare(`${b.date || "9"}${b.time || ""}`));
}

// partite della società: seguono colore e filtro del campionato a cui sono agganciate, o ne hanno uno loro
const clubRef = (x) => x.ref || { id: `bc-${x.team.id}`, n: x.team.name, sh: x.team.short, t: x.team.championships[0]?.team || x.team.name, color: PALETTE[4] };
const clubShown = () => clubMatches(CLUB, S.refs, S.club).map((m) => ({ ...m, ref: clubRef(m), camp: "bc", phase: m.competition, club: true, mine: true }));

// ---------- link utili ----------
// link della diretta: quello del campionato, altrimenti quello generale
function normUrl(u) { u = String(u || "").trim(); if (!u) return ""; if (!/^https?:\/\//i.test(u)) u = "https://" + u; try { return new URL(u).href; } catch (e) { return ""; } }
function liveUrl(m) { return m.mine === false ? "" : normUrl(m.ref.live || S.live); }
const liveBtn = (m, extra = "") => { const u = liveUrl(m); return u ? `<a class="btn sm live ${extra}" href="${esc(u)}" target="_blank" rel="noopener"><i class="rec"></i>Guarda la diretta</a>` : ""; };
function mapsUrl(m) {
  if (m.maps) return m.maps;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([m.venue, m.address].filter(Boolean).join(", "))}`;
}
function gcalUrl(m) {
  const d = m.date.replace(/-/g, "");
  let dates;
  if (m.time) {
    const [h, mi] = m.time.split(":").map(Number);
    const end = h * 60 + mi + 90;
    const p = (n) => String(n).padStart(2, "0");
    dates = `${d}T${p(h)}${p(mi)}00/${d}T${p(Math.floor(end / 60) % 24)}${p(end % 60)}00`;
  } else dates = `${d}/${d}`;
  if (m.end) { const e = new Date(m.end + "T12:00:00"); e.setDate(e.getDate() + 1); dates = `${d}/${e.toISOString().slice(0, 10).replace(/-/g, "")}`; }
  const q = new URLSearchParams({
    action: "TEMPLATE", text: `${m.tour || m.phase ? "🏆" : "🏐"} ${m.ref.sh || ""} ${!m.tour && m.phase ? m.phase + " · " : ""}${m.away ? `${m.home} – ${m.away}` : m.home}`.trim(), dates, ctz: "Europe/Rome",
    location: [m.venue, m.address].filter(Boolean).join(", "),
    details: `${m.ref.n || ""}\nIndicazioni: ${mapsUrl(m)}`,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
function b64u(str) {
  const bytes = new TextEncoder().encode(str);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function icsUrl() {
  const cfg = { name: S.title || "Partite pallavolo", r: S.refs.map((r) => ({ id: r.id, s: r.s, c: r.c, p: r.p, b: r.b !== BOLOGNA.b ? r.b : undefined, t: r.t, n: r.n, sh: r.sh })), ...(S.club ? { club: S.club } : {}) };
  return `${location.origin}/cal/${b64u(JSON.stringify(cfg))}.ics`;
}

// ---------- disegno ----------
function dateBadge(m) {
  const d = new Date(m.date + "T12:00:00");
  return `<div class="date"><b>${d.getDate()}</b><span>${GG[d.getDay()]}</span></div>`;
}
function matchCard(m) {
  const past = m.date && (m.end || m.date) < todayStr();
  const home = isMe(m.home, m.ref.t);
  const res = m.result ? `<span class="res">${esc(m.result)}</span>${m.sets.length ? ` <span class="sets">(${esc(m.sets.join(", "))})</span>` : ""}` : "";
  const other = m.mine === false;
  return `<article class="match ${past ? "past" : ""} ${other ? "other" : ""}" id="g-${esc(m.camp || m.ref.id)}-${esc(m.gara)}" style="--c:${m.ref.color}">
    ${m.date ? dateBadge(m) : ""}
    <div class="info">
      <div class="meta"><span>${esc(m.time ? "ore " + m.time : "orario da definire")} · ${esc(m.ref.sh || m.ref.n)}</span>
        ${other ? `<span class="tag oth">ALTRE SQUADRE</span>` : m.tour ? `<span class="tag tour">${m.maybe ? "POSSIBILE" : "TORNEO"}</span>` : m.club ? `<span class="tag tour">${m.competition ? "TORNEO" : "AMICHEVOLE"}</span>` : m.phase ? `<span class="tag tour">FASE FINALE</span>` : `<span class="tag ${home ? "home" : ""}">${home ? "IN CASA" : "TRASFERTA"}</span>`}</div>
      <div class="teams"><span class="${isMe(m.home, m.ref.t) ? "me" : ""}">${esc(m.home)}</span>${m.away ? ` – <span class="${isMe(m.away, m.ref.t) ? "me" : ""}">${esc(m.away)}</span>` : ""}</div>
      ${m.phase || m.no || m.maybe ? `<div class="phase">${esc([m.no ? "Gara " + m.no : "", m.phase].filter(Boolean).join(" · "))}${m.maybe ? ` <em>· dipende dai risultati del girone</em>` : ""}</div>` : ""}
      ${res ? `<div>${res}</div>` : ""}
      ${m.venue || m.address ? `<div class="venue">📍 ${esc([m.venue, m.address].filter(Boolean).join(" · "))}</div>` : ""}
      ${past ? "" : `<div class="btns">
        ${m.date === todayStr() ? liveBtn(m) : ""}
        <a class="btn sm" href="${esc(mapsUrl(m))}" target="_blank" rel="noopener">🧭 Portami in palestra</a>
        ${poiBtn(m)}
        ${m.date ? `<a class="btn sm ghost" href="${esc(gcalUrl(m))}" target="_blank" rel="noopener">📅 Aggiungi al calendario</a>` : ""}
      </div>`}
    </div></article>`;
}
function countdown(m) {
  // giorni di calendario, non ore: la sera prima o la mattina prima è sempre «Domani»
  const days = Math.round((new Date(`${m.date}T12:00:00`) - new Date(`${todayStr()}T12:00:00`)) / 86400000);
  return days < 1 ? "Oggi!" : days === 1 ? "Domani" : `Tra ${days} giorni`;
}
function renderList() {
  renderNext();
  const all = allMatches(!!S.others).filter((m) => !hidden.has(refKey(m.ref)));
  const today = todayStr();
  const showPast = $("#showPast").checked;
  const next = all.find((m) => m.mine && m.date && m.date >= today);
  $("#next").innerHTML = next ? `<div class="hero">${heroArt()}
      <div class="lbl">Prossima partita · ${esc(next.ref.sh || next.ref.n)}</div>
      <div class="teams">${esc(next.home)}${next.away ? ` – ${esc(next.away)}` : ""}</div>
      <div class="when">${esc(new Date(next.date + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }))}${next.time ? " · ore " + esc(next.time) : ""}</div>
      ${next.venue ? `<div class="when">📍 ${esc(next.venue)}</div>` : ""}
      <span class="count">${countdown(next)}</span>
      <div class="btns">${next.date === today ? liveBtn(next) : ""}<a class="btn sm" style="background:var(--sun);color:var(--navy)" href="${esc(mapsUrl(next))}" target="_blank" rel="noopener">🧭 Portami in palestra</a>
      ${poiBtn(next)}
      <a class="btn sm ghost" href="${esc(gcalUrl(next))}" target="_blank" rel="noopener">📅 Calendario</a></div></div>` : "";
  const chipRefs = [...S.refs, ...tourRefs(), ...new Map(clubShown().filter((m) => !S.refs.includes(m.ref)).map((m) => [m.ref.id, m.ref])).values()];
  $("#chips").innerHTML = chipRefs.length > 1 ? chipRefs.map((r) =>
    `<button class="chip ${hidden.has(refKey(r)) ? "" : "on"}" data-k="${esc(refKey(r))}" style="--c:${r.color}">${esc(r.sh || r.n)}</button>`).join("") : "";
  const list = all.filter((m) => showPast || !m.date || m.date >= today);
  if (!S.refs.length && !(S.tours || []).length && !clubShown().length) {
    $("#list").innerHTML = `<div class="empty-state">Nessun campionato selezionato.<br><br><button class="btn" onclick="document.querySelector('[data-view=set]').click()">Scegli i campionati</button></div>`;
    return;
  }
  if (!list.length) {
    $("#list").innerHTML = `<div class="empty-state">${Object.keys(DATA).length ? "Nessuna partita in programma." : "Carico le partite…"}</div>`;
    return;
  }
  let html = "", cur = "";
  for (const m of list) {
    const key = m.date ? m.date.slice(0, 7) : "x";
    if (key !== cur) {
      cur = key;
      html += `<div class="month">${m.date ? MESI[+m.date.slice(5, 7) - 1] + " " + m.date.slice(0, 4) : "Data da definire"}</div>`;
    }
    html += matchCard(m);
  }
  $("#list").innerHTML = html;
}
// ---------- turni successivi di un torneo (dipendono dalla classifica del girone) ----------
const nextTours = () => {
  const on = new Map(clubTeams(CLUB, S.refs, S.club).filter((x) => x.on).map((x) => [x.team.id, clubRef(x)]));
  return (CLUB?.next || []).filter((t) => on.has(t.team) && !hidden.has(refKey(on.get(t.team)))).map((t) => ({
    ...t, ref: on.get(t.team), rounds: t.rounds.map((r) => ({ ...r, games: r.games.filter((g) => g.date >= todayStr()) })).filter((r) => r.games.length) })).filter((t) => t.rounds.length);
};
const pathText = (p) => p.length ? `se ${p.map((w) => (w ? "vince" : "perde")).join(" e poi ")}` : "";
function roundRow(g, when) {
  const d = new Date(g.date + "T12:00:00");
  return `<div class="nr"><b>${GG[d.getDay()]} ${d.getDate()}<br>${esc(g.time)}</b><div>${when ? `<em>${esc(when)}</em>` : ""}<span>${esc(g.phase)}${g.vs ? ` · contro ${esc(g.vs)}` : ""}</span>
    ${g.venue ? `<a href="${esc(mapsUrl(g))}" target="_blank" rel="noopener">📍 ${esc(g.venue)}</a>` : ""}</div></div>`;
}
function renderNext() {
  $("#nextRounds").innerHTML = nextTours().map((t) => `<div class="card next-rounds" style="--c:${t.ref.color}">
      <h3>I prossimi turni possibili</h3><p class="muted small">${esc(t.name)} · ${esc(t.ref.sh || t.ref.n)}. Dipendono dai risultati: si aggiornano da soli.</p>
      ${t.rounds.map((r) => `<details ${t.rounds.length === 1 ? "open" : ""}><summary>${esc(r.label)}</summary>${r.games.map((g) => roundRow(g, pathText(g.path))).join("")}</details>`).join("")}</div>`).join("");
}
// nel calendario: le gare possibili di un giorno, una volta sola anche se ci si arriva da più strade
function nextOfDay(day) {
  return nextTours().map((t) => {
    const by = new Map();
    for (const r of t.rounds) for (const g of r.games) if (g.date === day) by.set(g.no, { g, when: [...(by.get(g.no)?.when || []), [r.label.replace(/^Se arriva (\S+) .*/, "$1"), pathText(g.path)].filter(Boolean).join(", ")] });
    const rows = [...by.values()].sort((a, b) => a.g.time.localeCompare(b.g.time));
    return rows.length ? `<div class="card next-rounds" style="--c:${t.ref.color}"><h3>Partite possibili</h3><p class="muted small">${esc(t.name)}: ne gioca solo alcune, in base ai risultati.</p>${rows.map((x) => roundRow(x.g, x.when.join(" · oppure "))).join("")}</div>` : "";
  }).join("");
}
function renderCal() {
  const all = allMatches(!!S.others).filter((m) => m.date && !hidden.has(refKey(m.ref)));
  if (!calMonth) {
    const n = all.find((m) => m.mine && m.date >= todayStr());
    calMonth = (n ? n.date : todayStr()).slice(0, 7);
  }
  const [y, mo] = calMonth.split("-").map(Number);
  $("#monthName").textContent = `${MESI[mo - 1]} ${y}`;
  const first = new Date(y, mo - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(y, mo, 0).getDate();
  const by = {};
  for (const m of all) if (m.date.startsWith(calMonth)) (by[+m.date.slice(8)] ||= []).push(m);
  let html = ["L", "M", "M", "G", "V", "S", "D"].map((d) => `<div class="wd">${d}</div>`).join("");
  for (let i = 0; i < offset; i++) html += `<div class="day empty"></div>`;
  const today = todayStr(), maybe = new Map(nextTours().flatMap((t) => t.rounds.flatMap((r) => r.games.map((g) => [g.date, t.ref.color]))));
  for (let d = 1; d <= days; d++) {
    const ds = `${calMonth}-${String(d).padStart(2, "0")}`;
    const ms = by[d] || [];
    html += `<button class="day ${ms.length ? "has" : ""} ${ds === today ? "today" : ""} ${selDay === ds ? "sel" : ""}" data-d="${ds}">${d}
      <div class="dots">${ms.map((m) => `<i class="dot ${m.mine ? "" : "other"}" style="--c:${m.ref.color}"></i>`).join("")}${maybe.has(ds) ? `<i class="dot other" style="--c:${maybe.get(ds)}"></i>` : ""}</div></button>`;
  }
  $("#grid").innerHTML = html;
  const shown = selDay && selDay.startsWith(calMonth) ? all.filter((m) => m.date === selDay) : all.filter((m) => m.date.startsWith(calMonth));
  $("#dayList").innerHTML = `<div class="month">${selDay && selDay.startsWith(calMonth) ? "Partite del giorno" : "Partite del mese"}</div>` +
    (shown.map(matchCard).join("") + (selDay && selDay.startsWith(calMonth) ? nextOfDay(selDay) : "") || `<div class="empty-state">Nessuna partita.</div>`);
}
// ---------- immagine della home (disegni o foto personali) ----------
const MAX_PHOTOS = 10;
function getPhotos() {
  try {
    let list = JSON.parse(localStorage.getItem("pv-photos") || "[]");
    const old = localStorage.getItem("pv-photo"); // vecchia foto singola
    if (old) { list = [{ id: "p" + Date.now(), data: old }, ...list]; localStorage.setItem("pv-photos", JSON.stringify(list)); localStorage.removeItem("pv-photo"); if (S.art === "foto") S.art = "foto:" + list[0].id; }
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}
function savePhotos(list) { localStorage.setItem("pv-photos", JSON.stringify(list)); }
let randomPick = null; // scelta casuale, fissa per questa apertura
function heroArt() {
  const photos = getPhotos();
  let sel = S.art;
  if (sel === "casuale") {
    if (!randomPick) { const pool = [...Object.keys(ART), ...photos.map((p) => "foto:" + p.id)]; randomPick = pool[Math.floor(Math.random() * pool.length)]; }
    sel = randomPick;
  }
  if (String(sel).startsWith("foto:")) {
    const p = photos.find((x) => "foto:" + x.id === sel);
    if (p) return `<div class="hero-art photo"><img src="${p.data}" alt=""></div>`;
  }
  return `<div class="hero-art">${ART[sel] || ART.ragazza}</div>`;
}
function renderArtPicker() {
  const photos = getPhotos();
  $("#arts").innerHTML = Object.keys(ART).map((k) => `<button type="button" class="art-opt ${S.art === k ? "on" : ""}" data-art="${k}">
    ${ART[k].replaceAll(`i${k}-`, `p${k}-`)}<span>${esc(ART_NAMES[k])}</span></button>`).join("") +
    photos.map((p, i) => `<div class="art-opt photo-opt ${S.art === "foto:" + p.id ? "on" : ""}" data-art="foto:${p.id}" role="button" tabindex="0">
      <img src="${p.data}" alt=""><span>Foto ${i + 1}</span><button type="button" class="del" data-del="${p.id}" aria-label="Elimina foto">✕</button></div>`).join("") +
    (photos.length < MAX_PHOTOS ? `<button type="button" class="art-opt photo-opt" data-art="add"><div class="ph">＋<small>Aggiungi foto</small></div><span>${photos.length ? "Altra foto" : "La tua foto"}</span></button>` : "") +
    `<button type="button" class="art-opt photo-opt ${S.art === "casuale" ? "on" : ""}" data-art="casuale"><div class="ph">🔀<small>A sorpresa</small></div><span>Casuale</span></button>`;
}
// riduce la foto (max 700 px) per salvarla sul telefono
function loadPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const max = 700, k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Immagine non leggibile"));
    img.src = URL.createObjectURL(file);
  });
}
function renderSettings() {
  renderArtPicker();
  const teams = clubTeams(CLUB, S.refs, S.club);
  $("#clubBox").hidden = !teams.length;
  $("#clubTeams").innerHTML = teams.map(({ team, on }) => `<label class="toggle"><input type="checkbox" value="${esc(team.id)}" ${on ? "checked" : ""}> ${esc(team.name)}</label>`).join("");
  $("#refs").innerHTML = S.refs.map((r, i) => `<div class="ref" style="--c:${r.color}">
      <div class="t"><b>${esc(r.n || "Campionato " + r.id)}</b><span>Squadra: ${esc(r.t || "tutte")} · ${DATA[refKey(r)] ? DATA[refKey(r)].matches.filter((m) => teamOk(m, r.t)).length + " partite" : "…"}</span></div>
      <button class="btn sm ghost" type="button" data-edit="${i}">Modifica</button></div>`).join("") ||
    `<p class="muted">Nessun campionato. Aggiungine uno.</p>`;
  $$(".rem").forEach((c) => (c.checked = S.reminders.includes(+c.value)));
  $("#changes").checked = S.changes !== false;
  $("#hour").value = String(S.hour);
  const url = icsUrl();
  $("#gcal").href = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(url.replace(/^https:/, "webcal:"))}`;
  $("#ical").href = url.replace(/^https:/, "webcal:");
  const canPush = "serviceWorker" in navigator && "PushManager" in window;
  let hint = "";
  if (isIOS && !standalone) hint = "Su iPhone le notifiche funzionano solo dopo aver aggiunto l'app alla schermata Home (tasto Condividi ⬆️ → «Aggiungi alla schermata Home»), poi riaprila dall'icona.";
  else if (!canPush) hint = "Questo browser non supporta le notifiche.";
  else if (typeof Notification !== "undefined" && Notification.permission === "denied") hint = "Le notifiche sono bloccate: riattivale dalle impostazioni del telefono per questa app.";
  else hint = S.notif ? "Notifiche attive su questo telefono ✅" : "Scegli quando vuoi essere avvisata, poi tocca «Attiva notifiche».";
  $("#notifHint").textContent = hint;
  $("#notifOn").hidden = !!S.notif;
  $("#notifOn").disabled = !canPush || (isIOS && !standalone);
  $("#notifTest").hidden = $("#notifOff").hidden = !S.notif;
  $("#installHint").textContent = standalone ? "L'app è installata su questo telefono ✅"
    : isIOS ? "Per installarla: tocca il tasto Condividi ⬆️ di Safari e scegli «Aggiungi alla schermata Home»."
    : "Per installarla tocca «Installa l'app», oppure dal menu ⋮ del browser scegli «Aggiungi a schermata Home».";
  $("#installBtn").hidden = !deferredInstall;
}
function render() {
  $("#title").textContent = S.title || "Volley Calendar";
  const upd = Object.values(DATA).map((d) => d.updated).filter(Boolean).sort().pop();
  const teams = [...new Set(S.refs.map((r) => r.t).filter(Boolean))].join(", ");
  $("#subtitle").textContent = [teams ? `🏐 ${teams}` : "", upd ? `agg. ${new Date(upd).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Partite dal sito FIPAV"].filter(Boolean).join(" · ");
  renderList(); renderCal(); renderRank(); renderSettings();
}


// ---------- classifiche e statistiche ----------
let rankSel = null; // refKey oppure "tot"
const rankTeam = {}; // refKey -> squadra scelta toccando la classifica
const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
function teamStats(list) {
  // list: [{m, t}] partite giocate della squadra seguita
  const st = { g: 0, v: 0, p: 0, v30: 0, v32: 0, p23: 0, p03: 0, sf: 0, ss: 0, pf: 0, ps: 0, hv: 0, hp: 0, av: 0, ap: 0, form: [], best: null, streak: 0, streakW: null };
  const played = list.filter(({ m }) => m.result).sort((x, y) => `${x.m.date}${x.m.time}`.localeCompare(`${y.m.date}${y.m.time}`));
  for (const { m, t } of played) {
    const [a, b] = m.result.split("-").map(Number);
    const home = m.isHome ?? isMe(m.home, t);
    const my = home ? a : b, th = home ? b : a;
    const won = my > th;
    st.g++; won ? st.v++ : st.p++;
    if (won) (th === 2 ? st.v32++ : st.v30++); else (my === 2 ? st.p23++ : st.p03++);
    st.sf += my; st.ss += th;
    let pf = 0, ps = 0;
    for (const s of m.sets) { const [x, y] = s.split("-").map(Number); pf += home ? x : y; ps += home ? y : x; }
    st.pf += pf; st.ps += ps;
    if (m.phase) { /* le finali si giocano spesso in campo neutro */ } else if (home) (won ? st.hv++ : st.hp++); else (won ? st.av++ : st.ap++);
    st.form.push({ won, res: `${my}-${th}`, opp: home ? m.away : m.home, date: m.date });
    if (won && (!st.best || pf - ps > st.best.diff)) st.best = { diff: pf - ps, res: `${my}-${th}`, opp: home ? m.away : m.home };
  }
  for (let i = st.form.length - 1; i >= 0; i--) {
    if (st.streakW === null) st.streakW = st.form[i].won;
    if (st.form[i].won !== st.streakW) break;
    st.streak++;
  }
  st.sets = st.sf + st.ss;
  return st;
}
function statsHtml(st, title) {
  if (!st.g) return `<div class="card"><h3 class="st-title">${esc(title)}</h3><p class="muted">Nessuna partita giocata ancora: le statistiche compariranno dopo i primi risultati.</p></div>`;
  const pct = Math.round((st.v / st.g) * 100);
  const bar = (a, b, ca, cb) => `<div class="bar"><i style="flex:${a || 0.0001};background:${ca}"></i><i style="flex:${b || 0.0001};background:${cb}"></i></div>`;
  return `<div class="card stats">
    <h3 class="st-title">${esc(title)}</h3>
    <div class="kpis">
      <div><b>${st.g}</b><span>giocate</span></div>
      <div><b class="ok">${st.v}</b><span>vinte</span></div>
      <div><b class="ko">${st.p}</b><span>perse</span></div>
      <div><b>${pct}%</b><span>vittorie</span></div>
    </div>
    ${bar(st.v, st.p, "var(--ok)", "var(--ko)")}
    <div class="st-row"><span>Vittorie 3-0 / 3-1</span><b>${st.v30}</b></div>
    <div class="st-row"><span>Vittorie al tie-break (3-2)</span><b>${st.v32}</b></div>
    <div class="st-row"><span>Sconfitte al tie-break (2-3)</span><b>${st.p23}</b></div>
    <div class="st-row"><span>Sconfitte 0-3 / 1-3</span><b>${st.p03}</b></div>
    <h4>Set</h4>
    <div class="st-row"><span>Set vinti – persi</span><b>${st.sf} – ${st.ss}</b></div>
    ${bar(st.sf, st.ss, "var(--ok)", "var(--ko)")}
    <div class="st-row"><span>Quoziente set</span><b>${st.ss ? fmt(st.sf / st.ss, 2) : st.sf ? "∞" : "–"}</b></div>
    <h4>Punti</h4>
    <div class="st-row"><span>Punti fatti – subiti</span><b>${st.pf} – ${st.ps}</b></div>
    ${bar(st.pf, st.ps, "var(--ok)", "var(--ko)")}
    <div class="st-row"><span>Media punti per set</span><b>${fmt(st.pf / Math.max(1, st.sets), 1)} – ${fmt(st.ps / Math.max(1, st.sets), 1)}</b></div>
    <div class="st-row"><span>Quoziente punti</span><b>${st.ps ? fmt(st.pf / st.ps, 3) : "–"}</b></div>
    <h4>Casa e trasferta</h4>
    <div class="st-row"><span>🏠 In casa (V–P)</span><b>${st.hv} – ${st.hp}</b></div>
    <div class="st-row"><span>🚌 In trasferta (V–P)</span><b>${st.av} – ${st.ap}</b></div>
    <h4>Forma</h4>
    <div class="form">${st.form.slice(-5).map((f) => `<span class="${f.won ? "w" : "l"}" title="${esc(f.opp)}">${f.won ? "V" : "P"}<small>${esc(f.res)}</small></span>`).join("")}</div>
    <div class="st-row"><span>Serie in corso</span><b>${st.streak} ${st.streakW ? (st.streak === 1 ? "vittoria" : "vittorie") : (st.streak === 1 ? "sconfitta" : "sconfitte")} di fila</b></div>
    ${st.best ? `<div class="st-row"><span>Vittoria più netta</span><b>${esc(st.best.res)} vs ${esc(st.best.opp)} (+${st.best.diff})</b></div>` : ""}
  </div>`;
}

// ---------- proiezione di fine campionato ----------
// Modello semplice: forza = punti per partita (con un valore di partenza prudente);
// per ogni partita da giocare la probabilità di vittoria è forzaA / (forzaA + forzaB).
const normT = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function projection(d) {
  const rows = (d.standings || []).filter((t) => t.team);
  if (!rows.length || !rows.some((t) => t.pg > 0)) return null;
  const T = new Map(rows.map((t) => [normT(t.team), { team: t.team, pt: t.pt, pg: t.pg, rem: 0, exp: 0 }]));
  const find = (name) => { const k = normT(name); if (T.has(k)) return T.get(k); for (const [kk, v] of T) if (kk.includes(k) || k.includes(kk)) return v; return null; };
  const str = (t) => (t.pt + 1.5) / (t.pg + 1);
  const left = d.matches.filter((m) => !m.result && m.home && m.away);
  const fixtures = [];
  for (const m of left) {
    const H = find(m.home), A = find(m.away);
    if (!H || !A) continue;
    const pH = str(H) / (str(H) + str(A));
    H.rem++; A.rem++;
    H.exp += pH * 2.7 + (1 - pH) * 0.3; A.exp += (1 - pH) * 2.7 + pH * 0.3;
    fixtures.push({ m, H, A, pH });
  }
  const list = [...T.values()].map((t) => ({ ...t, proj: t.pt + t.exp, max: t.pt + 3 * t.rem }));
  list.sort((x, y) => y.proj - x.proj || y.pt - x.pt);
  list.forEach((t, i) => (t.ppos = i + 1));
  return { list, fixtures, find };
}
function projectionHtml(d, r) {
  const P = projection(d);
  if (!P) return `<div class="card"><h3 class="st-title">Proiezione fine campionato</h3><p class="muted">La proiezione comparirà dopo le prime partite giocate.</p></div>`;
  const me = r.t ? (P.list.find((t) => nTeam(t.team) === nTeam(r.t)) || P.list.find((t) => isMe(t.team, r.t))) : null;
  let html = `<div class="card proj" style="--c:${r.color}"><h3 class="st-title">Proiezione fine campionato</h3>`;
  if (me) {
    const pct = me.max ? Math.round((me.pt / me.max) * 100) : 100, pctP = me.max ? Math.round((me.proj / me.max) * 100) : 100;
    html += `<div class="kpis">
        <div><b>${me.pt}</b><span>punti ora</span></div>
        <div><b>≈ ${Math.round(me.proj)}</b><span>punti previsti</span></div>
        <div><b>${me.ppos}ª</b><span>posizione stimata</span></div>
        <div><b>${me.rem}</b><span>partite rimaste</span></div>
      </div>
      <div class="pbar"><i class="now" style="width:${pct}%"></i><i class="exp" style="left:${pct}%;width:${Math.max(0, pctP - pct)}%"></i><em style="left:${pctP}%"></em></div>
      <div class="st-row"><span>Se le perdesse tutte / se le vincesse tutte</span><b>${me.pt} – ${me.max} punti</b></div>`;
    const same = (x) => normT(x.team) === normT(me.team);
    const mine = P.fixtures.filter((f) => same(f.H) || same(f.A)).sort((x, y) => `${x.m.date}${x.m.time}`.localeCompare(`${y.m.date}${y.m.time}`));
    if (mine.length) {
      html += `<h4>Partite rimaste e probabilità di vittoria</h4>` + mine.map((f) => {
        const home = same(f.H), opp = home ? f.A.team : f.H.team, p = Math.round((home ? f.pH : 1 - f.pH) * 100);
        const lvl = p >= 60 ? "hi" : p >= 40 ? "mid" : "lo";
        const dt = f.m.date ? new Date(f.m.date + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : "";
        return `<div class="st-row fx"><span>${esc(dt)} · ${home ? "🏠" : "🚌"} ${esc(opp)}</span><b class="pp ${lvl}">${p}%</b></div>`;
      }).join("");
    }
  }
  html += `<h4>Classifica prevista</h4><div class="tbl"><table><thead><tr><th>#</th><th class="tm">Squadra</th><th>PT ora</th><th>Rimaste</th><th>Previsti</th><th>Max</th></tr></thead><tbody>
    ${P.list.map((t) => `<tr class="${r.t && isMe(t.team, r.t) ? "me" : ""}"><td>${t.ppos}</td><td class="tm">${esc(t.team)}</td><td>${t.pt}</td><td>${t.rem}</td><td><b>${Math.round(t.proj)}</b></td><td>${t.max}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="muted small">Stima basata sui punti fatti finora da ogni squadra e sulle partite che restano in calendario: più partite si giocano, più diventa affidabile. È solo un gioco statistico, in campo può succedere di tutto!</p></div>`;
  return html;
}

function renderRank() {
  const refs = S.refs.filter((r) => DATA[refKey(r)]);
  if (!refs.length) { $("#rankChips").innerHTML = ""; $("#rankBody").innerHTML = `<div class="empty-state">Carico le classifiche…</div>`; return; }
  if (!rankSel || (rankSel !== "tot" && !refs.some((r) => refKey(r) === rankSel))) rankSel = refKey(refs[0]);
  $("#rankChips").innerHTML = refs.map((r) => `<button class="chip ${rankSel === refKey(r) ? "on" : ""}" data-k="${esc(refKey(r))}" style="--c:${r.color}">${esc(r.sh || r.n)}</button>`).join("") +
    (refs.length > 1 ? `<button class="chip ${rankSel === "tot" ? "on" : ""}" data-k="tot" style="--c:var(--navy)">Totale stagione</button>` : "");
  if (rankSel === "tot") {
    const all = [], seen = new Set();
    for (const r of refs) for (const m of [...DATA[refKey(r)].matches, ...phaseMatches(DATA[refKey(r)])]) {
      const k = `${m.camp || r.id}-${m.gara}`;
      if (r.t && teamOk(m, r.t) && !seen.has(k)) { seen.add(k); all.push({ m, t: r.t }); }
    }
    const teams = [...new Set(refs.map((r) => r.t).filter(Boolean))].join(", ");
    $("#rankBody").innerHTML = statsHtml(teamStats(all), `Statistiche stagione · ${teams || "tutte le squadre"}`) +
      `<p class="muted small center">Somma delle partite giocate in tutti i campionati seguiti.</p>`;
    return;
  }
  const r = refs.find((x) => refKey(x) === rankSel), d = DATA[refKey(r)];
  const rows = d.standings || [];
  const myRow = r.t ? ((rows.find((t) => nTeam(t.team) === nTeam(r.t)) || rows.find((t) => isMe(t.team, r.t)) || {}).team || "") : "";
  let view = rankTeam[rankSel];
  if (!view || !rows.some((t) => t.team === view)) view = myRow;
  const other = view && view !== myRow;
  const played = rows.some((t) => t.pg > 0);
  // girone concluso: medaglie alle prime tre e prima in evidenza (non nelle finali seguite a parte)
  const done = isConcluded(d.matches) && !phaseInfo(d.name);
  const table = rows.length ? `<div class="card rank" style="--c:${r.color}">
      <h3 class="st-title">Classifica${done ? " finale" : ""} · ${esc(r.n || d.name)}</h3>
      <div class="tbl"><table>
        <thead><tr><th>#</th><th class="tm">Squadra</th><th>PT</th><th>G</th><th>V</th><th>P</th><th>SF</th><th>SS</th><th>QS</th><th>PF</th><th>PS</th><th>QP</th></tr></thead>
        <tbody>${rows.map((t) => `<tr class="tap ${t.team === myRow ? "me" : ""} ${t.team === view && view !== myRow ? "sel" : ""} ${done && t.pos === 1 ? "first" : ""}" data-team="${esc(t.team)}"><td>${done && MEDAL[t.pos] ? `<span role="img" aria-label="${t.pos}ª classificata">${MEDAL[t.pos]}</span>` : t.pos}</td><td class="tm">${esc(t.team)}</td><td><b>${t.pt}</b></td><td>${t.pg}</td><td>${t.pv}</td><td>${t.pp}</td><td>${t.sf}</td><td>${t.ss}</td><td>${fmt(t.qs, 2)}</td><td>${t.pf}</td><td>${t.ps}</td><td>${fmt(t.qp, 2)}</td></tr>`).join("")}</tbody>
      </table></div>
      ${other ? `<div class="viewing"><span>Stai guardando <b>${esc(view)}</b></span>${myRow ? `<button type="button" class="btn sm" data-back>↩ Torna a ${esc(r.t)}</button>` : ""}</div>` : `<p class="tap-hint">👆 Tocca una squadra per vedere le sue statistiche e le sue partite</p>`}
      <p class="muted small">${played ? "" : "Nessuna partita giocata ancora. "}PT punti · G giocate · V vinte · P perse · SF/SS set fatti/subiti · QS quoziente set · PF/PS punti fatti/subiti · QP quoziente punti${d.standingsSource === "calcolata" ? " · classifica calcolata dai risultati" : " · fonte FIPAV"}</p>
    </div>` : `<div class="card"><p class="muted">Classifica non disponibile per questo campionato.</p></div>`;
  $("#rankBody").onclick = (e) => {
    if (e.target.closest("[data-back]")) { delete rankTeam[rankSel]; renderRank(); return; }
    const tr = e.target.closest("tr[data-team]"); if (!tr) return;
    const t = tr.dataset.team;
    if (t === view || t === myRow) delete rankTeam[rankSel]; else rankTeam[rankSel] = t;
    renderRank();
    if (t !== view && t !== myRow) document.querySelector("#rankBody .games")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  if (!view) {
    $("#rankBody").innerHTML = table + (done ? "" : projectionHtml(d, r)) + `<p class="muted small center">Scegli una squadra da seguire, o tocca una squadra in classifica, per vedere statistiche e partite.</p>`;
    return;
  }
  const ms = teamMatches(d, view);
  const fin = teamMatches({ matches: phaseMatches(d) }, view, true);
  const list = [...ms, ...fin].map((m) => ({ m, t: view }));
  const vr = other ? { ...r, t: view, color: "#F2A516" } : r;
  $("#rankBody").innerHTML = table + phaseBoxHtml(d, fin, view) + gamesBoxHtml(ms, view, vr.color) + statsHtml(teamStats(list), `Statistiche · ${other ? view : r.t}${fin.some((m) => m.result) ? " · con la fase finale" : ""}`) + (done ? "" : projectionHtml(d, vr));
}

// ---------- partite di una squadra (dalla classifica) ----------
const nTeam = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function teamMatches(d, team, strict = false) {
  const k = nTeam(team);
  let ms = d.matches.filter((m) => nTeam(m.home) === k || nTeam(m.away) === k);
  const exact = ms.length > 0;
  if (!exact && !strict) ms = d.matches.filter((m) => nTeam(m.home).includes(k) || nTeam(m.away).includes(k) || (k.includes(nTeam(m.home)) && nTeam(m.home).length > 5) || (k.includes(nTeam(m.away)) && nTeam(m.away).length > 5));
  return ms.map((m) => {
    const home = exact ? nTeam(m.home) === k : (nTeam(m.home).includes(k) || k.includes(nTeam(m.home)));
    let win = null;
    if (m.result) { const [a, b] = m.result.split("-").map(Number); win = home ? a > b : b > a; }
    return { ...m, isHome: home, opp: home ? m.away : m.home, win };
  });
}
const MEDAL = { 1: "🥇", 2: "🥈", 3: "🥉" };
const fdShort = (dt) => dt ? new Date(dt + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : "–";
const gameRow = (m) => `<div class="tg ${m.result ? (m.win ? "w" : "l") : "nx"}" data-gara="${esc(m.gara || "")}">
      <div class="tg-d"><b>${esc(fdShort(m.date))}</b><span>${m.phase ? "Finali" : m.isHome ? "Casa" : "Trasf."}</span></div>
      <div class="tg-t">${m.phase ? `<div class="tg-p">${esc(m.phase)}</div>` : ""}<div class="tg-n"><span class="${m.isHome ? "me" : ""}">${esc(m.home)}</span> – <span class="${m.isHome ? "" : "me"}">${esc(m.away)}</span></div>
        <div class="tg-s">${m.result ? esc(m.sets.join(" · ")) : esc((m.time ? "ore " + m.time : "orario da definire") + (m.venue ? " · " + m.venue : ""))}</div></div>
      ${m.result ? `<div class="tg-r">${esc(m.result.replace("-", "–"))}</div>` : ""}
    </div>`;
// semifinali e finali della squadra, con il piazzamento quando la finale è giocata
function phaseBoxHtml(d, fin, team) {
  if (!fin.length) return "";
  const pos = placement(d.phases, team);
  return `<div class="card games final" style="--c:var(--sun)">
      <h3 class="st-title">Fase finale · ${esc(team)}</h3>
      ${pos ? `<div class="place"><span>${MEDAL[pos] || "🏐"}</span><b>${pos}° posto</b></div>` : ""}
      ${fin.map(gameRow).join("")}
    </div>`;
}
function gamesBoxHtml(ms, team, color) {
  const played = ms.filter((m) => m.result).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
  const next = ms.filter((m) => !m.result && m.date).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 3);
  const form = played.slice(0, 5).reverse().map((m) => `<i class="fm ${m.win ? "w" : "l"}">${m.win ? "V" : "P"}</i>`).join("");
  return `<div class="card games" style="--c:${color}">
      <h3 class="st-title">Partite giocate · ${esc(team)}</h3>
      ${form ? `<div class="tm-form"><span class="muted small">Ultime ${Math.min(5, played.length)}</span> ${form}</div>` : ""}
      ${played.length ? played.map(gameRow).join("") : `<p class="muted">Nessuna partita giocata ancora.</p>`}
      ${next.length ? `<h4 class="tm-h">Prossime</h4>${next.map(gameRow).join("")}` : ""}
    </div>`;
}

// ---------- aggiunta / modifica campionato ----------
function openSheet(title, html) {
  $("#sheetBody").onclick = null;
  $("#sheetTitle").textContent = title;
  $("#sheetBody").innerHTML = html;
  $("#sheet").showModal();
}
const defTeam = () => (S.refs.find((x) => x.t) || {}).t || "";
async function pickCampionato() {
  const base = S.refs[0] || BOLOGNA;
  openSheet("Scegli il campionato", `<p class="muted small">Elenco dal sito FIPAV. Puoi anche incollare il link di una pagina calendario.</p>
    <input type="url" id="pasteLink" placeholder="Incolla qui il link FIPAV (facoltativo)">
    <button class="btn sm" type="button" id="useLink" style="margin-top:8px">Usa questo link</button>
    <div class="field"><input type="text" id="campSearch" placeholder="🔍 Cerca (es. under 13)"></div>
    <div class="scroll" id="campList"><p class="muted">Carico l'elenco…</p></div>`);
  $("#useLink").onclick = () => {
    try {
      const u = new URL($("#pasteLink").value.trim());
      const g = (k) => [...u.searchParams].find(([a]) => a.toLowerCase() === k.toLowerCase())?.[1] || "";
      const r = { b: u.origin, id: g("campionatoId"), s: g("stagioneId"), c: g("ComitatoId"), p: g("PId") };
      if (!r.id) throw new Error();
      editRef({ ...r, t: defTeam(), color: PALETTE[S.refs.length % PALETTE.length] }, -1);
    } catch (e) { toast("Link non valido: deve contenere campionatoId"); }
  };
  try {
    const res = await fetch(`/api/campionati?${new URLSearchParams({ id: base.id || "", s: base.s, c: base.c, p: base.p, base: base.b || BOLOGNA.b })}`);
    const j = await res.json();
    if (!res.ok) throw new Error(j.error);
    const draw = (q) => {
      let g = "", html = "";
      for (const c of j.campionati.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))) {
        if (c.group && c.group !== g) { g = c.group; html += `<div class="grp">${esc(g)}</div>`; }
        html += `<button type="button" class="opt" data-id="${esc(c.id)}">${esc(c.name)}</button>`;
      }
      $("#campList").innerHTML = html || `<p class="muted">Nessun risultato.</p>`;
    };
    draw("");
    $("#campSearch").oninput = (e) => draw(e.target.value);
    $("#campList").onclick = (e) => {
      const b = e.target.closest(".opt"); if (!b) return;
      editRef({ b: base.b || BOLOGNA.b, s: base.s, c: base.c, p: base.p, id: b.dataset.id, n: b.textContent, t: defTeam(), color: PALETTE[S.refs.length % PALETTE.length] }, -1);
    };
  } catch (e) {
    $("#campList").innerHTML = `<p class="muted">Non riesco a leggere l'elenco (${esc(e.message)}). Incolla il link della pagina calendario dal sito FIPAV.</p>`;
  }
}
async function editRef(r, idx) {
  const short = (n) => (n || "").replace(/femminile|maschile|girone \w+|eccellenza/gi, "").replace(/under\s*/i, "U").replace(/\s+/g, " ").trim().slice(0, 12);
  openSheet(idx < 0 ? "Scegli la squadra" : "Modifica campionato", `
    <div class="field"><span>Nome</span><input type="text" id="fName" value="${esc(r.n || "")}"></div>
    <div class="field"><span>Nome breve (per le etichette)</span><input type="text" id="fShort" value="${esc(r.sh || short(r.n))}" maxlength="14"></div>
    <div class="field"><span>Colore</span><div class="swatches">${PALETTE.map((c) => `<button type="button" class="sw ${c === r.color ? "on" : ""}" data-c="${c}" style="--c:${c}"></button>`).join("")}</div></div>
    <div class="field"><span>🔴 Link della diretta per questo campionato (facoltativo)</span><input type="url" id="fLive" value="${esc(r.live || "")}" placeholder="Se vuoto usa il link generale delle Impostazioni"></div>
    <div class="field"><span>🏐 Quale squadra vuoi seguire?</span><input type="text" id="fTeam" value="${esc(r.t || "")}" placeholder="Tocca una squadra qui sotto o scrivi parte del nome"></div>
    <button type="button" class="opt" id="fAll">Tutte le squadre del campionato</button>
    <div class="scroll" id="teamList"><p class="muted">Carico le squadre…</p></div>
    <div class="btns"><button type="button" class="btn" id="fSave">Salva</button>
    ${idx >= 0 ? `<button type="button" class="btn danger" id="fDel">Rimuovi</button>` : ""}</div>`);
  let color = r.color;
  $(".swatches").onclick = (e) => {
    const b = e.target.closest(".sw"); if (!b) return;
    color = b.dataset.c; $$(".sw").forEach((x) => x.classList.toggle("on", x === b));
  };
  const drawTeams = (teams) => {
    const t = $("#fTeam").value.toLowerCase();
    $("#teamList").innerHTML = teams.map((n) => `<button type="button" class="opt ${t && n.toLowerCase().includes(t) ? "on" : ""}">${esc(n)}</button>`).join("");
  };
  let teams = [];
  $("#fTeam").oninput = () => drawTeams(teams);
  $("#fAll").onclick = () => { $("#fTeam").value = ""; drawTeams(teams); toast("Seguirai tutte le squadre"); };
  $("#teamList").onclick = (e) => { const b = e.target.closest(".opt"); if (!b) return; $("#fTeam").value = b.textContent; drawTeams(teams); };
  $("#fSave").onclick = () => {
    const nr = { ...r, n: $("#fName").value.trim(), sh: $("#fShort").value.trim(), t: $("#fTeam").value.trim(), color, live: normUrl($("#fLive").value) };
    if (idx < 0) { if (S.refs.some((x) => refKey(x) === refKey(nr))) { toast("Campionato già presente"); return; } S.refs.push(nr); }
    else S.refs[idx] = nr;
    save(); $("#sheet").close(); loadAll(); toast("Salvato");
  };
  if (idx >= 0) $("#fDel").onclick = () => {
    if (!confirm("Rimuovere questo campionato?")) return;
    S.refs.splice(idx, 1); save(); $("#sheet").close(); render();
  };
  // per ultimo: i pulsanti devono rispondere anche mentre l'elenco sta arrivando
  try {
    const d = await fetchRef(r);
    teams = d.teams;
    if (!r.n) $("#fName").value = d.name;
    if (!$("#fShort").value) $("#fShort").value = short(d.name);
    drawTeams(teams);
    if (!d.matches.length) $("#teamList").innerHTML = `<p class="muted">In questa pagina non trovo partite. Il calendario potrebbe non essere ancora pubblicato.</p>`;
  } catch (e) { $("#teamList").innerHTML = `<p class="muted">Non riesco a leggere il campionato (${esc(e.message)}).</p>`; }
}

// ---------- notifiche ----------
function keyToBytes(k) {
  const s = atob(k.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(k.length / 4) * 4, "="));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function currentSub() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
function prefs() {
  let extra = [];
  try { extra = toursPrefs(); } catch (e) { /* nessun torneo */ }
  return { refs: S.refs.map(({ id, s, c, p, b, t, n, sh }) => ({ id, s, c, p, b, t, n, sh })), reminders: S.reminders, hour: S.hour, changes: S.changes !== false, extra, ...(S.club ? { club: S.club } : {}) };
}
async function syncPush() {
  if (!S.notif) return;
  try {
    const sub = await currentSub();
    if (!sub) { S.notif = false; localStorage.setItem("pv-settings", JSON.stringify(S)); renderSettings(); return; }
    await fetch("/api/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sub, prefs: prefs() }) });
  } catch (e) { /* riprova al prossimo salvataggio */ }
}
async function enableNotif() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("Permesso notifiche non concesso"); renderSettings(); return; }
    const reg = await navigator.serviceWorker.ready;
    const { key } = await (await fetch("/api/vapid")).json();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) });
    const res = await fetch("/api/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sub, prefs: prefs() }) });
    if (!res.ok) throw new Error((await res.json()).error);
    S.notif = true; save(); renderSettings(); toast("Notifiche attivate 🎉");
  } catch (e) { toast("Errore: " + e.message); }
}
async function disableNotif() {
  const sub = await currentSub();
  if (sub) {
    await fetch("/api/unsubscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  S.notif = false; save(); renderSettings(); toast("Notifiche disattivate");
}

// ---------- installazione ----------
let deferredInstall = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; renderSettings(); });

// ---------- eventi ----------
function bind() {
  $$(".tabs button").forEach((b) => b.onclick = () => {
    $$(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${b.dataset.view}`));
    const ball = b.querySelector(".tab-ball"); // il pallone rotola a ogni tocco, anche se la scheda è già aperta
    if (ball) { ball.classList.remove("roll"); void ball.getBoundingClientRect(); ball.classList.add("roll"); }
    scrollTo(0, 0);
  });
  $("#refresh").onclick = () => loadAll(true);
  $("#themeBtn").onclick = () => {
    const next = THEMES[(THEMES.indexOf(S.theme) + 1) % THEMES.length];
    setTheme(next);
    toast(`Tema: ${next[0].toUpperCase() + next.slice(1)}`);
  };
  $("#photoInput").onchange = async (e) => {
    const files = [...e.target.files]; if (!files.length) return;
    let list = getPhotos(), added = 0, last = null;
    for (const f of files) {
      if (list.length >= MAX_PHOTOS) { toast(`Massimo ${MAX_PHOTOS} foto`); break; }
      try {
        const data = await loadPhoto(f);
        const p = { id: "p" + Date.now() + Math.floor(Math.random() * 1000), data };
        try { savePhotos([...list, p]); } catch (err) { toast("Memoria piena: elimina qualche foto"); break; }
        list = [...list, p]; added++; last = p;
      } catch (err) { /* foto non leggibile: salto */ }
    }
    if (last) { S.art = "foto:" + last.id; try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ } }
    renderArtPicker(); renderList();
    toast(added ? (added === 1 ? "Foto aggiunta" : `${added} foto aggiunte`) : "Non riesco a usare questa foto");
    e.target.value = "";
  };
  $("#arts").onclick = (e) => {
    const del = e.target.closest("[data-del]");
    if (del) {
      if (!confirm("Eliminare questa foto dall'app?")) return;
      savePhotos(getPhotos().filter((p) => p.id !== del.dataset.del));
      if (S.art === "foto:" + del.dataset.del) S.art = "ragazza";
      try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ }
      renderArtPicker(); renderList(); toast("Foto eliminata");
      return;
    }
    const b = e.target.closest(".art-opt"); if (!b) return;
    if (b.dataset.art === "add") { $("#photoInput").click(); return; }
    S.art = b.dataset.art; randomPick = null;
    try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ }
    renderArtPicker(); renderList(); toast(S.art === "casuale" ? "Immagine a sorpresa a ogni apertura" : "Immagine cambiata");
  };
  $("#themes").onclick = (e) => { const b = e.target.closest(".theme-opt"); if (b) setTheme(b.dataset.themeOpt); };
  $("#showPast").onchange = renderList;
  $("#showOthers").checked = !!S.others;
  $("#showOthers").onchange = (e) => {
    S.others = e.target.checked;
    try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ }
    renderList(); renderCal();
  };
  $("#chips").onclick = (e) => {
    const c = e.target.closest(".chip"); if (!c) return;
    hidden.has(c.dataset.k) ? hidden.delete(c.dataset.k) : hidden.add(c.dataset.k);
    renderList(); renderCal();
  };
  $("#rankChips").onclick = (e) => { const c = e.target.closest(".chip"); if (!c) return; rankSel = c.dataset.k; renderRank(); };
  $("#clubTeams").onchange = (e) => { S.club = { ...S.club, [e.target.value]: e.target.checked }; save(); render(); };
  $("#liveUrl").value = S.live || "";
  $("#liveUrl").onchange = (e) => {
    const v = e.target.value.trim(), u = normUrl(v);
    if (v && !u) { toast("Link non valido"); return; }
    S.live = u; e.target.value = u; save(); render(); toast(u ? "Link della diretta salvato" : "Link della diretta rimosso");
  };
  $("#liveTest").onclick = () => { const u = normUrl(S.live); if (u) window.open(u, "_blank", "noopener"); else toast("Inserisci prima il link"); };
  $("#appTitle").value = S.title || "";
  $("#appTitle").onchange = (e) => { S.title = e.target.value.trim() || "Volley Calendar"; save(); render(); };
  $("#prevM").onclick = () => { const [y, m] = calMonth.split("-").map(Number); const d = new Date(y, m - 2, 1); calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; renderCal(); };
  $("#nextM").onclick = () => { const [y, m] = calMonth.split("-").map(Number); const d = new Date(y, m, 1); calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; renderCal(); };
  $("#grid").onclick = (e) => { const d = e.target.closest(".day[data-d]"); if (!d) return; selDay = selDay === d.dataset.d ? null : d.dataset.d; renderCal(); };
  $("#refs").onclick = (e) => { const b = e.target.closest("[data-edit]"); if (b) editRef({ ...S.refs[+b.dataset.edit] }, +b.dataset.edit); };
  $("#addRef").onclick = pickCampionato;
  $$(".rem").forEach((c) => c.onchange = () => { S.reminders = $$(".rem").filter((x) => x.checked).map((x) => +x.value); save(); });
  $("#changes").onchange = (e) => { S.changes = e.target.checked; save(); };
  $("#hour").innerHTML = Array.from({ length: 15 }, (_, i) => i + 7).map((h) => `<option value="${h}">${h}:00</option>`).join("");
  $("#hour").onchange = (e) => { S.hour = +e.target.value; save(); };
  $("#notifOn").onclick = enableNotif;
  $("#notifOff").onclick = disableNotif;
  $("#notifTest").onclick = async () => {
    const sub = await currentSub();
    if (!sub) { toast("Notifiche non attive"); return; }
    const r = await fetch("/api/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    toast(r.ok ? "Notifica di prova inviata" : "Invio non riuscito");
  };
  $("#copyIcs").onclick = async () => {
    try { await navigator.clipboard.writeText(icsUrl()); toast("Link copiato"); } catch (e) { prompt("Copia il link:", icsUrl()); }
  };
  $("#installBtn").onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; renderSettings(); };
  $("#share").onclick = async () => {
    const data = { title: S.title, text: "Il calendario delle partite di pallavolo", url: location.origin };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(location.origin); toast("Link copiato"); } } catch (e) { /* annullato */ }
  };
}

function focusFromUrl() {
  const g = new URLSearchParams(location.search).get("gara");
  if (!g) return;
  setTimeout(() => {
    const el = document.getElementById(`g-${g}`);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); }
  }, 400);
}

applyTheme();
bind();
initPoi({ S: () => S, save, toast, esc, openSheet });
initTours({ S: () => S, save, toast, openSheet, render });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
loadAll().then(() => { focusFromUrl(); syncPush(); });
