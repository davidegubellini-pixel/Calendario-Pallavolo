// Amichevoli e tornei della società: abbinarli a chi segue i campionati, farli arrivare ad app, calendario e promemoria.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { cleanClub, clubMatches, clubTeams, sameGame } from "../../public/club-core.js";
import { cleanIcsToken, cleanSubscription } from "../guard.mjs";
import { start } from "./helpers.mjs";

const FEED = "https://societa.test/api/partite-pubbliche";
const RAW = {
  base: "https://bologna.federvolley.it",
  teams: [{ id: "t14", name: "Under 14", championships: [{ id: "93134", team: "PALLAVOLO OZZANO" }] }, { id: "t16", name: "Under 16", championships: [{ id: "94000", team: "PALLAVOLO OZZANO" }] }, { id: "mini", name: "Minivolley", championships: [] }],
  matches: [
    { id: "m1", team: "t14", date: "2026-12-27", time: "09:00", home: "PALLAVOLO OZZANO", away: "Jesolo", venue: "PalaAltair", address: "Via Roma 1", competition: "Torneo Torri", segreto: "x" },
    { id: "m2", team: "t16", date: "2026-12-28", time: "10:00", home: "PALLAVOLO OZZANO", away: "Zola", venue: "", address: "", competition: "" },
    { id: "m3", team: "mini", date: "2026-12-29", time: "", home: "Minivolley", away: "Castenaso", venue: "", address: "", competition: "" }],
};
const CLUB = cleanClub(RAW), U14 = { id: "93134", t: "Ozzano", sh: "U14" }, ids = (refs, choice) => clubMatches(CLUB, refs, choice).map((m) => m.gara);

test("ognuno vede le partite delle squadre che segue, più quelle senza campionato", () => {
  assert.deepEqual(ids([U14]), ["m1", "m3"]);
  assert.deepEqual(ids([{ ...U14, t: "" }]), ["m1", "m3"]); // segue tutto il girone
  assert.deepEqual(ids([{ ...U14, t: "Masi" }]), []); // stesso girone, altra società
  assert.deepEqual(ids([{ ...U14, b: "https://modena.federvolley.it" }]), []); // stesso numero, altro comitato
  assert.deepEqual(ids([]), []); assert.deepEqual(clubMatches(null, [U14]), []);
  assert.deepEqual(ids([U14], { t14: false, t16: true, mini: false }), ["m2"]); // scelte a mano
  assert.deepEqual(clubTeams(CLUB, [U14]).map((x) => [x.team.id, x.on, x.ref?.sh]), [["t14", true, "U14"], ["t16", false, undefined], ["mini", true, undefined]]);
  assert.deepEqual(clubMatches(CLUB, [U14]).map((m) => m.kind), ["Torneo Torri", "Amichevole"]);
});
test("elenco ricevuto: solo i campi previsti, righe rotte scartate, forma sbagliata rifiutata", () => {
  assert.equal(JSON.stringify(CLUB).includes("segreto"), false);
  const c = cleanClub({ base: "boh", teams: [null, { id: "<b>" }, { id: "a", name: 5 }], matches: [{ ...RAW.matches[0], date: "2026-13-45" }, { ...RAW.matches[0], id: "../x" }, { ...RAW.matches[0], time: "alle 9" }] });
  assert.deepEqual([c.base, c.teams, c.matches.length, c.matches[0].time], ["https://bologna.federvolley.it", [{ id: "a", name: "5", short: "5", championships: [] }], 1, ""]);
  for (const x of [null, {}, { teams: [] }, "x"]) assert.throws(() => cleanClub(x));
});
test("già importata a mano: è la stessa partita solo con stesso giorno, ora e squadra", () => {
  const [m] = clubMatches(CLUB, [U14]);
  assert.equal(sameGame(m, "2026-12-27", "09:00", "Pallavolo Ozzano – Jesolo"), true);
  assert.equal(sameGame(m, "2026-12-27", "10:00", "Pallavolo Ozzano – Jesolo"), false); assert.equal(sameGame(m, "2026-12-27", "09:00", "Masi – Jesolo"), false);
  assert.equal(sameGame(m, "2026-12-27", "09:00", "Pallavolo Ozzano – Volley Montichiari"), false, "altra nostra squadra alla stessa ora"); assert.equal(sameGame(m, "2026-12-27", "09:00", "JESOLO VOLLEY – OZZANO"), true);
});
test("Torneo Torri come è inserito davvero: squadra a parte senza girone, già importato dal link", () => {
  const club = cleanClub({ base: RAW.base, teams: [RAW.teams[0], { id: "torri", name: "Pallavolo Ozzano U14 - Torneo Torri", short: "U14 - Torneo Torri", championships: [] }], matches: [{ id: "x", team: "torri", date: "2026-12-27", time: "15:45", home: "Pallavolo Ozzano U14 - Torneo Torri", away: "SSV BOZEN", competition: "Volley Christmas Cup" }] });
  const [m] = clubMatches(club, [U14]); assert.equal(m.team.short, "U14 - Torneo Torri");
  assert.equal(sameGame(m, "2026-12-27", "15:45", "PALLAVOLO OZZANO SSV BOZEN"), true); assert.equal(sameGame(m, "2026-12-27", "15:45", "PALLAVOLO OZZANO UNION VOLLEY JESOLO"), false); assert.equal(sameGame(m, "2026-12-27", "15:45", "SSV BOZEN VOLLEY MONTICHIARI"), false);
});
test("scelte salvate: solo sì o no", () => {
  const club = { t14: false, "a b": true, x: "sì" };
  assert.deepEqual(JSON.parse(Buffer.from(cleanIcsToken(Buffer.from(JSON.stringify({ r: [], club })).toString("base64url")), "base64url")).club, { t14: false });
  assert.deepEqual(cleanSubscription({ sub: SUB, prefs: { club } }).prefs.club, { t14: false }); assert.deepEqual(cleanSubscription({ sub: SUB, prefs: { club: "x" } }).prefs.club, {});
});

const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", auth: "BTBZMqHH6r4Tts7J_aSIgg" } };
function site(t, at) {
  const old = globalThis.fetch, s = { feed: structuredClone(RAW), down: false, asked: 0, sent: 0 };
  mock.timers.enable({ apis: ["Date"], now: new Date(at) }); t.after(() => { globalThis.fetch = old; mock.timers.reset(); });
  globalThis.fetch = async (u) => {
    if (u === FEED) { s.asked++; if (s.down) return new Response("giù", { status: 502 }); return Response.json(s.feed); }
    if (String(u).startsWith("https://fcm.")) { s.sent++; return new Response(null, { status: 201 }); }
    throw new Error("FIPAV giù"); // le partite della società arrivano anche se il portale non risponde
  };
  return s;
}
const MIN = 60000;
test("lettura: copia di 10 minuti, ultima copia se la società non risponde, spenta senza indirizzo", async (t) => {
  const s = site(t, "2026-12-20T10:00:00Z"), { call } = await start(t, { clubFeed: FEED }), n = async () => (await call("/api/club")).json().matches.length;
  assert.equal(await n(), 3); await n(); assert.equal(s.asked, 1);
  s.down = true; mock.timers.tick(11 * MIN); assert.equal(await n(), 3); await n(); assert.equal(s.asked, 2, "non insiste a ogni apertura");
  s.down = false; s.feed.matches.pop(); mock.timers.tick(2 * MIN); assert.equal(await n(), 2);
  const off = await start(t); assert.deepEqual((await off.call("/api/club")).json().teams, []); assert.equal(s.asked, 3);
  s.down = true; const first = await start(t, { clubFeed: FEED }); assert.deepEqual((await first.call("/api/club")).json().matches, []);
});
test("calendario da abbonare: anche nei link già in uso", async (t) => {
  site(t, "2026-12-20T10:00:00Z"); const { call } = await start(t, { clubFeed: FEED });
  const ics = async (cfg) => (await call(`/cal/${Buffer.from(JSON.stringify(cfg)).toString("base64url")}.ics`)).text.replaceAll("\r\n ", "");
  const x = await ics({ name: "x", r: [U14] });
  assert.match(x, /UID:fipav-bc-m1@/); assert.match(x, /DTSTART;TZID=Europe\/Rome:20261227T090000/); assert.match(x, /SUMMARY:🏐 U14 · Torneo Torri · PALLAVOLO OZZANO – Jesolo/); assert.match(x, /LOCATION:PalaAltair\\, Via Roma 1/);
  assert.equal(x.match(/BEGIN:VEVENT/g).length, 2); assert.doesNotMatch(await ics({ name: "x", r: [U14], club: { t14: false } }), /bc-m1/);
});
test("gara FIPAV inserita anche a mano in Bordocampo: una volta sola in calendario e promemoria", async (t) => {
  const s = site(t, "2026-12-26T10:05:00Z"), { app, call, kv } = await start(t, { clubFeed: FEED });
  const g = { gara: "5", giornata: 1, date: "2026-12-27", time: "09:00", home: "Jesolo Volley", away: "Pallavolo Ozzano", result: "", sets: [], venue: "", address: "", maps: "" };
  await kv.put("camp:bologna.federvolley.it:93134", JSON.stringify({ at: Date.now() + 9e6, data: { name: "U14", teams: [], matches: [g] } }));
  const x = (await call(`/cal/${Buffer.from(JSON.stringify({ name: "x", r: [U14] })).toString("base64url")}.ics`)).text; assert.match(x, /fipav-93134-5@/); assert.doesNotMatch(x, /bc-m1/); assert.match(x, /bc-m3/);
  await call("/api/subscribe", { method: "POST", body: { sub: SUB, prefs: { refs: [U14], reminders: [1], hour: 9 } } }); await app.reminders(); assert.equal(s.sent, 1);
});
test("promemoria e spostamento, una volta sola e non per chi ha già il torneo importato", async (t) => {
  const s = site(t, "2026-12-26T07:05:00Z"), { app, call } = await start(t, { clubFeed: FEED });
  const save = (prefs) => call("/api/subscribe", { method: "POST", body: { sub: SUB, prefs: { refs: [U14], reminders: [1], hour: 9, changes: true, ...prefs } } });
  await save({ extra: [{ n: "Torri", m: [{ id: "a", date: "2026-12-27", time: "09:00", t: "Pallavolo Ozzano – Jesolo" }] }] });
  await app.reminders(); assert.equal(s.sent, 0, "prima delle 9");
  mock.timers.tick(60 * MIN); await app.reminders(); assert.equal(s.sent, 1, "solo quello del torneo importato");
  await save({}); await app.reminders(); await app.reminders(); assert.equal(s.sent, 2, "senza torneo importato arriva quello della società");
  s.feed.matches[0].time = "11:00"; mock.timers.tick(60 * MIN); await app.reminders(); await app.reminders(); assert.equal(s.sent, 3, "avviso di spostamento");
  await save({ club: { t14: false, mini: false } }); s.feed.matches[0].time = "12:00"; mock.timers.tick(60 * MIN); await app.reminders(); assert.equal(s.sent, 3, "squadra tolta: niente avvisi");
});
