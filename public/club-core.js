// Amichevoli e tornei inseriti dalla società in Bordocampo: parte comune a telefono e server.
// Si agganciano da soli ai campionati seguiti, perché Bordocampo sa in quale girone gioca ogni squadra.
const has = (name, t) => !t || String(name).toLowerCase().includes(String(t).toLowerCase().trim());
const host = (u) => { try { return new URL(u).host; } catch (e) { return ""; } };
const BASE = "https://bologna.federvolley.it";

export const EMPTY_CLUB = { base: BASE, teams: [], matches: [], tours: [] };
export const kindOf = (m) => m.competition || "Amichevole";

// Quello che arriva da fuori si ricopia campo per campo: il resto si scarta.
export function cleanClub(j) {
  const txt = (v, n) => String(v ?? "").slice(0, n), list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []).filter((x) => x && typeof x === "object");
  const id = (v) => /^[\w-]{1,60}$/.test(String(v ?? ""));
  if (!Array.isArray(j?.teams) || !Array.isArray(j?.matches)) throw new Error("Elenco della società non valido");
  return {
    base: host(j.base) ? txt(j.base, 100) : BASE,
    teams: list(j.teams, 60).filter((t) => id(t.id)).map((t) => ({ id: String(t.id), name: txt(t.name, 80), short: txt(t.short || t.name, 60), championships: list(t.championships, 20).map((c) => ({ id: txt(c.id, 12), team: txt(c.team, 80) })) })),
    matches: list(j.matches, 500).filter((m) => id(m.id) && id(m.team) && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && !Number.isNaN(Date.parse(m.date))).map((m) => ({
      gara: String(m.id), team: String(m.team), date: m.date, time: /^\d{2}:\d{2}$/.test(m.time) ? m.time : "",
      home: txt(m.home, 80), away: txt(m.away, 80), venue: txt(m.venue, 120), address: txt(m.address, 160), competition: txt(m.competition, 80),
    })),
    // pagine web dei tornei, da cui il server legge i turni non ancora decisi
    tours: list(j.tournaments, 10).filter((t) => id(t.team) && /^https?:$/.test(t.url && URL.canParse(t.url) ? new URL(t.url).protocol : "")).map((t) => ({
      team: String(t.team), name: txt(t.name, 80), url: txt(t.url, 500), pageTeam: txt(t.pageTeam, 80), gyms: list(t.gyms, 60).map((g) => ({ name: txt(g.name, 120), address: txt(g.address, 160) })),
    })),
  };
}

// Squadre della società con il campionato seguito a cui si agganciano (ref) e se si vedono (on).
// choice = scelte fatte a mano nelle Impostazioni. Una squadra senza campionato si vede se si segue già la società.
export function clubTeams(club, refs, choice = {}) {
  const out = (club?.teams || []).map((team) => ({ team, ref: refs.find((r) => host(r.b || BASE) === host(club.base) && team.championships.some((c) => c.id === String(r.id) && has(c.team, r.t))) }));
  const follows = out.some((x) => x.ref);
  return out.map((x) => ({ ...x, on: choice?.[x.team.id] ?? (!!x.ref || (follows && !x.team.championships.length)) }));
}

// Le partite da mostrare, nello stesso formato di quelle FIPAV.
export function clubMatches(club, refs, choice) {
  const on = new Map(clubTeams(club, refs, choice).filter((x) => x.on).map((x) => [x.team.id, x]));
  return (club?.matches || []).filter((m) => on.has(m.team)).map((m) => ({ ...m, ...on.get(m.team), kind: kindOf(m), result: "", sets: [], maps: "", giornata: 0 }));
}

// La stessa partita può arrivare anche dalla FIPAV o da un torneo importato a mano: stesso giorno e ora, stessa squadra
// e stesso avversario (due nostre squadre possono giocare alla stessa ora).
const words = (t) => String(t ?? "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter((w) => !/^(volley|pallavolo|asd|ssd|pol|polisportiva)$/.test(w)) || [];
export function sameGame(m, date, time, text) {
  if (m.date !== date || m.time !== (time || "")) return false;
  const ours = words(`${m.ref?.t || ""} ${m.team.name} ${m.team.championships.map((c) => c.team).join(" ")}`), them = words(`${m.home} ${m.away}`).filter((w) => !ours.includes(w)), other = words(text);
  // una squadra senza campionato («Ozzano U14 - Torneo Torri») si riconosce da una parola del suo nome
  if (m.ref?.t ? !has(text, m.ref.t) : !other.some((w) => ours.includes(w))) return false;
  return !them.length || them.some((w) => other.includes(w));
}
