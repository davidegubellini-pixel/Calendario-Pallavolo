// Scouting: 3 livelli, salvataggio sul telefono, archivio online condiviso (codice + PIN), statistiche.
// Le giocatrici sono identificate solo dal numero di maglia.

const LEVELS = {
  1: { name: "Base", desc: "Per ogni punto: a chi va e come." },
  2: { name: "Giocatrici", desc: "Come il base, con il numero di maglia di chi fa il punto o l'errore." },
  3: { name: "Avanzato", desc: "Ogni fondamentale con il voto, come lo scout delle squadre." },
};
const KIND_US = { att: "Attacco", muro: "Muro", ace: "Ace", err: "Errore avversario" };
const KIND_THEM = { att: "Attacco", muro: "Muro", ace: "Ace", err: "Nostro errore" };
const FUND = { B: "Battuta", R: "Ricezione", A: "Alzata", T: "Attacco", M: "Muro", D: "Difesa" };
const GRADES = [
  { g: "#", label: "#", tip: "perfetto / punto" }, { g: "+", label: "+", tip: "positivo" }, { g: "!", label: "!", tip: "sufficiente" },
  { g: "-", label: "−", tip: "negativo" }, { g: "/", label: "/", tip: "scarso / murato" }, { g: "=", label: "=", tip: "errore" },
];

let C; // contesto passato da app.js
const $ = (s) => document.querySelector(s);
const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "–");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- archivio locale ----------
function loadScouts() { try { return JSON.parse(localStorage.getItem("pv-scouts") || "[]"); } catch (e) { return []; } }
function saveScouts(list) {
  try { localStorage.setItem("pv-scouts", JSON.stringify(list)); return true; } catch (e) { C.toast("Memoria del telefono piena"); return false; }
}
function upsert(s) { const l = loadScouts().filter((x) => x.id !== s.id); l.unshift(s); saveScouts(l); }
const getArchives = () => (C.S().archives || []);
function setArchives(a) { C.S().archives = a; C.save(); }

// ---------- punteggio ----------
function pointOf(ev, level) {
  if (level < 3) return ev.p;
  if (ev.p) return ev.p; // punti inseriti a mano
  if (ev.g === "#" && "BTM".includes(ev.f)) return "us";
  if (ev.g === "=") return "them";
  return null;
}
function setTotals(set, level) {
  let us = 0, them = 0;
  for (const e of set.ev) { const p = pointOf(e, level); if (p === "us") us++; else if (p === "them") them++; }
  return { us, them };
}
function recompute(s) {
  for (const set of s.sets) Object.assign(set, setTotals(set, s.level));
  s.won = s.sets.filter((x) => x.closed && x.us > x.them).length;
  s.lost = s.sets.filter((x) => x.closed && x.them > x.us).length;
}
const target = (s) => (s.sets.length >= 5 ? 15 : 25);

// ---------- schermata principale della scheda Scout ----------
export function renderScout() {
  const list = loadScouts();
  const mine = list.filter((x) => !x.source);
  const live = mine.filter((x) => x.status === "live");
  const arch = getArchives();
  const item = (s) => {
    const sets = s.sets.filter((x) => x.us || x.them).map((x) => `${x.us}-${x.them}`).join(" · ");
    return `<div class="sc-item">
      <div class="sc-lv l${s.level}">L${s.level}</div>
      <div class="sc-t"><b>${C.esc(s.usName)} – ${C.esc(s.themName)}</b>
        <span>${C.esc(fmtDate(s.date))}${s.camp ? " · " + C.esc(s.camp) : ""}${sets ? " · " + sets : ""}${s.source ? " · 📥 archivio" : ""}${s.published ? " · ✅ pubblicato" : ""}</span></div>
      <div class="sc-act">
        ${s.status === "live" ? `<button class="btn sm" data-resume="${s.id}">Riprendi</button>` : `<button class="btn sm ghost" data-view-scout="${s.id}">Statistiche</button>`}
        <button class="icon-btn dark sm" data-menu="${s.id}" aria-label="Altre azioni">⋯</button>
      </div></div>`;
  };
  $("#scoutBody").innerHTML = `
    <div class="card sc-new">
      <h3 class="st-title">Nuovo scouting</h3>
      <p class="muted small">Scegli la partita e il livello: durante la gara basta toccare i pulsanti, funziona anche senza internet.</p>
      <button class="btn" id="scNew">＋ Inizia uno scouting</button>
    </div>
    ${live.length ? `<h2>In corso</h2>${live.map(item).join("")}` : ""}
    <h2>I miei scouting</h2>
    ${mine.filter((x) => x.status !== "live").map(item).join("") || `<p class="muted small">Ancora nessuno scouting completato.</p>`}
    <h2>Archivi condivisi</h2>
    <div class="card">
      ${arch.length ? arch.map((a) => `<div class="sc-arch"><div><b>${C.esc(a.name || a.code)}</b><span>Codice <code>${C.esc(fmtCode(a.code))}</code>${a.pin ? " · puoi pubblicare" : " · solo lettura"}</span></div>
          <div class="sc-act"><button class="btn sm" data-sync="${a.code}">Scarica</button><button class="icon-btn dark sm" data-arch-menu="${a.code}" aria-label="Altre azioni">⋯</button></div></div>`).join("")
        : `<p class="muted small">Collega l'archivio della squadra per scaricare gli scouting degli altri genitori e pubblicare i tuoi.</p>`}
      <div class="btns"><button class="btn sm" id="scLink">Collega archivio</button><button class="btn sm ghost" id="scCreate">Crea archivio</button></div>
    </div>
    ${list.filter((x) => x.source).length ? `<h2>Scaricati dall'archivio</h2>${list.filter((x) => x.source).map(item).join("")}` : ""}
    <h2>Statistiche scouting</h2>
    <div id="scStats"></div>`;
  renderStats();
}

// ---------- nuovo scouting ----------
function newScout() {
  const today = C.todayStr();
  const upcoming = C.allMatches().filter((m) => m.date && m.date >= addDays(today, -3) && m.date <= addDays(today, 14)).slice(0, 8);
  C.openSheet("Nuovo scouting", `
    <div class="grp">Partita</div>
    ${upcoming.map((m, i) => `<button type="button" class="opt" data-m="${i}"><b>${C.esc(m.home)} – ${C.esc(m.away)}</b><small>${C.esc(fmtDate(m.date))} ${m.time || ""} · ${C.esc(m.ref.sh || m.ref.n || "")}</small></button>`).join("")}
    <button type="button" class="opt" data-m="manual">✏️ Altra partita (scrivo io i nomi)</button>
    <div id="scManual" hidden>
      <div class="field"><span>La nostra squadra</span><input type="text" id="scUs" value="${C.esc(C.S().refs.find((r) => r.t)?.t || "")}"></div>
      <div class="field"><span>Avversari</span><input type="text" id="scThem"></div>
    </div>
    <div class="grp">Livello</div>
    ${[1, 2, 3].map((l) => `<button type="button" class="opt lvl" data-l="${l}"><b>Livello ${l} · ${LEVELS[l].name}</b><small>${LEVELS[l].desc}</small></button>`).join("")}
    <div class="field" id="scRosterBox" hidden><span>Numeri di maglia delle nostre giocatrici (separati da virgola)</span>
      <input type="text" id="scRoster" inputmode="numeric" placeholder="es. 1, 3, 5, 7, 8, 10, 12, 14"></div>
    <div class="field"><span>Il tuo nome o soprannome (facoltativo, compare nell'archivio)</span><input type="text" id="scAuthor" value="${C.esc(C.S().scoutAuthor || "")}" maxlength="30"></div>
    <div class="btns"><button type="button" class="btn" id="scStart">Inizia</button></div>`);
  let pick = upcoming.length ? 0 : "manual", level = 1;
  const draw = () => {
    document.querySelectorAll("#sheetBody [data-m]").forEach((b) => b.classList.toggle("on", String(b.dataset.m) === String(pick)));
    document.querySelectorAll("#sheetBody .lvl").forEach((b) => b.classList.toggle("on", +b.dataset.l === level));
    $("#scManual").hidden = pick !== "manual";
    $("#scRosterBox").hidden = level === 1;
  };
  const lastRoster = C.S().scoutRoster || "";
  $("#scRoster").value = lastRoster;
  draw();
  $("#sheetBody").onclick = (e) => {
    const m = e.target.closest("[data-m]"), l = e.target.closest(".lvl");
    if (m) { pick = m.dataset.m === "manual" ? "manual" : +m.dataset.m; draw(); }
    if (l) { level = +l.dataset.l; draw(); }
  };
  $("#scStart").onclick = () => {
    let usName, themName, date = today, camp = "", time = "";
    if (pick === "manual") {
      usName = $("#scUs").value.trim(); themName = $("#scThem").value.trim();
      if (!usName || !themName) { C.toast("Scrivi i nomi delle due squadre"); return; }
    } else {
      const m = upcoming[pick], t = m.ref.t || "";
      const homeIsUs = !t || C.isMe(m.home, t);
      usName = homeIsUs ? m.home : m.away; themName = homeIsUs ? m.away : m.home;
      date = m.date; camp = m.ref.sh || m.ref.n || ""; time = m.time || "";
    }
    const roster = [...new Set($("#scRoster").value.split(/[^0-9]+/).filter(Boolean).map(Number))].sort((a, b) => a - b);
    if (level > 1 && !roster.length) { C.toast("Inserisci i numeri di maglia"); return; }
    const author = $("#scAuthor").value.trim();
    const st = C.S(); st.scoutAuthor = author; if (roster.length) st.scoutRoster = roster.join(", "); C.save();
    const s = { v: 1, id: uid(), level, date, time, camp, usName, themName, author, roster, sets: [{ us: 0, them: 0, ev: [] }], status: "live", createdAt: Date.now() };
    upsert(s);
    $("#sheet").close();
    openLive(s.id);
  };
}

// ---------- schermata live ----------
let L = null; // { s, sel: {n, f}, pending }
function openLive(id) {
  const s = loadScouts().find((x) => x.id === id);
  if (!s) return;
  L = { s, sel: { n: null, f: null }, pending: null };
  document.body.classList.add("sc-live-open");
  $("#scoutLive").hidden = false;
  try { navigator.wakeLock && navigator.wakeLock.request("screen").then((w) => (L.wake = w)).catch(() => {}); } catch (e) { /* ignora */ }
  drawLive();
}
function closeLive() {
  if (L && L.wake) L.wake.release().catch(() => {});
  L = null;
  document.body.classList.remove("sc-live-open");
  $("#scoutLive").hidden = true;
  renderScout();
}
function persist() { recompute(L.s); L.s.updatedAt = Date.now(); upsert(L.s); }
function addEvent(ev) {
  const s = L.s, set = s.sets[s.sets.length - 1];
  set.ev.push({ ...ev, t: Date.now() });
  recompute(s);
  const tg = target(s);
  if ((set.us >= tg || set.them >= tg) && Math.abs(set.us - set.them) >= 2) {
    set.closed = true;
    recompute(s);
    C.toast(`Set ${set.us > set.them ? "vinto" : "perso"} ${set.us}-${set.them}`);
    s.sets.push({ us: 0, them: 0, ev: [] });
  }
  persist();
  if (navigator.vibrate) navigator.vibrate(25);
  drawLive();
}
function undo() {
  const s = L.s;
  let set = s.sets[s.sets.length - 1];
  if (!set.ev.length && s.sets.length > 1) { s.sets.pop(); set = s.sets[s.sets.length - 1]; delete set.closed; }
  if (set.ev.length) set.ev.pop(); else { C.toast("Niente da annullare"); return; }
  persist(); drawLive();
}
function evText(e, level) {
  const p = pointOf(e, level);
  const who = e.n != null ? `n° ${e.n} ` : "";
  if (level === 3 && !e.p) return `${who}${FUND[e.f]} ${e.g}${p ? (p === "us" ? " → punto nostro" : " → punto loro") : ""}`;
  return `${p === "us" ? "🟢 Punto nostro" : "🔴 Punto loro"}: ${(p === "us" ? KIND_US : KIND_THEM)[e.k] || "altro"}${who ? " (" + who.trim() + ")" : ""}`;
}
function drawLive() {
  const s = L.s, set = s.sets[s.sets.length - 1];
  const all = s.sets.flatMap((x) => x.ev);
  const log = all.slice(-4).reverse().map((e) => `<li>${C.esc(evText(e, s.level))}</li>`).join("");
  const short = (n) => C.esc(n.replace(/^(pallavolo|volley|polisportiva|asd|a\.s\.d\.)\s+/i, "").slice(0, 18));
  let panel = "";
  if (s.level < 3) {
    panel = `<div class="sc-cols">
      <div class="sc-col us"><div class="sc-h">PUNTO NOSTRO</div>${Object.entries(KIND_US).map(([k, v]) => `<button class="sc-b" data-p="us" data-k="${k}">${v}</button>`).join("")}</div>
      <div class="sc-col them"><div class="sc-h">PUNTO LORO</div>${Object.entries(KIND_THEM).map(([k, v]) => `<button class="sc-b" data-p="them" data-k="${k}">${v}</button>`).join("")}</div>
    </div>`;
    if (L.pending) {
      const lab = (L.pending.p === "us" ? KIND_US : KIND_THEM)[L.pending.k];
      panel += `<div class="sc-pick"><div class="sc-h">Chi? · ${C.esc(lab)}</div>
        <div class="sc-nums">${s.roster.map((n) => `<button class="sc-n" data-n="${n}">${n}</button>`).join("")}<button class="sc-n q" data-n="?">?</button></div>
        <button class="btn sm ghost" data-cancel>Annulla</button></div>`;
    }
  } else {
    panel = `<div class="sc-step"><div class="sc-h">1 · Giocatrice</div><div class="sc-nums">${s.roster.map((n) => `<button class="sc-n ${L.sel.n === n ? "on" : ""}" data-sn="${n}">${n}</button>`).join("")}</div></div>
      <div class="sc-step"><div class="sc-h">2 · Fondamentale</div><div class="sc-fund">${Object.entries(FUND).map(([f, v]) => `<button class="sc-f ${L.sel.f === f ? "on" : ""}" data-sf="${f}">${v}</button>`).join("")}</div></div>
      <div class="sc-step"><div class="sc-h">3 · Valutazione</div><div class="sc-grades">${GRADES.map((x) => `<button class="sc-g g${"#+!-/=".indexOf(x.g)}" data-g="${x.g}" ${L.sel.n == null || !L.sel.f ? "disabled" : ""}><b>${x.label}</b><small>${x.tip}</small></button>`).join("")}</div></div>
      <div class="sc-cols mini"><button class="sc-b us" data-p="us" data-k="err">＋ Punto nostro (errore loro)</button><button class="sc-b them" data-p="them" data-k="att">＋ Punto loro</button></div>`;
  }
  $("#scoutLive").innerHTML = `
    <div class="sc-top"><button class="icon-btn" data-close aria-label="Chiudi">✕</button><div class="sc-title">Scouting L${s.level} · ${C.esc(s.camp || "partita")}</div><button class="icon-btn" data-undo aria-label="Annulla">↶</button></div>
    <div class="sc-board">
      <div class="sc-team"><span>${short(s.usName)}</span><b>${set.us}</b><i>${s.won}</i></div>
      <div class="sc-mid">SET ${s.sets.length}<small>${s.sets.filter((x) => x.closed).map((x) => `${x.us}-${x.them}`).join(" ")}</small></div>
      <div class="sc-team them"><span>${short(s.themName)}</span><b>${set.them}</b><i>${s.lost}</i></div>
    </div>
    <div class="sc-panel">${panel}</div>
    <ul class="sc-log">${log || "<li class='muted'>Tocca i pulsanti a ogni punto</li>"}</ul>
    <div class="sc-foot"><button class="btn sm ghost" data-endset>Chiudi set</button><button class="btn sm" data-end>Fine partita</button></div>`;
}
function liveClick(e) {
  if (!L) return;
  const s = L.s, b = e.target.closest("button"); if (!b) return;
  if (b.dataset.close != null) { persist(); closeLive(); return; }
  if (b.dataset.undo != null) { undo(); return; }
  if (b.dataset.cancel != null) { L.pending = null; drawLive(); return; }
  if (b.dataset.endset != null) {
    const set = s.sets[s.sets.length - 1];
    if (!set.us && !set.them) { C.toast("Il set è vuoto"); return; }
    if (!confirm(`Chiudere il set sul ${set.us}-${set.them}?`)) return;
    set.closed = true; s.sets.push({ us: 0, them: 0, ev: [] }); persist(); drawLive(); return;
  }
  if (b.dataset.end != null) {
    if (!confirm("Finire lo scouting di questa partita?")) return;
    const last = s.sets[s.sets.length - 1];
    if (!last.ev.length && s.sets.length > 1) s.sets.pop(); else if (last.ev.length) last.closed = true;
    s.status = "done"; persist();
    const id = s.id; closeLive(); afterFinish(id); return;
  }
  if (b.dataset.sn != null) { L.sel.n = +b.dataset.sn; drawLive(); return; }
  if (b.dataset.sf != null) { L.sel.f = b.dataset.sf; drawLive(); return; }
  if (b.dataset.g != null) { addEvent({ n: L.sel.n, f: L.sel.f, g: b.dataset.g }); L.sel.f = null; drawLive(); return; }
  if (b.dataset.n != null) {
    const ev = { ...L.pending, n: b.dataset.n === "?" ? null : +b.dataset.n };
    L.pending = null; addEvent(ev); return;
  }
  if (b.dataset.p) {
    const p = b.dataset.p, k = b.dataset.k;
    const needsPlayer = s.level === 2 && ((p === "us" && k !== "err") || (p === "them" && k === "err"));
    if (needsPlayer) { L.pending = { p, k }; drawLive(); return; }
    addEvent({ p, k });
  }
}
function afterFinish(id) {
  const arch = getArchives().filter((a) => a.pin);
  C.openSheet("Scouting salvato ✅", `<p>Lo trovi in «I miei scouting» con le sue statistiche.</p>
    ${arch.length ? `<p class="muted small">Vuoi pubblicarlo nell'archivio della squadra?</p>
      ${arch.map((a) => `<button type="button" class="opt" data-pub="${a.code}"><b>Pubblica in «${C.esc(a.name || a.code)}»</b><small>Codice ${C.esc(fmtCode(a.code))}</small></button>`).join("")}`
      : `<p class="muted small">Per condividerlo con gli altri genitori collega un archivio (con il PIN) nella scheda Scout.</p>`}
    <div class="btns"><button type="button" class="btn ghost" id="scLater">Più tardi</button></div>`);
  $("#scLater").onclick = () => $("#sheet").close();
  document.querySelectorAll("#sheetBody [data-pub]").forEach((b) => (b.onclick = () => publish(id, b.dataset.pub)));
}

// ---------- archivio online ----------
async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Errore ${r.status}`);
  return j;
}
async function publish(id, code) {
  const s = loadScouts().find((x) => x.id === id), a = getArchives().find((x) => x.code === code);
  if (!s || !a) return;
  try {
    const { source, published, ...clean } = s;
    await api("/api/archive/publish", { code, pin: a.pin, scout: clean });
    s.published = (s.published || []).concat(code).filter((v, i, arr) => arr.indexOf(v) === i);
    upsert(s); C.toast("Pubblicato nell'archivio ✅");
    if ($("#sheet").open) $("#sheet").close();
    renderScout();
  } catch (e) { C.toast(e.message); }
}
async function sync(code) {
  try {
    const j = await api(`/api/archive/${code}`);
    const list = loadScouts(), have = new Set(list.map((x) => x.id));
    const arch = getArchives(); const a = arch.find((x) => x.code === code); if (a) { a.name = j.name; setArchives(arch); }
    let n = 0;
    for (const it of j.items) {
      if (have.has(it.id)) continue;
      const s = await api(`/api/archive/${code}/${it.id}`);
      list.unshift({ ...s, source: code, status: "done" }); n++;
    }
    saveScouts(list);
    C.toast(n ? `${n} scouting scaricati` : "Nessuno scouting nuovo");
    renderScout();
  } catch (e) { C.toast(e.message); }
}
function linkArchive() {
  C.openSheet("Collega un archivio", `
    <div class="field"><span>Codice archivio (te lo dà chi l'ha creato)</span><input type="text" id="arCode" placeholder="es. ABCD-2345" autocapitalize="characters"></div>
    <div class="field"><span>PIN per pubblicare (facoltativo: senza PIN puoi solo scaricare)</span><input type="text" id="arPin" inputmode="numeric" maxlength="6" placeholder="6 cifre"></div>
    <div class="btns"><button type="button" class="btn" id="arGo">Collega</button></div>`);
  $("#arGo").onclick = async () => {
    const code = $("#arCode").value.toUpperCase().replace(/[^A-Z0-9]/g, ""), pin = $("#arPin").value.trim();
    if (code.length < 6) { C.toast("Codice non valido"); return; }
    try {
      const j = await api(`/api/archive/${code}`);
      if (pin) await api("/api/archive/check-pin", { code, pin });
      const arch = getArchives().filter((x) => x.code !== code);
      arch.push({ code, name: j.name, pin: pin || "" }); setArchives(arch);
      $("#sheet").close(); C.toast(`Archivio «${j.name}» collegato`);
      sync(code);
    } catch (e) { C.toast(e.message); }
  };
}
function createArchive() {
  C.openSheet("Crea un archivio", `
    <p class="muted small">Crea l'archivio una sola volta per squadra (es. «Ozzano U14 2026/27»). Riceverai un codice da dare ai genitori e un PIN per chi pubblica.</p>
    <div class="field"><span>Nome dell'archivio</span><input type="text" id="arName" maxlength="60" placeholder="es. Ozzano U14 2026/27"></div>
    <div class="btns"><button type="button" class="btn" id="arMake">Crea</button></div>`);
  $("#arMake").onclick = async () => {
    const name = $("#arName").value.trim(); if (!name) { C.toast("Scrivi un nome"); return; }
    try {
      const j = await api("/api/archive/create", { name });
      const arch = getArchives(); arch.push({ code: j.code, name: j.name, pin: j.pin }); setArchives(arch);
      showCodes(j);
      renderScout();
    } catch (e) { C.toast(e.message); }
  };
}
function showCodes(a) {
  const text = `Archivio scouting «${a.name}» su Volley Calendar\nCodice archivio: ${fmtCode(a.code)}${a.pin ? `\nPIN per pubblicare: ${a.pin}` : ""}\nApri l'app → Scout → Collega archivio.`;
  C.openSheet("Archivio pronto", `
    <div class="sc-codes"><div><span>Codice archivio</span><b>${C.esc(fmtCode(a.code))}</b><small>da dare a tutti i genitori (solo lettura)</small></div>
    ${a.pin ? `<div><span>PIN per pubblicare</span><b>${C.esc(a.pin)}</b><small>solo a chi fa lo scouting</small></div>` : ""}</div>
    <p class="muted small">Conserva il PIN: senza non si può pubblicare né cancellare. Lo trovi anche dal menu ⋯ dell'archivio.</p>
    <div class="btns"><button type="button" class="btn" id="arShare">Condividi</button><button type="button" class="btn ghost" id="arShareRO">Condividi solo il codice</button></div>`);
  const share = async (t) => { try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); C.toast("Copiato"); } } catch (e) { /* annullato */ } };
  $("#arShare").onclick = () => share(text);
  $("#arShareRO").onclick = () => share(`Archivio scouting «${a.name}» su Volley Calendar\nCodice archivio: ${fmtCode(a.code)}\nApri l'app → Scout → Collega archivio.`);
}
function scoutMenu(id) {
  const s = loadScouts().find((x) => x.id === id); if (!s) return;
  const arch = getArchives().filter((a) => a.pin);
  C.openSheet(`${s.usName} – ${s.themName}`, `
    ${s.status === "live" ? `<button type="button" class="opt" data-a="resume"><b>Riprendi lo scouting</b></button>` : `<button type="button" class="opt" data-a="stats"><b>Statistiche di questa partita</b></button>`}
    ${!s.source && s.status !== "live" ? arch.map((a) => `<button type="button" class="opt" data-pub="${a.code}"><b>Pubblica in «${C.esc(a.name || a.code)}»</b>${(s.published || []).includes(a.code) ? "<small>già pubblicato: lo aggiorna</small>" : ""}</button>`).join("") : ""}
    ${!s.source && s.status !== "live" ? `<button type="button" class="opt" data-a="reopen"><b>Riapri per correggere</b></button>` : ""}
    <button type="button" class="opt" data-a="del" style="color:var(--red)"><b>Elimina da questo telefono</b>${s.source ? "<small>resta nell'archivio online</small>" : ""}</button>`);
  $("#sheetBody").onclick = (e) => {
    const b = e.target.closest(".opt"); if (!b) return;
    if (b.dataset.pub) { publish(id, b.dataset.pub); return; }
    const a = b.dataset.a; $("#sheet").close();
    if (a === "resume") openLive(id);
    if (a === "stats") { scSel = id; renderStats(); document.querySelector("#scStats").scrollIntoView({ behavior: "smooth" }); }
    if (a === "reopen") { s.status = "live"; const last = s.sets[s.sets.length - 1]; if (last.closed) s.sets.push({ us: 0, them: 0, ev: [] }); upsert(s); openLive(id); }
    if (a === "del" && confirm("Eliminare questo scouting dal telefono?")) { saveScouts(loadScouts().filter((x) => x.id !== id)); renderScout(); }
  };
}
function archMenu(code) {
  const a = getArchives().find((x) => x.code === code); if (!a) return;
  C.openSheet(a.name || code, `
    <button type="button" class="opt" data-a="codes"><b>Mostra codice${a.pin ? " e PIN" : ""}</b></button>
    <button type="button" class="opt" data-a="pin"><b>${a.pin ? "Cambia PIN salvato" : "Inserisci il PIN per pubblicare"}</b></button>
    <button type="button" class="opt" data-a="unlink" style="color:var(--red)"><b>Scollega da questo telefono</b><small>l'archivio online non viene cancellato</small></button>`);
  $("#sheetBody").onclick = async (e) => {
    const b = e.target.closest(".opt"); if (!b) return;
    if (b.dataset.a === "codes") { showCodes(a); return; }
    if (b.dataset.a === "pin") {
      const pin = prompt("PIN per pubblicare (6 cifre):", a.pin || ""); if (pin == null) return;
      try { if (pin) await api("/api/archive/check-pin", { code, pin }); a.pin = pin; setArchives(getArchives().map((x) => (x.code === code ? a : x))); C.toast("PIN salvato"); $("#sheet").close(); renderScout(); } catch (err) { C.toast(err.message); }
      return;
    }
    if (b.dataset.a === "unlink" && confirm("Scollegare l'archivio da questo telefono?")) { setArchives(getArchives().filter((x) => x.code !== code)); $("#sheet").close(); renderScout(); }
  };
}

// ---------- statistiche ----------
let scSel = "all"; // "all", un campionato "c:<nome>", o l'id di uno scouting
function renderStats() {
  const list = loadScouts().filter((x) => x.status !== "live");
  const box = $("#scStats"); if (!box) return;
  if (!list.length) { box.innerHTML = `<p class="muted small">Le statistiche compaiono dopo il primo scouting completato (tuo o scaricato dall'archivio).</p>`; return; }
  const camps = [...new Set(list.map((x) => x.camp).filter(Boolean))];
  const one = list.find((x) => x.id === scSel);
  const chosen = one ? [one] : scSel.startsWith?.("c:") ? list.filter((x) => x.camp === scSel.slice(2)) : list;
  const chips = `<div class="filters">${[["all", "Tutti"], ...camps.map((c) => ["c:" + c, c])].map(([k, v]) => `<button class="chip ${scSel === k ? "on" : ""}" data-scsel="${C.esc(k)}" style="--c:var(--navy)">${C.esc(v)}</button>`).join("")}
    ${one ? `<button class="chip on" style="--c:var(--red)">${C.esc(one.themName)} · ${C.esc(fmtDate(one.date))}</button>` : ""}</div>`;
  box.innerHTML = chips + statsHtmlFor(chosen);
}

// statistiche (squadra, giocatrici, fondamentali) per un gruppo di scouting
export function statsHtmlFor(chosen) {
  const T = { us: { att: 0, muro: 0, ace: 0, err: 0 }, them: { att: 0, muro: 0, ace: 0, err: 0 }, sw: 0, sl: 0, games: chosen.length };
  const P = {}; // per giocatrice
  const pl = (n) => (P[n] ||= { n, pt: 0, att: 0, muro: 0, ace: 0, err: 0, F: {} });
  let lv3 = false, lv2 = false;
  for (const s of chosen) {
    recompute(s); T.sw += s.won; T.sl += s.lost;
    if (s.level >= 2) lv2 = true; if (s.level === 3) lv3 = true;
    for (const e of s.sets.flatMap((x) => x.ev)) {
      const p = pointOf(e, s.level);
      if (s.level < 3 || e.p) {
        if (p) T[p][e.k || "err"]++;
        if (e.n != null) { const x = pl(e.n); if (p === "us") { x.pt++; x[e.k]++; } else x.err++; }
      } else {
        const k = { T: "att", M: "muro", B: "ace" }[e.f];
        if (p === "us") T.us[k]++; if (p === "them") T.them.err++;
        if (e.n != null) {
          const x = pl(e.n); const F = (x.F[e.f] ||= { tot: 0, "#": 0, "+": 0, "!": 0, "-": 0, "/": 0, "=": 0 });
          F.tot++; F[e.g]++;
          if (p === "us") { x.pt++; x[k]++; } if (e.g === "=") x.err++;
        }
      }
    }
  }
  const sumU = T.us.att + T.us.muro + T.us.ace + T.us.err, sumT = T.them.att + T.them.muro + T.them.ace + T.them.err;
  const bars = (o, labels, tot, col) => Object.entries(labels).map(([k, v]) => `<div class="st-row"><span>${v}</span><b>${o[k]} <small class="muted">${pct(o[k], tot)}</small></b></div><div class="bar"><i style="flex:${o[k] || 0.001};background:${col}"></i><i style="flex:${Math.max(0.001, tot - o[k])};background:var(--line)"></i></div>`).join("");
  let html = `<div class="card stats"><h3 class="st-title">Squadra · ${chosen.length} ${chosen.length === 1 ? "partita" : "partite"}</h3>
    <div class="kpis"><div><b class="ok">${sumU}</b><span>punti nostri</span></div><div><b class="ko">${sumT}</b><span>punti loro</span></div><div><b>${T.sw}–${T.sl}</b><span>set</span></div><div><b>${pct(sumU, sumU + sumT)}</b><span>punti vinti</span></div></div>
    <h4>Come facciamo punto</h4>${bars(T.us, KIND_US, sumU, "var(--ok)")}
    <h4>Come lo prendono loro</h4>${bars(T.them, KIND_THEM, sumT, "var(--ko)")}</div>`;
  const players = Object.values(P).sort((a, b) => a.n - b.n);
  if (lv2 && players.length) {
    html += `<div class="card stats"><h3 class="st-title">Giocatrici (per numero di maglia)</h3><div class="tbl"><table>
      <thead><tr><th>N°</th><th>Punti</th><th>Attacco</th><th>Muro</th><th>Ace</th><th>Errori</th></tr></thead>
      <tbody>${players.map((x) => `<tr><td><b>${x.n}</b></td><td><b>${x.pt}</b></td><td>${x.att}</td><td>${x.muro}</td><td>${x.ace}</td><td>${x.err}</td></tr>`).join("")}</tbody></table></div></div>`;
  }
  if (lv3) {
    const f = (x, k) => x.F[k] || { tot: 0, "#": 0, "+": 0, "!": 0, "-": 0, "/": 0, "=": 0 };
    const eff = (F, minus) => (F.tot ? Math.round(((F["#"] - minus.reduce((a, g) => a + F[g], 0)) / F.tot) * 100) + "%" : "–");
    html += `<div class="card stats"><h3 class="st-title">Fondamentali (livello avanzato)</h3><div class="tbl"><table>
      <thead><tr><th>N°</th><th>Batt.</th><th>Ace</th><th>Err B</th><th>Ric.</th><th>Ric+ %</th><th>Ric# %</th><th>Att.</th><th>Eff. att</th><th>Muri</th><th>Dif+ %</th></tr></thead>
      <tbody>${players.map((x) => { const B = f(x, "B"), R = f(x, "R"), T2 = f(x, "T"), M = f(x, "M"), D = f(x, "D");
        return `<tr><td><b>${x.n}</b></td><td>${B.tot}</td><td>${B["#"]}</td><td>${B["="]}</td><td>${R.tot}</td><td>${pct(R["#"] + R["+"], R.tot)}</td><td>${pct(R["#"], R.tot)}</td><td>${T2.tot}</td><td>${eff(T2, ["=", "/"])}</td><td>${M["#"]}</td><td>${pct(D["#"] + D["+"], D.tot)}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="muted small">Ric+ %: ricezioni positive o perfette · Ric# %: perfette · Eff. att: (punti − errori − murate) / attacchi · Dif+ %: difese positive.</p></div>`;
  }
  return html;
}

// ---------- utilità ----------
function fmtDate(d) { if (!d) return ""; const x = new Date(d + "T12:00:00"); return x.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "2-digit" }); }
function fmtCode(c) { return String(c).replace(/(.{4})(?=.)/g, "$1-"); }
function addDays(d, n) { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }

export function initScout(ctx) {
  C = ctx;
  $("#scoutLive").addEventListener("click", liveClick);
  $("#view-scout").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "scNew") newScout();
    else if (b.id === "scLink") linkArchive();
    else if (b.id === "scCreate") createArchive();
    else if (b.dataset.resume) openLive(b.dataset.resume);
    else if (b.dataset.viewScout) { scSel = b.dataset.viewScout; renderStats(); $("#scStats").scrollIntoView({ behavior: "smooth" }); }
    else if (b.dataset.menu) scoutMenu(b.dataset.menu);
    else if (b.dataset.sync) sync(b.dataset.sync);
    else if (b.dataset.archMenu) archMenu(b.dataset.archMenu);
    else if (b.dataset.scsel) { scSel = b.dataset.scsel; renderStats(); }
  });
  renderScout();
}

// ---------- analisi scouting (scheda Classifiche) ----------
const anaSel = {}; // scelta del menu per campionato
function scoutsFor(ref) {
  const keys = [ref.sh, ref.n].filter(Boolean).map((x) => x.toLowerCase());
  return loadScouts().filter((s) => s.status !== "live" && s.camp && keys.includes(s.camp.toLowerCase()))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
// sequenza dei punti di un set: "us"/"them"
function seqOf(set, level) { return set.ev.map((e) => pointOf(e, level)).filter(Boolean); }
function runs(seq) {
  let best = { us: 0, them: 0 }, cur = 0, who = null;
  for (const p of seq) { if (p === who) cur++; else { who = p; cur = 1; } if (cur > best[p]) best[p] = cur; }
  return best;
}
function momentumSvg(s) {
  const sets = s.sets.filter((x) => x.ev.length);
  const seqs = sets.map((x) => seqOf(x, s.level));
  const total = seqs.reduce((a, q) => a + q.length, 0); if (!total) return "";
  const W = 320, H = 130, mid = H / 2;
  let maxD = 4; for (const q of seqs) { let d = 0; for (const p of q) { d += p === "us" ? 1 : -1; maxD = Math.max(maxD, Math.abs(d)); } }
  const sx = W / total, sy = (H / 2 - 12) / maxD;
  let x = 0, parts = "", seps = "", labels = "";
  seqs.forEach((q, i) => {
    let d = 0, pts = [[x, mid]];
    for (const p of q) { d += p === "us" ? 1 : -1; x += sx; pts.push([x, mid - d * sy]); }
    const poly = pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    const x0 = pts[0][0].toFixed(1), x1 = x.toFixed(1);
    parts += `<polygon points="${x0},${mid} ${poly} ${x1},${mid}" fill="url(#mg${i})" opacity=".35"/><polyline points="${poly}" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linejoin="round"/>`;
    labels += `<text x="${((pts[0][0] + x) / 2).toFixed(1)}" y="12" text-anchor="middle" font-size="9" fill="var(--grey)">Set ${i + 1} · ${sets[i].us}-${sets[i].them}</text>`;
    if (i < seqs.length - 1) seps += `<line x1="${x1}" y1="16" x2="${x1}" y2="${H - 4}" stroke="var(--line)" stroke-dasharray="3 3"/>`;
  });
  const grads = seqs.map((_, i) => `<linearGradient id="mg${i}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${H}"><stop offset="0" stop-color="#2BA864"/><stop offset=".5" stop-color="#2BA864"/><stop offset=".5" stop-color="#E8505B"/><stop offset="1" stop-color="#E8505B"/></linearGradient>`).join("");
  return `<svg class="momentum" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs>${grads}</defs>
    <line x1="0" y1="${mid}" x2="${W}" y2="${mid}" stroke="var(--grey)" stroke-width=".6"/>${seps}${parts}${labels}</svg>
    <p class="muted small">Sopra la linea siamo in vantaggio, sotto in svantaggio: più la curva si allontana, più è ampio il distacco.</p>`;
}
function insights(chosen) {
  const tips = [];
  let usPts = 0, themPts = 0, usErrOpp = 0, ourErr = 0, aceUs = 0, aceThem = 0, worstRun = { n: 0 }, bestRun = { n: 0 };
  const P = {};
  let R = { tot: 0, pos: 0 }, A = { tot: 0, pt: 0, err: 0 };
  for (const s of chosen) {
    s.sets.forEach((set, i) => {
      const r = runs(seqOf(set, s.level));
      if (r.them > worstRun.n) worstRun = { n: r.them, set: i + 1, s };
      if (r.us > bestRun.n) bestRun = { n: r.us, set: i + 1, s };
      for (const e of set.ev) {
        const p = pointOf(e, s.level);
        if (p === "us") usPts++; if (p === "them") themPts++;
        if (s.level < 3 || e.p) {
          if (p === "us" && e.k === "err") usErrOpp++;
          if (p === "them" && e.k === "err") ourErr++;
          if (p === "us" && e.k === "ace") aceUs++;
          if (p === "them" && e.k === "ace") aceThem++;
          if (p === "us" && e.n != null) P[e.n] = (P[e.n] || 0) + 1;
        } else {
          if (e.g === "=") ourErr++;
          if (e.f === "B" && e.g === "#") aceUs++;
          if (e.f === "R") { R.tot++; if (e.g === "#" || e.g === "+") R.pos++; if (e.g === "=") aceThem++; }
          if (e.f === "T") { A.tot++; if (e.g === "#") A.pt++; if (e.g === "=" || e.g === "/") A.err++; }
          if (p === "us" && e.n != null) P[e.n] = (P[e.n] || 0) + 1;
        }
      }
    });
  }
  const pc = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  if (usPts + themPts === 0) return "";
  if (pc(usErrOpp, usPts) >= 35) tips.push(`Il <b>${pc(usErrOpp, usPts)}%</b> dei nostri punti arriva da errori avversari: c'è margine per fare più punti in attacco.`);
  else if (usPts) tips.push(`Solo il <b>${pc(usErrOpp, usPts)}%</b> dei nostri punti arriva da errori avversari: i punti li costruiamo noi.`);
  if (pc(ourErr, themPts) >= 40) tips.push(`Il <b>${pc(ourErr, themPts)}%</b> dei punti avversari sono nostri errori: ridurli è il modo più veloce per vincere più set.`);
  if (aceUs || aceThem) tips.push(`Ace: <b>${aceUs}</b> fatti, <b>${aceThem}</b> subiti${aceUs > aceThem ? " — la battuta è un punto di forza" : aceThem > aceUs ? " — da curare la ricezione" : ""}.`);
  if (worstRun.n >= 4) tips.push(`Serie negativa più lunga: <b>${worstRun.n} punti di fila</b> per gli avversari (set ${worstRun.set}${chosen.length > 1 ? ", contro " + C.esc(worstRun.s.themName) : ""}).`);
  if (bestRun.n >= 4) tips.push(`Serie migliore: <b>${bestRun.n} punti di fila</b> (set ${bestRun.set}${chosen.length > 1 ? ", contro " + C.esc(bestRun.s.themName) : ""}).`);
  if (R.tot >= 5) tips.push(`Ricezione positiva: <b>${pc(R.pos, R.tot)}%</b> su ${R.tot} ricezioni.`);
  if (A.tot >= 5) tips.push(`Attacco: <b>${pc(A.pt, A.tot)}%</b> di punti e <b>${pc(A.err, A.tot)}%</b> tra errori e murate su ${A.tot} attacchi.`);
  const top = Object.entries(P).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2) tips.push(`Più punti segnati: la n° <b>${top[0]}</b> con <b>${top[1]}</b>.`);
  return tips.length ? `<div class="card stats ana-tips"><h3 class="st-title">In breve</h3><ul>${tips.map((t) => `<li>${t}</li>`).join("")}</ul></div>` : "";
}
function perSetTable(s) {
  const rows = s.sets.filter((x) => x.ev.length).map((set, i) => {
    const c = { us: { att: 0, muro: 0, ace: 0, err: 0 }, them: { att: 0, muro: 0, ace: 0, err: 0 } };
    for (const e of set.ev) {
      const p = pointOf(e, s.level); if (!p) continue;
      const k = s.level < 3 || e.p ? (e.k || "err") : p === "us" ? { T: "att", M: "muro", B: "ace" }[e.f] : "err";
      c[p][k]++;
    }
    const r = runs(seqOf(set, s.level));
    return `<tr><td><b>${i + 1}</b></td><td class="${set.us > set.them ? "okc" : "koc"}"><b>${set.us}-${set.them}</b></td><td>${c.us.att}</td><td>${c.us.muro}</td><td>${c.us.ace}</td><td>${c.us.err}</td><td>${c.them.err}</td><td>${r.us} / ${r.them}</td></tr>`;
  }).join("");
  return `<div class="card stats"><h3 class="st-title">Set per set</h3><div class="tbl"><table>
    <thead><tr><th>Set</th><th>Ris.</th><th>Att.</th><th>Muro</th><th>Ace</th><th>Err. loro</th><th>Err. nostri</th><th>Serie max</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted small">Att./Muro/Ace: nostri punti per tipo · Serie max: punti di fila nostri / loro.</p></div>`;
}
export function renderAnalysis(el, ref) {
  const list = scoutsFor(ref);
  if (!list.length) {
    el.innerHTML = `<div class="card ana"><h3 class="st-title">Analisi scouting</h3><p class="muted small">Ancora nessuno scouting per questo campionato. Fallo dalla scheda <b>Scout</b> o scaricalo dall'archivio della squadra: qui comparirà l'analisi partita per partita.</p></div>`;
    return;
  }
  const key = ref.id || ref.sh || ref.n;
  let sel = anaSel[key] || list[0].id;
  if (sel !== "all" && !list.some((s) => s.id === sel)) sel = list[0].id;
  const opts = `<option value="all" ${sel === "all" ? "selected" : ""}>Tutte le partite (${list.length})</option>` + list.map((s) => {
    const sets = s.sets.filter((x) => x.us || x.them).map((x) => `${x.us}-${x.them}`).join(" ");
    return `<option value="${s.id}" ${sel === s.id ? "selected" : ""}>${C.esc(fmtDate(s.date))} · vs ${C.esc(s.themName)} · ${sets} · L${s.level}</option>`;
  }).join("");
  const chosen = sel === "all" ? list : list.filter((s) => s.id === sel);
  let body = "";
  if (sel !== "all") {
    const s = chosen[0];
    recompute(s);
    body += `<div class="ana-head"><b>${C.esc(s.usName)} – ${C.esc(s.themName)}</b><span>${C.esc(fmtDate(s.date))} · set ${s.won}-${s.lost} · scouting livello ${s.level}${s.author ? " di " + C.esc(s.author) : ""}</span></div>`;
    body += `<div class="card stats"><h3 class="st-title">Andamento del punteggio</h3>${momentumSvg(s)}</div>`;
    body += insights(chosen) + perSetTable(s);
  } else {
    const res = list.map((s) => { recompute(s); return `<div class="st-row"><span>${C.esc(fmtDate(s.date))} · vs ${C.esc(s.themName)}</span><b class="${s.won > s.lost ? "okc" : s.won < s.lost ? "koc" : ""}">${s.won}-${s.lost}</b></div>`; }).join("");
    body += `<div class="card stats"><h3 class="st-title">Partite analizzate</h3>${res}</div>` + insights(chosen);
  }
  body += statsHtmlFor(chosen);
  el.innerHTML = `<div class="card ana"><h3 class="st-title">Analisi scouting</h3>
    <label class="ana-sel"><span>Partita</span><select data-ana="${C.esc(key)}">${opts}</select></label></div>${body}`;
  el.querySelector("select").onchange = (e) => { anaSel[key] = e.target.value; renderAnalysis(el, ref); };
}
