// Calendario Pallavolo – app (PWA). Tutte le scelte restano salvate su questo telefono.
import { ART, ART_NAMES } from "/art.js";

const PALETTE = ["#E8505B", "#14A3A3", "#7B5CD6", "#F2A516", "#2E86DE", "#E15FA0", "#3BAA5C", "#8D6E63"];
const BOLOGNA = { b: "https://bologna.federvolley.it", s: "2450", c: "70", p: "17192" };
// Configurazione iniziale: i 4 campionati di Pallavolo Ozzano 2026/27.
const DEFAULT = {
  title: "Pallavolo Ozzano",
  refs: [
    { ...BOLOGNA, id: "94702", t: "Ozzano", n: "Under 13 Eccellenza", sh: "U13", color: PALETTE[0] },
    { ...BOLOGNA, id: "93134", t: "Ozzano", n: "Under 14 Eccellenza", sh: "U14", color: PALETTE[1] },
    { ...BOLOGNA, id: "93140", t: "Ozzano", n: "Under 15 Femminile", sh: "U15", color: PALETTE[2] },
    { ...BOLOGNA, id: "93829", t: "Ozzano", n: "Trofeo Benuzzi", sh: "Benuzzi", color: PALETTE[3] },
  ],
  reminders: [3, 1, 0], hour: 9, changes: true, notif: false, theme: "classico", art: "ragazza",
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
let hidden = new Set();
let calMonth = null, selDay = null;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem("pv-settings"));
    if (s && Array.isArray(s.refs)) return { ...DEFAULT, ...s };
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
const THEMES = ["classico", "manga", "notte"];
const THEME_COLOR = { classico: "#16325C", manga: "#111111", notte: "#0B1B33" };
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
  $("#refresh").classList.remove("spin");
  render();
  if (errs.length) toast(`Non riesco ad aggiornare ${errs.length === 1 ? errs[0] : errs.length + " campionati"}`);
  else if (fresh) toast("Calendario aggiornato");
}
function allMatches() {
  const out = [];
  for (const r of S.refs) {
    const d = DATA[refKey(r)];
    if (!d) continue;
    for (const m of d.matches) if (teamOk(m, r.t)) out.push({ ...m, ref: r });
  }
  return out.sort((a, b) => `${a.date || "9"}${a.time || ""}`.localeCompare(`${b.date || "9"}${b.time || ""}`));
}

// ---------- link utili ----------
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
  const q = new URLSearchParams({
    action: "TEMPLATE", text: `🏐 ${m.ref.sh || ""} ${m.home} – ${m.away}`.trim(), dates, ctz: "Europe/Rome",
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
  const cfg = { name: S.title || "Partite pallavolo", r: S.refs.map((r) => ({ id: r.id, s: r.s, c: r.c, p: r.p, b: r.b !== BOLOGNA.b ? r.b : undefined, t: r.t, n: r.n, sh: r.sh })) };
  return `${location.origin}/cal/${b64u(JSON.stringify(cfg))}.ics`;
}

// ---------- disegno ----------
function dateBadge(m) {
  const d = new Date(m.date + "T12:00:00");
  return `<div class="date"><b>${d.getDate()}</b><span>${GG[d.getDay()]}</span></div>`;
}
function matchCard(m) {
  const past = m.date && m.date < todayStr();
  const home = isMe(m.home, m.ref.t);
  const res = m.result ? `<span class="res">${esc(m.result)}</span>${m.sets.length ? ` <span class="sets">(${esc(m.sets.join(", "))})</span>` : ""}` : "";
  return `<article class="match ${past ? "past" : ""}" id="g-${esc(m.ref.id)}-${esc(m.gara)}" style="--c:${m.ref.color}">
    ${m.date ? dateBadge(m) : ""}
    <div class="info">
      <div class="meta"><span>${esc(m.time ? "ore " + m.time : "orario da definire")} · ${esc(m.ref.sh || m.ref.n)}</span>
        <span class="tag ${home ? "home" : ""}">${home ? "IN CASA" : "TRASFERTA"}</span></div>
      <div class="teams"><span class="${isMe(m.home, m.ref.t) ? "me" : ""}">${esc(m.home)}</span> – <span class="${isMe(m.away, m.ref.t) ? "me" : ""}">${esc(m.away)}</span></div>
      ${res ? `<div>${res}</div>` : ""}
      ${m.venue || m.address ? `<div class="venue">📍 ${esc([m.venue, m.address].filter(Boolean).join(" · "))}</div>` : ""}
      ${past ? "" : `<div class="btns">
        <a class="btn sm" href="${esc(mapsUrl(m))}" target="_blank" rel="noopener">🧭 Portami in palestra</a>
        ${m.date ? `<a class="btn sm ghost" href="${esc(gcalUrl(m))}" target="_blank" rel="noopener">📅 Aggiungi al calendario</a>` : ""}
      </div>`}
    </div></article>`;
}
function countdown(m) {
  const t = new Date(`${m.date}T${m.time || "12:00"}:00`) - new Date();
  const days = Math.floor(t / 86400000);
  if (m.date === todayStr()) return "Oggi!";
  if (days < 1) return "Domani";
  return `Tra ${Math.ceil(t / 86400000)} giorni`;
}
function renderList() {
  const all = allMatches().filter((m) => !hidden.has(refKey(m.ref)));
  const today = todayStr();
  const showPast = $("#showPast").checked;
  const next = all.find((m) => m.date && m.date >= today);
  $("#next").innerHTML = next ? `<div class="hero">${heroArt()}
      <div class="lbl">Prossima partita · ${esc(next.ref.sh || next.ref.n)}</div>
      <div class="teams">${esc(next.home)} – ${esc(next.away)}</div>
      <div class="when">${esc(new Date(next.date + "T12:00:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }))}${next.time ? " · ore " + esc(next.time) : ""}</div>
      ${next.venue ? `<div class="when">📍 ${esc(next.venue)}</div>` : ""}
      <span class="count">${countdown(next)}</span>
      <div class="btns"><a class="btn sm" style="background:var(--sun);color:var(--navy)" href="${esc(mapsUrl(next))}" target="_blank" rel="noopener">🧭 Portami in palestra</a>
      <a class="btn sm ghost" href="${esc(gcalUrl(next))}" target="_blank" rel="noopener">📅 Calendario</a></div></div>` : "";
  $("#chips").innerHTML = S.refs.length > 1 ? S.refs.map((r) =>
    `<button class="chip ${hidden.has(refKey(r)) ? "" : "on"}" data-k="${esc(refKey(r))}" style="--c:${r.color}">${esc(r.sh || r.n)}</button>`).join("") : "";
  const list = all.filter((m) => showPast || !m.date || m.date >= today);
  if (!S.refs.length) {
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
function renderCal() {
  const all = allMatches().filter((m) => m.date && !hidden.has(refKey(m.ref)));
  if (!calMonth) {
    const n = all.find((m) => m.date >= todayStr());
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
  const today = todayStr();
  for (let d = 1; d <= days; d++) {
    const ds = `${calMonth}-${String(d).padStart(2, "0")}`;
    const ms = by[d] || [];
    html += `<button class="day ${ms.length ? "has" : ""} ${ds === today ? "today" : ""} ${selDay === ds ? "sel" : ""}" data-d="${ds}">${d}
      <div class="dots">${ms.map((m) => `<i class="dot" style="--c:${m.ref.color}"></i>`).join("")}</div></button>`;
  }
  $("#grid").innerHTML = html;
  const shown = selDay && selDay.startsWith(calMonth) ? all.filter((m) => m.date === selDay) : all.filter((m) => m.date.startsWith(calMonth));
  $("#dayList").innerHTML = `<div class="month">${selDay && selDay.startsWith(calMonth) ? "Partite del giorno" : "Partite del mese"}</div>` +
    (shown.length ? shown.map(matchCard).join("") : `<div class="empty-state">Nessuna partita.</div>`);
}
// ---------- immagine della home (disegni o foto personale) ----------
function getPhoto() { try { return localStorage.getItem("pv-photo"); } catch (e) { return null; } }
function heroArt() {
  const photo = getPhoto();
  if (S.art === "foto" && photo) return `<div class="hero-art photo"><img src="${photo}" alt=""></div>`;
  return `<div class="hero-art">${ART[S.art] || ART.ragazza}</div>`;
}
function renderArtPicker() {
  const photo = getPhoto();
  $("#arts").innerHTML = Object.keys(ART).map((k) => `<button type="button" class="art-opt ${S.art === k ? "on" : ""}" data-art="${k}">
    ${ART[k].replaceAll(`i${k}-`, `p${k}-`)}<span>${esc(ART_NAMES[k])}</span></button>`).join("") +
    `<button type="button" class="art-opt photo-opt ${S.art === "foto" ? "on" : ""}" data-art="foto">
      ${photo ? `<img src="${photo}" alt="">` : `<div class="ph">📷<small>Scegli</small></div>`}<span>La tua foto</span></button>`;
  $("#photoTools").hidden = !photo;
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
  $("#title").textContent = S.title || "Calendario Pallavolo";
  const upd = Object.values(DATA).map((d) => d.updated).filter(Boolean).sort().pop();
  $("#subtitle").textContent = upd ? `Aggiornato ${new Date(upd).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Partite dal sito FIPAV";
  renderList(); renderCal(); renderSettings();
}

// ---------- aggiunta / modifica campionato ----------
function openSheet(title, html) {
  $("#sheetTitle").textContent = title;
  $("#sheetBody").innerHTML = html;
  $("#sheet").showModal();
}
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
      editRef({ ...r, t: "", color: PALETTE[S.refs.length % PALETTE.length] }, -1);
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
      editRef({ b: base.b || BOLOGNA.b, s: base.s, c: base.c, p: base.p, id: b.dataset.id, n: b.textContent, t: "", color: PALETTE[S.refs.length % PALETTE.length] }, -1);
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
    <div class="field"><span>Squadra da seguire</span><input type="text" id="fTeam" value="${esc(r.t || "")}" placeholder="es. Ozzano"></div>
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
  try {
    const d = await fetchRef(r);
    teams = d.teams;
    if (!r.n) $("#fName").value = d.name;
    if (!$("#fShort").value) $("#fShort").value = short(d.name);
    drawTeams(teams);
    if (!d.matches.length) $("#teamList").innerHTML = `<p class="muted">In questa pagina non trovo partite. Il calendario potrebbe non essere ancora pubblicato.</p>`;
  } catch (e) { $("#teamList").innerHTML = `<p class="muted">Non riesco a leggere il campionato (${esc(e.message)}).</p>`; }
  $("#fTeam").oninput = () => drawTeams(teams);
  $("#teamList").onclick = (e) => { const b = e.target.closest(".opt"); if (!b) return; $("#fTeam").value = b.textContent; drawTeams(teams); };
  $("#fSave").onclick = () => {
    const nr = { ...r, n: $("#fName").value.trim(), sh: $("#fShort").value.trim(), t: $("#fTeam").value.trim(), color };
    if (idx < 0) { if (S.refs.some((x) => refKey(x) === refKey(nr))) { toast("Campionato già presente"); return; } S.refs.push(nr); }
    else S.refs[idx] = nr;
    save(); $("#sheet").close(); loadAll(); toast("Salvato");
  };
  if (idx >= 0) $("#fDel").onclick = () => {
    if (!confirm("Rimuovere questo campionato?")) return;
    S.refs.splice(idx, 1); save(); $("#sheet").close(); render();
  };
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
  return { refs: S.refs.map(({ id, s, c, p, b, t, n, sh }) => ({ id, s, c, p, b, t, n, sh })), reminders: S.reminders, hour: S.hour, changes: S.changes !== false };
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
    scrollTo(0, 0);
  });
  $("#refresh").onclick = () => loadAll(true);
  $("#themeBtn").onclick = () => {
    const next = THEMES[(THEMES.indexOf(S.theme) + 1) % THEMES.length];
    setTheme(next);
    toast(`Tema: ${next[0].toUpperCase() + next.slice(1)}`);
  };
  $("#photoInput").onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = await loadPhoto(file);
      localStorage.setItem("pv-photo", data);
      S.art = "foto"; localStorage.setItem("pv-settings", JSON.stringify(S));
      renderArtPicker(); renderList(); toast("Foto impostata");
    } catch (err) { toast("Non riesco a usare questa foto"); }
    e.target.value = "";
  };
  $("#photoChange").onclick = () => $("#photoInput").click();
  $("#photoRemove").onclick = () => {
    try { localStorage.removeItem("pv-photo"); } catch (err) { /* ignora */ }
    if (S.art === "foto") S.art = "ragazza";
    try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ }
    renderArtPicker(); renderList(); toast("Foto rimossa");
  };
  $("#arts").onclick = (e) => {
    const b = e.target.closest(".art-opt"); if (!b) return;
    if (b.dataset.art === "foto" && !getPhoto()) { $("#photoInput").click(); return; }
    S.art = b.dataset.art;
    try { localStorage.setItem("pv-settings", JSON.stringify(S)); } catch (err) { /* ignora */ }
    renderArtPicker(); renderList(); toast("Immagine cambiata");
  };
  $("#themes").onclick = (e) => { const b = e.target.closest(".theme-opt"); if (b) setTheme(b.dataset.themeOpt); };
  $("#showPast").onchange = renderList;
  $("#chips").onclick = (e) => {
    const c = e.target.closest(".chip"); if (!c) return;
    hidden.has(c.dataset.k) ? hidden.delete(c.dataset.k) : hidden.add(c.dataset.k);
    renderList(); renderCal();
  };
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
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
loadAll().then(() => { focusFromUrl(); syncPush(); });
