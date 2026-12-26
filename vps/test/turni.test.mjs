// Turni successivi di un torneo: quali gare la squadra può ancora giocare, e come arrivano all'app.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { nextRounds } from "../../src/bracket.js";
import { cleanClub } from "../../public/club-core.js";
import { htmlToSequence, parseSequence } from "../../public/tour-core.js";
import { conRisultato, torneo } from "./fixtures/torneo.mjs";
import { start } from "./helpers.mjs";

const DAYS = ["27/12/2026", "28/12/2026", "29/12/2026"], US = "PALLAVOLO OZZANO";
const page = (html) => parseSequence(htmlToSequence(html), new Date("2026-12-20T10:00:00Z"));
const see = (html, team = US) => nextRounds(page(html), team).map((r) => [r.label, ...r.games.map((g) => `${g.no}${g.path.map((w) => (w ? "V" : "P")).join("")}`)]);

test("nel girone: una strada per ogni posizione, con avversarie, orari e palestre", () => {
  assert.deepEqual(see(torneo(DAYS)), [["Se arriva 1ª nel girone B", "S2", "F1V", "F2P"], ["Se arriva 2ª nel girone B", "S1", "F1V", "F2P"]]);
  const [first] = nextRounds(page(torneo(DAYS)), US);
  assert.deepEqual(first.games[0], { no: "S2", date: "2026-12-28", time: "16:00", venue: "PALA DUE", phase: "Semifinale", vs: "2ª girone A", path: [] });
  assert.equal(first.games[1].vs, "vincente di 1ª girone A – 2ª girone B");
});
test("finito il girone: restano solo le strade dalla nostra gara, e col risultato una sola", () => {
  const html = torneo(DAYS, { "PRIMA GIRONE B": US, "SECONDA GIRONE B": "BIANCHI", "PRIMA GIRONE A": "ROSSI", "SECONDA GIRONE A": "VERDI" });
  assert.deepEqual(see(html), [["Dopo Semifinale", "F1V", "F2P"]]);
  assert.deepEqual(see(conRisultato(html, "S2", "1-2")), [["Dopo Semifinale", "F2"]]);
  assert.deepEqual(see(conRisultato(html, "S2", "2-0")), [["Dopo Semifinale", "F1"]]);
  // il sito ha già scritto la finale: è una partita vera, non più una possibilità
  assert.deepEqual(see(html.replace("<td>VINCENTE S2</td>", `<td>${US}</td>`)), []);
});
test("squadra che non c'è, seconda squadra della società, torneo senza scontri diretti", () => {
  assert.deepEqual(see(torneo(DAYS), "GIALLI"), []);
  // «Ozzano Nord» è un'altra squadra: la sua semifinale non è la nostra
  assert.equal(see(torneo(DAYS, { "PRIMA GIRONE B": "PALLAVOLO OZZANO NORD" })).length, 1);
  assert.deepEqual(nextRounds({ matches: [], groups: {} }, US), []);
});
test("elenco della società: si accettano solo pagine web", () => {
  const club = (url) => cleanClub({ teams: [], matches: [], tournaments: [{ team: "t14", name: "Coppa", url, pageTeam: US, gyms: [{ name: "PALA DUE", address: "Via Due 2" }] }] }).tours;
  assert.equal(club("https://torneo.test/u14").length, 1);
  for (const u of ["javascript:alert(1)", "file:///etc/passwd", "", null]) assert.deepEqual(club(u), []);
  assert.deepEqual(cleanClub({ teams: [], matches: [] }).tours, []);
});
test("all'app: con l'indirizzo della palestra, riletti ogni 10 minuti, ultima copia se il sito non risponde", async (t) => {
  const FEED = "https://societa.test/api", URL_T = "https://torneo.test/u14", old = globalThis.fetch, s = { asked: 0, down: false, html: torneo(DAYS) };
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-26T10:00:00Z") }); t.after(() => { globalThis.fetch = old; mock.timers.reset(); });
  globalThis.fetch = async (u) => {
    if (u === FEED) return Response.json({ base: "https://bologna.federvolley.it", teams: [{ id: "t14", name: "Under 14", championships: [] }], matches: [], tournaments: [{ team: "t14", name: "Coppa", url: URL_T, pageTeam: US, gyms: [{ name: "PALA DUE", address: "Via Due 2" }] }] });
    s.asked++; if (s.down) throw new Error("giù"); return new Response(s.html, { headers: { "content-type": "text/html" } });
  };
  const { call } = await start(t, { clubFeed: FEED }), get = async () => (await call("/api/club")).json();
  const one = await get(); assert.equal(one.next[0].name, "Coppa"); assert.equal(one.next[0].rounds.length, 2); assert.equal(one.next[0].rounds[0].games[0].address, "Via Due 2"); assert.equal(one.tours, undefined);
  await get(); assert.equal(s.asked, 1);
  s.down = true; mock.timers.tick(11 * 60000); assert.equal((await get()).next[0].rounds.length, 2); await get(); assert.equal(s.asked, 2, "non insiste a ogni apertura");
  s.down = false; s.html = torneo(DAYS, { "PRIMA GIRONE B": US }); mock.timers.tick(11 * 60000); assert.equal((await get()).next[0].rounds[0].label, "Dopo Semifinale");
});
