// Tornei ed eventi extra: importati da un link, da un file (Excel/CSV/PDF) o aggiunti a mano.
import { parseSequence, htmlToSequence, linesToSequence, csvToRows, rowsToSequence, isPlaceholder } from "/tour-core.js";

let X;
const COLORS = ["#E05297", "#0FA3A3", "#F28C28", "#5B7CFA", "#2BA864", "#B5651D"];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s) => document.querySelector(s);
const tours = () => (X.S().tours = X.S().tours || []);
const nT = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const short = (n) => {
  let s = String(n || "Torneo").replace(/\d+\s*[°ªo]\s*/g, "").replace(/\b(torneo|volley|pallavolo|edizione)\b/gi, "").split(/\s[-–]\s/)[0].replace(/\s+/g, " ").trim().replace(/^(di|del|della|dei|delle|degli|dello)\s+/i, "") || String(n);
  if (s.length <= 16) return s;
  const cut = s.slice(0, 17).replace(/\s+\S*$/, "");
  return cut.length >= 6 ? cut : s.slice(0, 15) + "…";
};
const fd = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" }) : "data da definire");
const teamHas = (name, team) => team && nT(name).includes(nT(team));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function groupLetter(t) {
  for (const [g, list] of Object.entries(t.groups || {})) if (list.some((x) => teamHas(x.team, t.team) || nT(x.team) === nT(t.team))) return (g.match(/\S+$/) || [""])[0];
  return "";
}

export function tourRefs() {
  return tours().map((t) => ({ id: "t" + t.id, b: "tour", n: t.name, sh: t.sh || short(t.name), color: t.color, t: t.team || "", live: t.live || "", tour: t.id }));
}

// partite dei tornei nello stesso formato delle partite FIPAV
export function tourMatches(withOthers) {
  const out = [];
  const refs = tourRefs();
  tours().forEach((t, ti) => {
    const ref = refs[ti], L = groupLetter(t);
    const reL = L ? new RegExp(`\\b(girone|gruppo|pool|gir\\.?)\\s*${L}\\b`, "i") : null;
    t.matches.forEach((m, i) => {
      let mine = !t.team || teamHas(m.home, t.team) || teamHas(m.away, t.team);
      let maybe = false;
      if (!mine && reL && ((isPlaceholder(m.home) && reL.test(m.home)) || (isPlaceholder(m.away) && reL.test(m.away)))) { mine = true; maybe = true; }
      if (!mine && !withOthers) return;
      const custom = t.venues && t.venues[m.venue];
      out.push({ ...m, sets: m.sets || [], gara: `${t.id}-${i}`, ref, mine, maybe, tour: true,
        address: custom || (m.venue ? t.city || "" : t.city || ""), poiQ2: custom || (m.venue ? [m.venue, t.city].filter(Boolean).join(", ") : t.city || "") });
    });
  });
  return out;
}

// dati per le notifiche (vanno al server insieme alle altre preferenze)
export function toursPrefs() {
  const td = today();
  return tours().map((t) => ({ n: t.name, m: tourMatches(false).filter((m) => m.ref.tour === t.id && m.date && m.date >= td).slice(0, 30)
    .map((m) => ({ id: `${t.id}:${m.date}:${m.time}:${nT(m.home).slice(0, 12)}`, date: m.date, time: m.time, venue: m.venue, t: (m.maybe ? "Possibile: " : "") + (m.away ? `${m.home} – ${m.away}` : m.home) })) })).filter((x) => x.m.length);
}

// ---------- aggiornamento dal link ----------
export async function refreshTours(force = false) {
  let changed = false;
  await Promise.all(tours().filter((t) => t.url).map(async (t) => {
    const last = t.matches.reduce((a, m) => (m.date > a ? m.date : a), "");
    if (!force && (Date.now() - (t.at || 0) < 15 * 60000 || (last && last < today()))) return;
    try {
      const r = await fetch("/api/import?url=" + encodeURIComponent(t.url));
      const j = await r.json();
      if (j.matches && j.matches.length) { t.matches = j.matches; t.groups = j.groups; t.teams = j.teams; t.at = Date.now(); changed = true; }
    } catch (e) { /* riproverò */ }
  }));
  if (changed) X.save();
  return changed;
}

// ---------- lettura dei file ----------
function loadScript(src) {
  return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => ko(new Error("Serve la connessione a internet per leggere questo file")); document.head.appendChild(s); });
}
function firstTitle(seq) {
  for (const it of seq) {
    const t = it.text != null ? String(it.text).trim() : "";
    if (it.cells) return "";
    if (t.length >= 4 && t.length <= 70 && !/^(foglio|sheet|page|pagina)\s*\d*$/i.test(t) && !/\d{1,2}[.:]\d{2}/.test(t)) return t;
  }
  return "";
}
const withTitle = (seq) => { const r = parseSequence(seq); r.title = r.title || firstTitle(seq); return r; };
async function readFile(f) {
  const name = f.name.toLowerCase();
  if (/\.(csv|txt)$/.test(name)) {
    const txt = await f.text();
    const rows = csvToRows(txt);
    return withTitle(rows.some((r) => r.length > 2) ? rowsToSequence(rows) : linesToSequence(txt.split(/\r?\n/)));
  }
  if (/\.(xlsx|xls|ods)$/.test(name)) {
    if (!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
    const seq = [];
    for (const sn of wb.SheetNames) {
      if (wb.SheetNames.length > 1) seq.push({ text: sn });
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, dateNF: "dd/mm/yyyy", defval: "" });
      seq.push(...rowsToSequence(rows));
    }
    return withTitle(seq);
  }
  if (/\.pdf$/.test(name)) {
    if (!window.pdfjsLib) await loadScript("https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
    const pdf = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
    const seq = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      // raggruppo i pezzi di testo per riga (stessa altezza) e per colonna (spazi grandi)
      const rows = new Map();
      for (const it of tc.items) {
        if (!it.str.trim()) continue;
        const y = Math.round(it.transform[5] / 3) * 3;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x: it.transform[4], w: it.width, s: it.str });
      }
      for (const y of [...rows.keys()].sort((a, b) => b - a)) {
        const parts = rows.get(y).sort((a, b) => a.x - b.x);
        const cells = [];
        let prevEnd = -1e9;
        for (const pt of parts) {
          if (pt.x - prevEnd > 8 || !cells.length) cells.push(pt.s); else cells[cells.length - 1] += (pt.x - prevEnd > 1.5 ? " " : "") + pt.s;
          prevEnd = pt.x + pt.w;
        }
        seq.push(...rowsToSequence([cells]));
      }
    }
    return withTitle(seq);
  }
  throw new Error("Formato non supportato: usa PDF, Excel (xls/xlsx), ODS o CSV");
}

// ---------- interfaccia ----------
function guessTeam(teams) {
  const keys = (X.S().refs || []).map((r) => r.t).filter(Boolean);
  for (const k of keys) { const hit = teams.find((t) => teamHas(t, k)); if (hit) return hit; }
  return "";
}

function teamOptions(teams, sel) {
  return `<option value="">Tutte le squadre</option>` + teams.map((t) => `<option ${nT(t) === nT(sel) ? "selected" : ""}>${esc(t)}</option>`).join("");
}

function previewList(t) {
  const fake = { ...t, id: "_p" };
  const S = X.S(); const save = S.tours; S.tours = [fake];
  const ms = tourMatches(false); S.tours = save;
  const mine = ms.filter((m) => !m.maybe), maybe = ms.filter((m) => m.maybe);
  const row = (m) => `<div class="tp-row ${m.maybe ? "maybe" : ""}"><b>${esc(fd(m.date))} · ${esc(m.time || "")}</b><span>${esc(m.away ? `${m.home} – ${m.away}` : m.home)}</span><small>${esc([m.phase, m.venue].filter(Boolean).join(" · "))}</small></div>`;
  return `<p class="muted small">Trovate <b>${t.matches.length}</b> partite in tutto${t.team ? `, <b>${mine.length}</b> di ${esc(t.team)}` : ""}${maybe.length ? ` e <b>${maybe.length}</b> possibili nella fase finale` : ""}.</p>
    <div class="tp-list">${(t.team ? ms : ms.slice(0, 40)).map(row).join("") || `<p class="muted small">Nessuna partita per questa squadra.</p>`}</div>`;
}

function editSheet(t, isNew) {
  const venues = [...new Set(t.matches.map((m) => m.venue).filter(Boolean))];
  X.openSheet(isNew ? "Controlla e conferma" : t.name, `
    <label class="fld">Nome<input id="tpName" value="${esc(t.name)}" maxlength="60"></label>
    ${t.teams && t.teams.length ? `<label class="fld">Squadra da seguire<select id="tpTeam">${teamOptions(t.teams, t.team)}</select></label>` : ""}
    <label class="fld">Città del torneo<input id="tpCity" value="${esc(t.city || "")}" placeholder="es. Vicenza" maxlength="60"></label>
    <div class="tp-colors">${COLORS.map((c) => `<button type="button" class="tp-c ${c === t.color ? "on" : ""}" data-col="${c}" style="background:${c}"></button>`).join("")}</div>
    <div id="tpPrev">${previewList(t)}</div>
    ${venues.length ? `<details class="tp-ven"><summary>Indirizzi delle palestre (${venues.length})</summary>
      <p class="muted small">Servono per «Portami in palestra» e «Nei dintorni». Se lasci vuoto, uso nome della palestra + città.</p>
      ${venues.map((v, i) => `<label class="fld">${esc(v)}<input data-ven="${i}" value="${esc((t.venues || {})[v] || "")}" placeholder="Via, numero, città"></label>`).join("")}</details>` : ""}
    <label class="fld">Link della diretta (facoltativo)<input id="tpLive" value="${esc(t.live || "")}" placeholder="https://facebook.com/…" inputmode="url"></label>
    ${t.url ? `<p class="muted small">🔄 I risultati e la fase finale si aggiornano da soli dal sito del torneo.</p>` : ""}
    <div class="btns">
      <button type="button" class="btn" id="tpSave">${isNew ? "✓ Aggiungi al calendario" : "✓ Salva"}</button>
      ${isNew ? "" : `<button type="button" class="btn ghost" id="tpDel">🗑 Elimina</button>`}
    </div>`);
  const body = $("#sheetBody");
  const read = () => {
    t.name = $("#tpName").value.trim() || t.name;
    if ($("#tpTeam")) t.team = $("#tpTeam").value;
    t.city = $("#tpCity").value.trim();
    t.live = $("#tpLive").value.trim();
    t.venues = {};
    body.querySelectorAll("[data-ven]").forEach((inp) => { if (inp.value.trim()) t.venues[venues[+inp.dataset.ven]] = inp.value.trim(); });
  };
  body.onchange = (e) => { if (e.target.id === "tpTeam") { read(); $("#tpPrev").innerHTML = previewList(t); } };
  body.onclick = (e) => {
    const c = e.target.closest("[data-col]");
    if (c) { t.color = c.dataset.col; body.querySelectorAll(".tp-c").forEach((b) => b.classList.toggle("on", b === c)); return; }
    if (e.target.id === "tpSave") {
      read();
      t.sh = short(t.name);
      if (isNew) tours().push(t);
      X.save(); X.render(); renderSettings(); $("#sheet").close();
      X.toast(isNew ? "Torneo aggiunto al calendario 🏆" : "Salvato");
    }
    if (e.target.id === "tpDel" && confirm(`Eliminare «${t.name}» dal calendario?`)) {
      X.S().tours = tours().filter((x) => x.id !== t.id);
      X.save(); X.render(); renderSettings(); $("#sheet").close(); X.toast("Torneo eliminato");
    }
  };
}

function newTour(res, src) {
  const t = { id: Date.now().toString(36), name: res.title || "Torneo", color: COLORS[tours().length % COLORS.length], src,
    url: res.url || "", team: "", city: "", venues: {}, matches: res.matches, groups: res.groups || {}, teams: res.teams || [], at: Date.now() };
  t.team = guessTeam(t.teams);
  return t;
}

function importLink() {
  X.openSheet("Importa da link", `<p class="muted small">Incolla l'indirizzo della pagina del torneo con il calendario delle partite (es. la pagina della categoria).</p>
    <label class="fld">Link<input id="tlUrl" placeholder="https://…" inputmode="url"></label>
    <div class="btns"><button type="button" class="btn" id="tlGo">Leggi il calendario</button></div><p id="tlMsg" class="muted small"></p>`);
  $("#sheetBody").onclick = async (e) => {
    if (e.target.id !== "tlGo") return;
    const u = $("#tlUrl").value.trim();
    if (!u) return;
    $("#tlMsg").textContent = "Leggo la pagina…";
    try {
      const r = await fetch("/api/import?url=" + encodeURIComponent(/^https?:/i.test(u) ? u : "https://" + u));
      const j = await r.json();
      if (!j.matches || !j.matches.length) { $("#tlMsg").textContent = j.error || "Non ho trovato partite in questa pagina."; return; }
      editSheet(newTour(j, "link"), true);
    } catch (err) { $("#tlMsg").textContent = "Non riesco a leggere la pagina. Controlla il link e la connessione."; }
  };
}

function importFile() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".pdf,.xls,.xlsx,.ods,.csv,.txt";
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    X.openSheet("Importa da file", `<div class="poi-load"><span class="spin"></span> Leggo «${esc(f.name)}»…</div>`);
    try {
      const res = await readFile(f);
      if (!res.matches.length) {
        $("#sheetBody").innerHTML = `<p>Nel file non ho trovato partite con data e orario.</p><p class="muted small">Funziona meglio con tabelle che hanno una colonna per l'ora e una o due per le squadre (es. «Ozzano – Jesolo»). Puoi anche aggiungere le partite a mano.</p>`;
        return;
      }
      res.title = res.title || f.name.replace(/\.[^.]+$/, "");
      editSheet(newTour(res, "file"), true);
    } catch (e) { $("#sheetBody").innerHTML = `<p>${esc(e.message)}</p>`; }
  };
  inp.click();
}

function manualSheet(t) {
  const isNew = !t;
  t = t || { id: Date.now().toString(36), name: "", color: COLORS[tours().length % COLORS.length], src: "manual", team: "", city: "", venues: {}, matches: [], groups: {}, teams: [], at: Date.now() };
  const m = t.matches[0] || { date: "", time: "", venue: "", home: "", away: "", end: "" };
  X.openSheet(isNew ? "Nuovo evento" : "Modifica evento", `
    <label class="fld">Nome dell'evento<input id="mnName" value="${esc(t.name)}" placeholder="es. Torneo di Vicenza" maxlength="60"></label>
    <div class="fld2"><label class="fld">Dal<input type="date" id="mnDate" value="${esc(m.date)}"></label>
      <label class="fld">Al (se dura più giorni)<input type="date" id="mnEnd" value="${esc(m.end || "")}"></label></div>
    <label class="fld">Ora<input type="time" id="mnTime" value="${esc(m.time)}"></label>
    <label class="fld">Palestra<input id="mnVenue" value="${esc(m.venue)}" placeholder="es. PalaAltair"></label>
    <label class="fld">Indirizzo<input id="mnAddr" value="${esc((t.venues || {})[m.venue] || t.city || "")}" placeholder="Via, numero, città"></label>
    <label class="fld">Link della diretta (facoltativo)<input id="mnLive" value="${esc(t.live || "")}" inputmode="url"></label>
    <div class="btns"><button type="button" class="btn" id="mnSave">✓ Salva</button>${isNew ? "" : `<button type="button" class="btn ghost" id="mnDel">🗑 Elimina</button>`}</div>`);
  $("#sheetBody").onclick = (e) => {
    if (e.target.id === "mnSave") {
      const name = $("#mnName").value.trim(), date = $("#mnDate").value;
      if (!name || !date) { X.toast("Servono almeno nome e data"); return; }
      const venue = $("#mnVenue").value.trim(), addr = $("#mnAddr").value.trim(), end = $("#mnEnd").value;
      t.name = name; t.sh = short(name); t.live = $("#mnLive").value.trim();
      t.venues = venue && addr ? { [venue]: addr } : {}; t.city = venue ? "" : addr;
      t.matches = [{ date, end: end && end > date ? end : "", time: $("#mnTime").value, venue: venue || addr, home: name, away: "", phase: end && end > date ? `fino a ${fd(end)}` : "", sets: [], result: "" }];
      if (!venue && addr) t.venues = { [addr]: addr };
      if (isNew) tours().push(t);
      X.save(); X.render(); renderSettings(); $("#sheet").close(); X.toast("Evento salvato");
    }
    if (e.target.id === "mnDel" && confirm(`Eliminare «${t.name}»?`)) {
      X.S().tours = tours().filter((x) => x.id !== t.id); X.save(); X.render(); renderSettings(); $("#sheet").close();
    }
  };
}

export function renderSettings() {
  const box = $("#toursList"); if (!box) return;
  const ms = tourMatches(false);
  box.innerHTML = tours().map((t) => {
    const n = ms.filter((m) => m.ref.tour === t.id && !m.maybe).length;
    const when = t.at ? new Date(t.at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    return `<div class="ref-item tour-item" style="--c:${t.color}"><span class="dot" style="background:${t.color}"></span>
      <div class="t"><b>${esc(t.name)}</b><span>${t.src === "manual" ? esc(fd(t.matches[0]?.date)) : `${esc(t.team || "Tutte le squadre")} · ${n} partite${t.url ? ` · agg. ${esc(when)}` : ""}`}</span></div>
      <button type="button" class="btn sm ghost" data-tedit="${t.id}">Modifica</button></div>`;
  }).join("") || `<p class="muted small">Nessun torneo o evento extra.</p>`;
}

export function initTours(ctx) {
  X = ctx;
  renderSettings();
  const b = $("#toursBox"); if (!b) return;
  b.onclick = (e) => {
    if (e.target.closest("#tImpLink")) importLink();
    else if (e.target.closest("#tImpFile")) importFile();
    else if (e.target.closest("#tManual")) manualSheet();
    const ed = e.target.closest("[data-tedit]");
    if (ed) { const t = tours().find((x) => x.id === ed.dataset.tedit); if (t) (t.src === "manual" ? manualSheet(t) : editSheet(t, false)); }
  };
}
