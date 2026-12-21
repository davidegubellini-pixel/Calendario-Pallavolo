// Lettura "generica" dei calendari dei tornei (pagine web, Excel/CSV, PDF).
// Tutto passa da una sequenza di righe: {cells:[...]} per le righe di tabella, {text} per titoli e date.

const MESI = { gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12 };
const GIORNI = { dom: 0, lun: 1, mar: 2, mer: 3, gio: 4, ven: 5, sab: 6 };
const pad = (n) => String(n).padStart(2, "0");

export function decodeEntities(s) {
  return String(s || "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&deg;/gi, "°").replace(/&egrave;/gi, "è").replace(/&eacute;/gi, "é")
    .replace(/&agrave;/gi, "à").replace(/&igrave;/gi, "ì").replace(/&ograve;/gi, "ò").replace(/&ugrave;/gi, "ù")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
const clean = (s) => decodeEntities(String(s ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

// trova una data nel testo: "Domenica 27 dicembre", "27/12", "27-12-2026", "2026-12-27"
export function findDate(text, today = new Date()) {
  const t = String(text || "").toLowerCase();
  let d, m, y, wd = null;
  let r = t.match(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  if (!r) {
    r = t.match(/\b(\d{1,2})\s*(?:°|º)?\s+(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-zàèéìòù]*\.?(?:\s+(20\d\d|\d\d)\b)?/);
    if (r) { d = +r[1]; m = MESI[r[2]]; y = r[3] ? +r[3] : 0; }
  }
  if (!r) {
    r = t.match(/(?:^|[^\d:.,])(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](20\d\d|\d\d))?(?![\d:])/);
    if (r && +r[2] >= 1 && +r[2] <= 12 && +r[1] >= 1 && +r[1] <= 31) { d = +r[1]; m = +r[2]; y = r[3] ? +r[3] : 0; } else r = null;
  }
  if (!r) return null;
  if (y && y < 100) y += 2000;
  const w = t.match(/\b(dom|lun|mar|mer|gio|ven|sab)[a-zì]*\b/);
  if (w && !/^mar(zo)?$/.test(w[0])) wd = GIORNI[w[1]];
  if (!y) {
    const cands = [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1];
    const ok = cands.filter((yy) => wd == null || new Date(yy, m - 1, d).getDay() === wd);
    // la data più vicina a oggi (i tornei di solito sono a breve)
    const score = (yy) => Math.abs(new Date(yy, m - 1, d) - today) + (new Date(yy, m - 1, d) < today - 60 * 86400000 ? 1e12 : 0);
    y = (ok.length ? ok : cands).sort((a, b) => score(a) - score(b))[0];
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const TIME = /^(\d{1,2})[.:,h](\d{2})$/;
const isTime = (c) => TIME.test(c.replace(/\s/g, ""));
const fmtTime = (c) => { const r = c.replace(/\s/g, "").match(TIME); return `${pad(+r[1])}:${r[2]}`; };
const isPhase = (c) => /^(girone|gir\.|fase|quarti|ottavi|semif|finale|final|pool|gruppo|qualif|play|incroci|1[°ª] fase|2[°ª] fase|amichevole)/i.test(c);
const isNum = (c) => /^[A-Z]{0,2}\s?\d{1,3}$/.test(c);
const isRes = (c) => /^\d\s*[-–:]\s*\d$/.test(c);
const isSet = (c) => /^\d{1,2}\s*[-–:]\s*\d{1,2}$/.test(c);
const isEmpty = (c) => !c || /^[-–—_.\s]*$/.test(c);
const HEADER_WORDS = /^(ora|orario|n°|n\.|nr\.?|num\.?|numero|gara|fase.*|ris\.?|risultato|set.*|campo|palestra|data|giorno|squadra.*|casa|ospite.*|ospiti|pt|punti|girone|luogo|note)$/i;
const isTeam = (c) => c.length >= 3 && /[a-zà-ù]{2}/i.test(c) && !isPhase(c) && !isTime(c) && !findDateStrict(c) && !HEADER_WORDS.test(c);
const findDateStrict = (c) => /^\D{0,12}\d{1,2}[\/.-]\d{1,2}([\/.-]\d{2,4})?$|^(lun|mar|mer|gio|ven|sab|dom)[a-zì]*\s+\d{1,2}/i.test(c) || /\b\d{1,2}\s+(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\b/i.test(c) && c.length < 30;

function splitTeams(c) {
  const r = c.split(/\s+(?:-|–|vs\.?|contro)\s+/i);
  return r.length === 2 && r[0].length > 1 && r[1].length > 1 ? r.map((x) => x.trim()) : null;
}

// righe -> partite
export function parseSequence(seq, today = new Date()) {
  let date = null, venue = "", phase = "", title = "";
  const matches = [], groups = {};
  let group = null, cols = null;
  const ROLE = [["date", /^(data|giorno)$/i], ["time", /^(ora|orario)$/i], ["venue", /^(campo|palestra|luogo|impianto|sede)$/i],
    ["home", /^(casa|squadra ?(1|a|casa)|locali|home)$/i], ["away", /^(ospit[ei]|squadra ?(2|b|ospite)|trasferta|away)$/i],
    ["result", /^(ris\.?|risultato|esito)$/i], ["phase", /^(fase|girone|turno)$/i], ["no", /^(n°|n\.|nr\.?|num\.?|gara)$/i]];
  for (const it of seq) {
    if (it.text != null) {
      const t = clean(it.text);
      if (!t) continue;
      if (it.title && !title) title = t;
      const d = t.length < 80 ? findDate(t, today) : null;
      if (d) { date = d; continue; }
      if (t.length < 60 && isPhase(t) || /quarti|semifinal|finali|ottavi|incroci/i.test(t) && t.length < 60) phase = t;
      continue;
    }
    const cells = it.cells.map(clean);
    const nonEmpty = cells.filter((c) => !isEmpty(c));
    if (!nonEmpty.length) continue;
    // righe con solo una data o un titolo
    if (nonEmpty.length === 1 && !isTime(nonEmpty[0])) {
      const d = findDate(nonEmpty[0], today);
      if (d && nonEmpty[0].length < 80) date = d;
      else if (/^(girone|gruppo|pool)\s+\S{1,3}$/i.test(nonEmpty[0])) group = nonEmpty[0];
      continue;
    }
    // intestazione: "Ora | N° | Fase | PALESTRA | Ris"
    if (it.head || cells.some((c) => /^(ora|orario)$/i.test(c))) {
      const g = cells.find((c) => /^(girone|gruppo|pool)\s+\S{1,3}$/i.test(c));
      const hasTime = cells.some((c) => /^(ora|orario)$/i.test(c));
      if (g && !hasTime) { group = g; groups[g] = []; continue; }
      const map = {};
      cells.forEach((c, i) => { const r = ROLE.find(([, re]) => re.test(c)); if (r && map[r[0]] == null) map[r[0]] = i; });
      cols = map.home != null && map.away != null ? map : null;
      const v = cells.filter((c) => c && !HEADER_WORDS.test(c) && !/^fase/i.test(c) && c.length > 2).sort((a, b) => b.length - a.length)[0];
      if (hasTime) venue = v || venue;
      continue;
    }
    const ti = cells.findIndex((c) => isTime(c));
    if (ti < 0) {
      // tabelle dei gironi: "SQUADRA | punti"
      if (group && nonEmpty.length <= 3 && isTeam(nonEmpty[0])) { (groups[group] = groups[group] || []).push({ team: nonEmpty[0], pt: /^\d+$/.test(nonEmpty[1] || "") ? +nonEmpty[1] : null }); }
      continue;
    }
    group = null;
    const m = { date, time: fmtTime(cells[ti]), venue, phase, no: "", home: "", away: "", result: "", sets: [] };
    if (cols) {
      const g = (k) => (cols[k] != null ? cells[cols[k]] || "" : "");
      m.home = g("home"); m.away = g("away");
      if (g("venue")) m.venue = g("venue");
      if (g("date")) m.date = findDate(g("date"), today) || m.date;
      if (g("phase")) m.phase = g("phase");
      if (g("no")) m.no = g("no");
      if (isRes(g("result"))) m.result = g("result").replace(/\s/g, "").replace(/[–:]/, "-");
      cells.forEach((c, i) => { if (![cols.home, cols.away, cols.result, cols.time].includes(i) && isSet(c) && m.result) m.sets.push(c.replace(/\s/g, "")); });
      if (m.home && m.away) matches.push(m);
      continue;
    }
    // "Girone A Asolo - Torbole": separo la fase dal resto
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i].match(/^((?:girone|gruppo|pool)\s+\S{1,3})\s+(.{3,})$/i);
      if (r && i !== ti) { m.phase = r[1]; cells[i] = r[2]; }
    }
    // una cella con "Squadra A - Squadra B": è quella delle squadre, le altre "nomi" sono il campo
    const pi = cells.findIndex((c, i) => i !== ti && splitTeams(c) && !isRes(c) && !isSet(c));
    if (pi >= 0) {
      [m.home, m.away] = splitTeams(cells[pi]);
      const v = cells.find((c, i) => i !== pi && i !== ti && isTeam(c) && !isPhase(c));
      if (v) m.venue = v;
      cells.forEach((c, i) => { if (i > pi && isRes(c) && !m.result) m.result = c.replace(/\s/g, "").replace(/[–:]/, "-"); else if (i > pi && isSet(c)) m.sets.push(c.replace(/\s/g, "")); });
      const ph = cells.find((c) => isPhase(c)); if (ph) m.phase = ph;
      matches.push(m);
      continue;
    }
    const rest = cells.map((c, i) => ({ c, i })).filter((x) => x.i !== ti);
    for (const { c } of rest) {
      if (isEmpty(c)) continue;
      if (!m.home || !m.away) {
        const d = findDateStrict(c) ? findDate(c, today) : null;
        if (d) { m.date = d; continue; }
      }
      if (!m.phase || m.phase === phase) { if (isPhase(c) && !m.home) { m.phase = c; continue; } }
      if (!m.no && isNum(c) && !m.home) { m.no = c; continue; }
      if (!m.home && isTeam(c)) { const two = splitTeams(c); if (two) { [m.home, m.away] = two; } else m.home = c; continue; }
      if (m.home && !m.away && isTeam(c)) { m.away = c; continue; }
      if (m.away && !m.result && isRes(c)) { m.result = c.replace(/\s/g, "").replace(/[–:]/, "-"); continue; }
      if (m.away && isSet(c)) { m.sets.push(c.replace(/\s/g, "").replace(/[–:]/, "-")); continue; }
      if (m.away && isTeam(c) && !m.venueCell) { m.venueCell = c; continue; }
    }
    if (m.venueCell) { if (!venue) m.venue = m.venueCell; delete m.venueCell; }
    if (!m.home || !m.away) continue;
    if (m.result && !m.sets.length && /^[0-3]-[0-3]$/.test(m.result) === false) m.result = "";
    matches.push(m);
  }
  const teams = new Set();
  Object.values(groups).forEach((l) => l.forEach((x) => teams.add(x.team)));
  matches.forEach((m) => { if (!isPlaceholder(m.home)) teams.add(m.home); if (!isPlaceholder(m.away)) teams.add(m.away); });
  return { title, matches, groups, teams: [...teams].sort((a, b) => a.localeCompare(b)) };
}

// "PRIMA GIRONE A", "VINCENTE S1", "PERDENTE T3", "1ª classificata" ...
export const isPlaceholder = (s) => /\b(prima|seconda|terza|quarta|quinta|sesta|vincente|vincitrice|perdente|classificat|migliore|peggiore|\d+\s*[°ªa]\s*(class|gir)|winner|loser)\b/i.test(s || "");

// pagina web -> righe
export function htmlToSequence(html) {
  let h = String(html || "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|head)[\s\S]*?<\/\1>/gi, " ");
  const seq = [];
  const titleM = h.match(/class=["']?tit\w*["']?[^>]*>([\s\S]*?)<\//i) || h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (titleM) seq.push({ text: titleM[1], title: true });
  const re = /<tr\b[^>]*>([\s\S]*?)<\/tr>|<(h[1-6]|strong|b|p|caption|div|li|span|font)\b[^>]*>([^<]*(?:<(?!\/?(?:table|div|tr|h[1-6]|p|li)\b)[^<]*)*)<\/\2>/gi;
  let r;
  while ((r = re.exec(h))) {
    if (r[1] != null) {
      const cells = [];
      const head = /<th\b/i.test(r[1]) && !/<td\b/i.test(r[1]);
      const cre = /<t([dh])\b[^>]*?(?:colspan=["']?(\d+)["']?)?[^>]*>([\s\S]*?)(?=<t[dh]\b|$)/gi;
      let c;
      while ((c = cre.exec(r[1]))) cells.push(c[3].replace(/<\/t[dh]>[\s\S]*$/i, ""));
      seq.push({ cells, head });
    } else if (r[3] && clean(r[3])) seq.push({ text: r[3] });
  }
  return seq;
}

// testo semplice (PDF o righe copiate) -> righe: le colonne sono separate da 2+ spazi o tabulazioni
export function linesToSequence(lines) {
  return lines.map((l) => {
    const parts = String(l).split(/\t|\s{2,}|\s\|\s/).map((x) => x.trim()).filter(Boolean);
    if (parts.length <= 1) {
      // "14.30 Girone D SQUADRA A - SQUADRA B"
      const r = String(l).match(/^\s*(\d{1,2}[.:]\d{2})\s+(.*)$/);
      if (r) return { cells: [r[1], r[2]] };
      return { text: l };
    }
    return { cells: parts };
  });
}

export function csvToRows(text) {
  const sep = (text.split("\n")[0].match(/;/g) || []).length >= (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep || ch === "\t") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export const rowsToSequence = (rows) => rows.map((r) => {
  const cells = r.map((c) => (c == null ? "" : String(c)));
  const ne = cells.filter((c) => c.trim());
  return ne.length === 1 && !isTime(ne[0].trim()) ? { text: ne[0] } : { cells };
});
