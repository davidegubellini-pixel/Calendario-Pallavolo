// Turni successivi di un torneo: dalle gare ancora senza nomi («PRIMA GIRONE B», «VINCENTE S6») a quelle che la nostra
// squadra potrebbe giocare. Quando il sito scrive i nomi o i risultati, le strade non più possibili spariscono da sole.
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ORD = ["prima", "seconda", "terza", "quarta", "quinta", "sesta"];

function slot(name) {
  const s = norm(name);
  let r = s.match(/^(prima|seconda|terza|quarta|quinta|sesta|[1-6])[a-z]*( classificata)?( del)? (girone|gruppo|pool) (\w{1,3})$/);
  if (r) return { pos: ORD.indexOf(r[1]) + 1 || +r[1], group: r[5] };
  r = s.match(/^(vincente|vincitrice|perdente)( gara)? (\w{1,5})$/);
  return r ? { won: r[1] !== "perdente", no: r[3] } : null;
}
const short = (name) => { const s = slot(name); return s?.pos ? `${s.pos}ª girone ${s.group.toUpperCase()}` : String(name); };

export function nextRounds(page, team) {
  const known = new Set(Object.values(page.groups || {}).flat().map((x) => norm(x.team))), us = norm(team);
  const ours = (n) => { const a = norm(n); return a === us || (!known.has(a) && !slot(n) && a.length > 4 && ` ${us} `.includes(` ${a} `)); };
  const games = page.matches.filter((m) => m.no && m.date), byNo = new Map(games.map((m) => [norm(m.no), m]));
  const rival = (m, s) => {
    const other = slot(m.home) === s || norm(m.home) === norm(s) ? m.away : m.home, k = slot(other);
    if (!k?.no) return short(other);
    const g = byNo.get(k.no); // «VINCENTE S5»: si dice chi la gioca, se si sa almeno la posizione
    return !g || slot(g.home)?.no || slot(g.away)?.no ? "" : `${k.won ? "vincente" : "perdente"} di ${short(g.home)} – ${short(g.away)}`;
  };
  // da una gara in poi: path = come sono finite le precedenti (true = vinta)
  const from = (m, path, out) => {
    for (const won of [true, false]) {
      if (path.length > 4) return out;
      const hit = games.flatMap((g) => [g.home, g.away].filter((n) => { const s = slot(n); return s?.no === norm(m.no) && s.won === won; }).map((n) => [g, n]))[0];
      if (!hit) continue;
      out.push(entry(hit[0], hit[1], [...path, won])); from(hit[0], [...path, won], out);
    }
    return out;
  };
  const entry = (g, name, path) => ({ no: g.no, date: g.date, time: g.time, venue: g.venue, phase: g.phase, vs: rival(g, name), path });

  // già negli scontri diretti: si parte dall'ultima gara con il nostro nome
  const last = games.filter((m) => ours(m.home) || ours(m.away)).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).at(-1);
  if (last) {
    let list = from(last, [], []);
    const r = last.result?.match(/^(\d)-(\d)$/);
    if (r && r[1] !== r[2]) { const won = (+r[1] > +r[2]) === ours(last.home); list = list.filter((g) => g.path[0] === won).map((g) => ({ ...g, path: g.path.slice(1) })); }
    return list.length ? [{ label: `Dopo ${last.phase || `la gara ${last.no}`}`, games: list }] : [];
  }
  const group = Object.entries(page.groups || {}).find(([, l]) => l.some((x) => ours(x.team)))?.[0].match(/\S+$/)?.[0];
  if (!group) return [];
  return games.flatMap((g) => [g.home, g.away].map((n) => [g, n, slot(n)])).filter(([, , s]) => s?.group === norm(group)).sort((a, b) => a[2].pos - b[2].pos)
    .map(([g, n, s]) => ({ label: `Se arriva ${s.pos}ª nel girone ${group}`, games: [entry(g, n, []), ...from(g, [], [])] }));
}
