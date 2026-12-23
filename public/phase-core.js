// Fasi finali FIPAV: il portale le pubblica come campionati a parte, con il piazzamento nel nome
// («FINALE 1° - 2° POSTO TROFEO … »), nello stesso gruppo dei gironi. Usato sia dall'app sia dal server.

const words = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
export const teamKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Dal nome: etichetta, posti in palio e ordine (quarti < semifinali < finali). null = girone normale.
export function phaseInfo(name) {
  const n = words(name);
  const p = n.match(/\bFINALE (\d{1,2}) (\d{1,2}) POSTO\b/);
  if (p) {
    const a = Math.min(+p[1], +p[2]), b = Math.max(+p[1], +p[2]);
    return { label: `Finale ${a}°–${b}° posto`, places: [a, b], order: 30 + a };
  }
  if (/\bQUART[IO]\b/.test(n)) return { label: "Quarti di finale", places: null, order: 10 };
  if (/\bSEMIFINAL[EI]\b/.test(n)) return { label: "Semifinale", places: null, order: 20 };
  if (/\bFINAL (FOUR|4|SIX|6|EIGHT|8)\b/.test(n)) return { label: "Final four", places: null, order: 25 };
  if (/\bFINAL[EI]\b|\bPLAY ?OFF\b/.test(n)) return { label: "Fase finale", places: null, order: 28 };
  return null;
}

const NOISE = new Set("FINALE FINALI SEMIFINALE SEMIFINALI QUARTI DI DEL DELLA POSTO FASE FINAL FOUR SIX EIGHT PLAY OFF PLAYOFF GIRONE VS 6VS6 4VS4 3VS3 IL LA".split(" "));
const compWords = (name) => words(name).replace(/\bFINALE \d+ \d+ POSTO\b/, " ").split(" ").filter((w) => w.length > 1 && !NOISE.has(w));

// Fasi finali di un girone, dall'elenco dei campionati del portale: quelle nello stesso gruppo; se il gruppo
// della fase non ha gironi, quelle con il nome più simile (almeno due parole in comune, al massimo una in meno).
export function phasesFor(id, list) {
  const me = list.find((c) => c.id === String(id));
  if (!me || phaseInfo(me.name)) return [];
  const groups = list.filter((c) => !phaseInfo(c.name));
  const score = (g, w) => { const gw = compWords(g.name), hit = gw.filter((x) => w.has(x)).length; return hit < 2 || gw.length - hit > 1 ? 0 : hit * 10 - (gw.length - hit); };
  return list.filter((c) => {
    if (!phaseInfo(c.name)) return false;
    if (c.group && groups.some((g) => g.group === c.group)) return c.group === me.group;
    const w = new Set(compWords(c.name)), mine = score(me, w);
    return mine > 0 && mine === Math.max(...groups.map((g) => score(g, w)));
  }).map(({ id, name }) => ({ id, name }));
}

// Girone concluso: ogni gara ha il risultato.
export const isConcluded = (matches) => matches.length > 0 && matches.every((m) => m.result);

// Piazzamento finale di una squadra, dalla fase decisiva giocata. In una final four la seconda gara è la finale.
export function placement(phases, team) {
  const k = teamKey(team);
  for (const p of [...phases].sort((a, b) => b.order - a.order)) {
    const won = p.matches.filter((m) => m.result && [m.home, m.away].some((t) => teamKey(t) === k))
      .sort((a, b) => `${a.date}${a.time || ""}`.localeCompare(`${b.date}${b.time || ""}`))
      .map((m) => { const [h, a] = m.result.split("-").map(Number); return teamKey(m.home) === k ? h > a : a > h; });
    if (!won.length) continue;
    const last = won[won.length - 1];
    if (p.places) return p.places[last ? 0 : 1];
    if (p.label === "Final four" && won.length === 2) return (won[0] ? 1 : 3) + (last ? 0 : 1);
  }
  return null;
}
