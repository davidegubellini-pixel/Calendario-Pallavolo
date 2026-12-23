// Lettore delle pagine calendario del sito FIPAV (portale comitati).
// Lavora sul testo della pagina, non sulle classi CSS, così regge meglio ai ritocchi grafici.

import { phasesFor } from "../public/phase-core.js";

export const DEFAULT_BASE = "https://bologna.federvolley.it";

export function pageUrl(ref) {
  const base = ref.base || DEFAULT_BASE;
  const q = new URLSearchParams({
    stagioneId: String(ref.s || ""),
    dataDa: "",
    statoGara: "",
    campionatoId: String(ref.id || ""),
    societaId: "",
    PId: String(ref.p || ""),
    ComitatoId: String(ref.c || ""),
  });
  return `${base}/pagina-resp.aspx?${q.toString()}`;
}

// Estrae i parametri da un link FIPAV incollato dall'utente.
export function refFromUrl(link) {
  const u = new URL(link.trim());
  const g = (k) => {
    for (const [key, v] of u.searchParams) if (key.toLowerCase() === k.toLowerCase()) return v;
    return "";
  };
  return {
    base: `${u.protocol}//${u.host}`,
    id: g("campionatoId"),
    s: g("stagioneId"),
    c: g("ComitatoId"),
    p: g("PId"),
  };
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", egrave: "è", eacute: "é", agrave: "à", ograve: "ò", ugrave: "ù", igrave: "ì", Egrave: "È" };
export function decode(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n in ENT ? ENT[n] : m));
}

// HTML -> righe di testo. I link a Google Maps diventano righe speciali "@@MAPS@@url@@testo".
export function htmlToLines(html) {
  let h = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<select[\s\S]*?<\/select>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  h = h.replace(/<a\b[^>]*href\s*=\s*["']([^"']*google\.[^"']*\/maps[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, txt) => `\n@@MAPS@@${decode(href)}@@${txt.replace(/<[^>]+>/g, " ")}\n`);
  h = h.replace(/<\s*(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?\s*(div|p|li|ul|ol|tr|td|th|table|tbody|thead|h[1-6]|section|article|header|footer|button|form)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(h)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const HEAD = /^G\.?\s*(\d+)\s*[-–]\s*Gara\s*n\.?\s*(\w+)/i;
const DATE = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:[-,]?\s*(?:ore\s*)?(\d{1,2})[:.](\d{2}))?/i;
const NUM = /^(\d{1,2}|-)$/;
const SET = /^(\d{1,2})\s*-\s*(\d{1,2})$/;

const SMALL = new Set(["di", "da", "de", "del", "la", "le", "il", "in", "e", "a.s.d.", "ssd"]);
function titleCase(s) {
  return s.split(" ").map((w) => {
    if (/^[A-Z]{2,3}$/.test(w) && !SMALL.has(w.toLowerCase())) return w; // sigle: PV, CUS, ASD
    return w.toLowerCase().replace(/(^|[.'(/-])([a-zàèéìòù])/g, (m, a, b) => a + b.toUpperCase());
  }).join(" ");
}

export function parseMatches(lines) {
  lines = lines.reduce((a, l) => { if (a.length && /^G\.?\s*\d+\s*[-–]$/.test(a[a.length - 1]) && /^Gara\s*n/i.test(l)) a[a.length - 1] += " " + l; else a.push(l); return a; }, []);
  const heads = [];
  lines.forEach((l, i) => { if (HEAD.test(l)) heads.push(i); });
  const out = [];
  for (let k = 0; k < heads.length; k++) {
    const blk = lines.slice(heads[k], k + 1 < heads.length ? heads[k + 1] : Math.min(lines.length, heads[k] + 60));
    const [, giornata, gara] = blk[0].match(HEAD);
    const text = blk.slice(0, 4).join(" ");
    const dm = text.match(DATE);
    let date = null, time = null;
    if (dm) {
      date = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
      if (dm[4]) time = `${dm[4].padStart(2, "0")}:${dm[5]}`;
    }
    const vs = blk.findIndex((l) => /^vs\.?$/i.test(l));
    let home = "", away = "", hs = "", as = "";
    if (vs > 0) {
      let i = vs - 1;
      if (NUM.test(blk[i])) { hs = blk[i]; i--; }
      while (i > 0 && (NUM.test(blk[i]) || DATE.test(blk[i]))) i--;
      home = blk[i] || "";
      let j = vs + 1;
      if (NUM.test(blk[j] || "")) { as = blk[j]; j++; }
      while (j < blk.length && NUM.test(blk[j])) j++;
      away = blk[j] || "";
    }
    const setLines = blk.filter((l) => SET.test(l));
    let sets = setLines;
    if (sets.length % 2 === 0 && sets.length > 0) {
      const half = sets.length / 2;
      if (sets.slice(0, half).join() === sets.slice(half).join()) sets = sets.slice(0, half);
    }
    const mi = blk.findIndex((l) => l.startsWith("@@MAPS@@"));
    let venue = "", address = "", maps = "";
    if (mi >= 0) {
      const [, href, txt] = blk[mi].split("@@MAPS@@")[1].match(/^(.*?)@@(.*)$/) || [];
      maps = href || "";
      address = (txt || "").trim();
      for (let b = mi - 1; b > 0; b--) {
        const l = blk[b];
        if (l === "---" || SET.test(l) || NUM.test(l) || /^vs$/i.test(l) || l === away) break;
        venue = l; break;
      }
    }
    const status = /omologat/i.test(blk.join(" ")) ? "omologata"
      : /ufficios/i.test(blk.join(" ")) ? "ufficioso"
      : /rinviat/i.test(blk.join(" ")) ? "rinviata"
      : /da disputare/i.test(blk.join(" ")) ? "da disputare" : "";
    const played = /^\d+$/.test(hs) && /^\d+$/.test(as) && (+hs + +as) > 0;
    out.push({
      gara, giornata: +giornata, date, time,
      home: titleCase(home), away: titleCase(away),
      homeRaw: home, awayRaw: away,
      result: played ? `${hs}-${as}` : "", sets: played ? sets : [],
      venue, address: address.replace(/,\s*Italia$/i, ""), maps, status,
    });
  }
  return out;
}

export function parseCampionatoName(html, id) {
  const re = new RegExp(`<option[^>]*value\\s*=\\s*["']?${id}["']?[^>]*>([\\s\\S]*?)<\\/option>`, "i");
  const m = html.match(re);
  if (m) return decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  const t = html.match(/<title>([\s\S]*?)<\/title>/i);
  return t ? decode(t[1]).trim() : `Campionato ${id}`;
}

export function parseCampionatiList(html) {
  const out = [];
  const seen = new Set();
  const sel = [...html.matchAll(/<select[^>]*>([\s\S]*?)<\/select>/gi)]
    .map((m) => m[0]).find((s) => /campionat/i.test(s)) || html;
  let group = "";
  const re = /<optgroup[^>]*label\s*=\s*["']([^"']*)["'][^>]*>|<option[^>]*value\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/option>/gi;
  for (const m of sel.matchAll(re)) {
    if (m[1] !== undefined) { group = decode(m[1]).trim(); continue; }
    const id = m[2];
    const name = decode(m[3].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!name || seen.has(id) || /^tutt/i.test(name)) continue;
    seen.add(id);
    out.push({ id, name, group });
  }
  return out;
}


// ---------- classifica ----------
const COLS = { "pos": "pos", "pos.": "pos", "squadra": "team", "pt": "pt", "pg": "pg", "pv": "pv", "pp": "pp", "sf": "sf", "ss": "ss", "qs": "qs", "pf": "pf", "ps": "ps", "qp": "qp", "penal": "pen", "penal.": "pen", "pen": "pen" };
const cellText = (c) => decode(c.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const num = (v) => { const n = parseFloat(String(v || "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
export function parseStandings(html) {
  for (const t of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const rows = [...t[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1])));
    const hi = rows.findIndex((r) => r.some((c) => /^squadra$/i.test(c)) && r.some((c) => /^pt$/i.test(c)));
    if (hi < 0) continue;
    const keys = rows[hi].map((h) => COLS[h.toLowerCase()] || null);
    const out = [];
    for (const r of rows.slice(hi + 1)) {
      if (r.length < 4) continue;
      const o = {};
      keys.forEach((k, i) => { if (k) o[k] = r[i]; });
      if (!o.team) continue;
      for (const k of ["pos", "pt", "pg", "pv", "pp", "sf", "ss", "pf", "ps", "pen"]) o[k] = num(o[k]);
      o.qs = num(o.qs); o.qp = num(o.qp);
      o.team = titleCase(o.team);
      out.push(o);
    }
    if (out.length) return out;
  }
  return [];
}
// classifica calcolata dai risultati (se la tabella non c'è)
export function computeStandings(matches) {
  const T = {};
  const get = (n) => (T[n] ||= { team: n, pt: 0, pg: 0, pv: 0, pp: 0, sf: 0, ss: 0, pf: 0, ps: 0, pen: 0 });
  for (const m of matches) {
    if (!m.home || !m.away) continue;
    get(m.home); get(m.away);
    if (!m.result) continue;
    const [a, b] = m.result.split("-").map(Number);
    const H = get(m.home), A = get(m.away);
    H.pg++; A.pg++; H.sf += a; H.ss += b; A.sf += b; A.ss += a;
    for (const s of m.sets) { const [x, y] = s.split("-").map(Number); H.pf += x; H.ps += y; A.pf += y; A.ps += x; }
    const W = a > b ? H : A, L = a > b ? A : H;
    W.pv++; L.pp++;
    if (Math.min(a, b) === 2) { W.pt += 2; L.pt += 1; } else W.pt += 3;
  }
  const out = Object.values(T).map((t) => ({ ...t, qs: t.ss ? t.sf / t.ss : t.sf, qp: t.ps ? t.pf / t.ps : t.pf }));
  out.sort((x, y) => y.pt - x.pt || y.pv - x.pv || y.qs - x.qs || y.qp - x.qp || x.team.localeCompare(y.team));
  out.forEach((t, i) => (t.pos = i + 1));
  return out;
}

export function parseCampionato(html, ref) {
  const lines = htmlToLines(html);
  const matches = parseMatches(lines);
  const teams = [...new Set(matches.flatMap((m) => [m.home, m.away]).filter(Boolean))].sort();
  let standings = parseStandings(html), standingsSource = "fipav";
  if (!standings.length) { standings = computeStandings(matches); standingsSource = "calcolata"; }
  return { id: String(ref.id), name: titleCase(parseCampionatoName(html, ref.id)), matches, teams, standings, standingsSource,
    phaseRefs: phasesFor(ref.id, parseCampionatiList(html)) };
}
