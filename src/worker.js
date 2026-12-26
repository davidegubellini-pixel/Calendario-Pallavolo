import { nextRounds } from "./bracket.js";
import { findPoi } from "./poi.js";
import { importTour } from "./tour.js";
import { pageUrl, refFromUrl, parseCampionato, parseCampionatiList, htmlToLines, DEFAULT_BASE } from "./fipav.js";
import { getVapid, sendPush, b64u, unb64u } from "./push.js";
import { buildIcs } from "./ics.js";
import { phaseInfo, teamKey } from "../public/phase-core.js";
import { EMPTY_CLUB, cleanClub, clubMatches, sameGame } from "../public/club-core.js";

const TZ = "Europe/Rome";
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", ...extra } });

function normRef(q) {
  const get = (k) => (q.get ? q.get(k) : q[k]) || "";
  let ref = { id: get("id"), s: get("s"), c: get("c"), p: get("p"), base: get("base") || DEFAULT_BASE };
  const url = get("url");
  if (url) ref = { ...ref, ...refFromUrl(url) };
  if (!/^https:\/\/[a-z0-9.-]+\.federvolley\.it$/i.test(ref.base)) throw new Error("Sono ammessi solo link del sito federvolley.it");
  return ref;
}
const campKey = (ref) => `camp:${new URL(ref.base).host}:${ref.id}`;

async function fetchHtml(url) {
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; CalendarioPallavolo/1.0)", "accept-language": "it-IT,it" }, cf: { cacheTtl: 300 } });
  if (!r.ok) throw new Error(`Il sito FIPAV ha risposto ${r.status}`);
  return r.text();
}

// Legge (dalla cache o dal sito) un campionato. Ritorna {data, changes}.
async function getCamp(env, ref, maxAgeMin = 60) {
  const key = campKey(ref);
  const old = await env.KV.get(key, "json");
  if (old && Date.now() - old.at < maxAgeMin * 60000) return { data: old.data, changes: [] };
  let data;
  try {
    data = parseCampionato(await fetchHtml(pageUrl(ref)), ref);
  } catch (e) {
    if (old) return { data: old.data, changes: [], stale: true };
    throw e;
  }
  if (!data.matches.length && old) return { data: old.data, changes: [], stale: true };
  data.updated = new Date().toISOString();
  return { data, changes: await saveData(env, key, old, data) };
}

// Salva i dati nuovi e prende nota delle partite spostate, per gli avvisi.
async function saveData(env, key, old, data) {
  const changes = [];
  if (old) {
    const prev = new Map(old.data.matches.map((m) => [m.gara, m]));
    for (const m of data.matches) {
      const p = prev.get(m.gara);
      if (p && p.date && (p.date !== m.date || p.time !== m.time || p.venue !== m.venue)) changes.push({ before: p, after: m });
    }
  }
  await env.KV.put(key, JSON.stringify({ at: Date.now(), data }));
  if (changes.length) {
    const log = ((await env.KV.get(`chg:${key}`, "json")) || []).filter((c) => Date.now() - c.at < 7 * 86400000);
    for (const c of changes) log.push({ at: Date.now(), ...c });
    await env.KV.put(`chg:${key}`, JSON.stringify(log.slice(-60)));
  }
  return changes;
}

// Amichevoli e tornei della società (CLUB_FEED = indirizzo dell'elenco; senza, la funzione resta spenta).
// Se la società non risponde vale l'ultima copia, e si riprova dopo un minuto.
async function getClub(env) {
  if (!env.CLUB_FEED) return EMPTY_CLUB;
  const old = await env.KV.get("club", "json");
  if (old && Date.now() - old.at < 10 * 60000) return old.data;
  try {
    const r = await fetch(env.CLUB_FEED, { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`risposta ${r.status}`);
    const data = cleanClub(await r.json());
    await saveData(env, "club", old, data);
    return data;
  } catch (e) {
    const data = old?.data || EMPTY_CLUB;
    await env.KV.put("club", JSON.stringify({ at: Date.now() - 9 * 60000, data }));
    return data;
  }
}

// Turni successivi dei tornei della società, ancora da decidere: riletti ogni 10 minuti dalla pagina del torneo.
// Se il sito è lento o non risponde non si fa aspettare nessuno: vale l'ultima copia.
async function getNext(env, club) {
  const out = [];
  for (const t of (club.tours || []).slice(0, 5)) {
    const key = `next:${t.team}:${t.url}`.slice(0, 400), old = await env.KV.get(key, "json");
    let rounds = old?.rounds || [];
    if (!old || Date.now() - old.at >= 10 * 60000) {
      const page = await Promise.race([importTour(env, t.url), new Promise((r) => setTimeout(r, 5000))]).catch(() => null);
      if (page?.matches?.length) rounds = nextRounds(page, t.pageTeam);
      await env.KV.put(key, JSON.stringify({ at: Date.now(), rounds }), { expirationTtl: 30 * 86400 });
    }
    const address = new Map(t.gyms.map((g) => [g.name, g.address]));
    if (rounds.length) out.push({ team: t.team, name: t.name, rounds: rounds.map((r) => ({ ...r, games: r.games.map((g) => ({ ...g, address: address.get(g.venue) || "" })) })) });
  }
  return out;
}

// Fasi finali di un girone (campionati a parte sul portale): solo le gare in cui c'è una squadra del girone.
async function getPhases(env, ref, data, maxAgeMin) {
  const teams = new Set(data.teams.map(teamKey));
  const all = await Promise.all((data.phaseRefs || []).slice(0, 8).map(async ({ id, name }) => {
    const pref = { ...ref, id };
    try {
      const got = await getCamp(env, pref, maxAgeMin);
      const matches = got.data.matches.filter((m) => teams.has(teamKey(m.home)) || teams.has(teamKey(m.away)));
      return { id, name: got.data.name, ...phaseInfo(name), matches };
    } catch (e) { return null; } // il girone resta visibile, la fase finale al prossimo giro
  }));
  return all.filter((p) => p && p.matches.length).sort((a, b) => a.order - b.order);
}

function romeNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: +parts.hour % 24 };
}
function addDays(date, n) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const teamMatch = (m, team) => {
  const t = (team || "").toLowerCase().trim();
  return !t || m.home.toLowerCase().includes(t) || m.away.toLowerCase().includes(t);
};
const GG = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const fmtDate = (d) => { const x = new Date(d + "T12:00:00Z"); return `${GG[x.getUTCDay()]} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };

async function subId(endpoint) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function encodeToken(obj) { return b64u(new TextEncoder().encode(JSON.stringify(obj))); }
function decodeToken(t) { return JSON.parse(new TextDecoder().decode(unb64u(t))); }

async function handleIcs(env, token) {
  const cfg = decodeToken(token);
  const items = [], seen = new Set((cfg.r || []).map((r) => String(r.id)));
  for (const r of cfg.r || []) {
    const ref = normRef({ id: r.id, s: r.s, c: r.c, p: r.p, base: r.b || DEFAULT_BASE });
    try {
      const { data } = await getCamp(env, ref, 120);
      const camp = { id: ref.id, name: r.n || data.name, short: r.sh || r.n || data.name };
      for (const m of data.matches) if (teamMatch(m, r.t)) items.push({ m, camp });
      for (const p of await getPhases(env, ref, data, 120)) {
        const mine = seen.has(p.id) ? [] : p.matches.filter((m) => teamMatch(m, r.t));
        if (mine.length) seen.add(p.id);
        for (const m of mine) items.push({ m: { ...m, giornata: 0 }, camp: { id: p.id, name: `${camp.name} · ${p.label}`, short: `${camp.short} · ${p.label}` } });
      }
    } catch (e) { /* salta il campionato non raggiungibile */ }
  }
  const twice = (m) => items.some((i) => i.camp.id !== "bc" && sameGame(m, i.m.date, i.m.time, `${i.m.home} ${i.m.away}`));
  for (const m of clubMatches(await getClub(env), cfg.r || [], cfg.club)) if (!twice(m)) items.push({ m, camp: { id: "bc", name: `${m.team.name} · ${m.kind}`, short: `${m.ref?.sh || m.team.short} · ${m.kind}` } });
  items.sort((a, b) => `${a.m.date}${a.m.time}`.localeCompare(`${b.m.date}${b.m.time}`));
  return new Response(buildIcs(items, cfg.name || "Partite pallavolo", cfg.rem || []), {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "public, max-age=1800" },
  });
}

async function runReminders(env) {
  const origin = (await env.KV.get("origin")) || "";
  const subject = env.VAPID_SUBJECT || (origin ? origin : "mailto:calendario@example.com");
  const now = romeNow();
  const list = await env.KV.list({ prefix: "sub:" });
  const subs = [];
  for (const k of list.keys) {
    const s = await env.KV.get(k.name, "json");
    if (s) subs.push({ key: k.name, ...s });
  }
  if (!subs.length) return { subs: 0, sent: 0 };
  // aggiorna ogni campionato seguito una sola volta
  const camps = new Map();
  for (const s of subs) for (const r of s.prefs.refs || []) {
    const ref = normRef({ id: r.id, s: r.s, c: r.c, p: r.p, base: r.b || DEFAULT_BASE });
    if (!camps.has(campKey(ref))) camps.set(campKey(ref), ref);
  }
  const loaded = new Map();
  const recent = async (k) => ((await env.KV.get(`chg:${k}`, "json")) || []).filter((c) => Date.now() - c.at < 3 * 86400000);
  for (const [k, ref] of camps) {
    try {
      const got = await getCamp(env, ref, 170);
      got.changes = await recent(k);
      got.phases = await getPhases(env, ref, got.data, 170);
      for (const f of got.phases) f.changes = await recent(campKey({ ...ref, id: f.id }));
      loaded.set(k, got);
    } catch (e) { /* riprova al prossimo giro */ }
  }
  const club = await getClub(env), clubChanges = await recent("club");
  let sent = 0;
  for (const s of subs) {
    const p = s.prefs;
    const hour = Number.isFinite(+p.hour) ? +p.hour : 9;
    const rem = p.reminders || [];
    const msgs = [], follow = [], seen = new Set((p.refs || []).map((r) => String(r.id)));
    for (const r of p.refs || []) {
      const ref = normRef({ id: r.id, s: r.s, c: r.c, p: r.p, base: r.b || DEFAULT_BASE });
      const got = loaded.get(campKey(ref));
      if (!got) continue;
      const short = r.sh || r.n || got.data.name;
      follow.push({ r, ref, short, matches: got.data.matches, changes: got.changes });
      // le fasi finali del girone, se non sono già seguite a parte
      for (const f of got.phases) {
        if (seen.has(f.id) || !f.matches.some((m) => teamMatch(m, r.t))) continue;
        seen.add(f.id);
        follow.push({ r, ref: { ...ref, id: f.id }, short: `${short} · ${f.label}`, matches: f.matches, changes: f.changes });
      }
    }
    for (const m of clubMatches(club, p.refs || [], p.club)) {
      if ((p.extra || []).some((x) => (x.m || []).some((e) => sameGame(m, e.date, e.time, e.t)))) continue; // già nel torneo importato a mano
      if (follow.some((f) => f.ref.id !== "bc" && f.matches.some((x) => sameGame(m, x.date, x.time, `${x.home} ${x.away}`)))) continue; // già sul portale FIPAV
      follow.push({ r: {}, ref: { id: "bc" }, short: `${m.ref?.sh || m.team.short} · ${m.kind}`, matches: [m], changes: clubChanges.filter((c) => c.after.gara === m.gara) });
    }
    for (const { r, ref, short, matches, changes } of follow) {
      for (const m of matches) {
        if (!m.date || m.date < now.date || !teamMatch(m, r.t)) continue;
        for (const d of rem) {
          if (addDays(m.date, -d) !== now.date) continue;
          const mh = m.time ? +m.time.slice(0, 2) : 12;
          const when = d === 0 ? Math.min(hour, Math.max(6, mh - 3)) : hour;
          if (now.hour < when) continue;
          const sk = `sent:${s.key.slice(4)}:${ref.id}:${m.gara}:${d}:${m.date}`;
          if (await env.KV.get(sk)) continue;
          const lead = d === 0 ? "Oggi" : d === 1 ? "Domani" : `Tra ${d} giorni`;
          msgs.push({ sk, data: {
            title: `🏐 ${lead}: ${short}`,
            body: `${m.home} – ${m.away}\n${fmtDate(m.date)}${m.time ? " ore " + m.time : ""}${m.venue ? " · " + m.venue : ""}`,
            url: `/?gara=${ref.id}-${m.gara}`, tag: `${ref.id}-${m.gara}-${d}`,
          } });
        }
      }
      if (p.changes !== false) for (const c of changes) {
        const m = c.after;
        if (!teamMatch(m, r.t) || !m.date || m.date < now.date || c.at < (s.at || 0)) continue;
        msgs.push({ sk: `sentchg:${s.key.slice(4)}:${ref.id}:${m.gara}:${m.date}${m.time}:${(m.venue || "").slice(0, 20)}`, data: {
          title: `⚠️ Partita modificata: ${short}`,
          body: `${m.home} – ${m.away}\nOra: ${fmtDate(m.date)}${m.time ? " ore " + m.time : ""}${m.venue ? " · " + m.venue : ""}\n(prima: ${fmtDate(c.before.date)} ${c.before.time || ""})`,
          url: `/?gara=${ref.id}-${m.gara}`, tag: `chg-${ref.id}-${m.gara}`,
        } });
      }
    }
    for (const x of p.extra || []) {
      for (const m of x.m || []) {
        if (!m.date || m.date < now.date) continue;
        for (const d of rem) {
          if (addDays(m.date, -d) !== now.date) continue;
          const mh = m.time ? +m.time.slice(0, 2) : 12;
          const when = d === 0 ? Math.min(hour, Math.max(6, mh - 3)) : hour;
          if (now.hour < when) continue;
          const sk = `sent:${s.key.slice(4)}:x:${String(m.id).slice(0, 60)}:${d}:${m.date}${m.time || ""}`;
          if (await env.KV.get(sk)) continue;
          const lead = d === 0 ? "Oggi" : d === 1 ? "Domani" : `Tra ${d} giorni`;
          msgs.push({ sk, data: {
            title: `🏆 ${lead}: ${String(x.n || "Torneo").slice(0, 40)}`,
            body: `${m.t}\n${fmtDate(m.date)}${m.time ? " ore " + m.time : ""}${m.venue ? " · " + m.venue : ""}`,
            url: "/", tag: `x-${String(m.id).slice(0, 40)}-${d}`,
          } });
        }
      }
    }
    for (const msg of msgs) {
      if (msg.sk && msg.sk.startsWith("sentchg:") && (await env.KV.get(msg.sk))) continue;
      const status = await sendPush({ ...env, VAPID_SUBJECT: subject }, s.sub, msg.data).catch(() => 0);
      if (status === 404 || status === 410) { await env.KV.delete(s.key); break; }
      if (status >= 200 && status < 300) {
        sent++;
        if (msg.sk) await env.KV.put(msg.sk, "1", { expirationTtl: 8 * 86400 });
      }
    }
  }
  return { subs: subs.length, sent };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path.startsWith("/api/") || path.startsWith("/cal/")) {
        ctx.waitUntil(env.KV.get("origin").then((o) => (o !== url.origin ? env.KV.put("origin", url.origin) : null)));
      }
      if (path === "/api/campionato") {
        const ref = normRef(url.searchParams);
        if (!/^\d+$/.test(ref.id)) return json({ error: "Manca l'id del campionato" }, 400);
        const { data, stale } = await getCamp(env, ref, url.searchParams.get("fresh") ? 0 : 60);
        const phases = await getPhases(env, ref, data, url.searchParams.get("fresh") ? 0 : 60);
        return json({ ...data, phases, ref, stale: !!stale });
      }
      if (path === "/api/campionati") {
        const ref = normRef(url.searchParams);
        const html = await fetchHtml(pageUrl({ ...ref, id: ref.id || "" }));
        return json({ ref, campionati: parseCampionatiList(html) }, 200, { "cache-control": "public, max-age=3600" });
      }
      if (path === "/api/debug") {
        const ref = normRef(url.searchParams);
        const html = await fetchHtml(pageUrl(ref));
        const lines = htmlToLines(html);
        const i = lines.findIndex((l) => /Gara\s*n/i.test(l));
        return json({ url: pageUrl(ref), htmlLength: html.length, firstMatchAt: i, sample: lines.slice(Math.max(0, i - 5), i + 80) });
      }
      if (path === "/api/import") {
        const out = await importTour(env, url.searchParams.get("url"));
        return json(out, out.error && !out.matches?.length ? 422 : 200);
      }
      if (path === "/api/poi") {
        const out = await findPoi(env, url.searchParams);
        return json(out, out.error ? 404 : 200, out.error ? {} : { "cache-control": "public, max-age=3600" });
      }
      if (path === "/api/club") { const { tours, ...club } = await getClub(env); return json({ ...club, next: await getNext(env, { tours }) }); }
      if (path === "/api/vapid") return json({ key: (await getVapid(env)).pub });
      if (path === "/api/subscribe" && request.method === "POST") {
        const { sub, prefs } = await request.json();
        if (!sub || !sub.endpoint || !sub.keys) return json({ error: "Iscrizione non valida" }, 400);
        await env.KV.put(`sub:${await subId(sub.endpoint)}`, JSON.stringify({ sub, prefs, at: Date.now() }));
        return json({ ok: true });
      }
      if (path === "/api/unsubscribe" && request.method === "POST") {
        const { endpoint } = await request.json();
        await env.KV.delete(`sub:${await subId(endpoint)}`);
        return json({ ok: true });
      }
      if (path === "/api/test" && request.method === "POST") {
        const { endpoint } = await request.json();
        const s = await env.KV.get(`sub:${await subId(endpoint)}`, "json");
        if (!s) return json({ error: "Notifiche non attive su questo telefono" }, 404);
        const status = await sendPush({ ...env, VAPID_SUBJECT: env.VAPID_SUBJECT || url.origin }, s.sub, {
          title: "🏐 Notifiche attive!", body: "Riceverai qui i promemoria delle partite.", url: "/", tag: "test",
        });
        return json({ ok: status >= 200 && status < 300, status });
      }
      if (path === "/api/run" && url.searchParams.get("key") && url.searchParams.get("key") === env.ADMIN_KEY) {
        return json(await runReminders(env));
      }
      const cal = path.match(/^\/cal\/([A-Za-z0-9_-]+)\.ics$/);
      if (cal) return await handleIcs(env, cal[1]);
      if (path === "/api/ics-token" && request.method === "POST") {
        return json({ token: encodeToken(await request.json()) });
      }
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runReminders(env));
  },
};
