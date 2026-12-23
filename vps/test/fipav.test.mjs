// Il lettore delle pagine FIPAV, su pagine vere salvate qui (una con nomi inventati).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as F from "../../src/fipav.js";

const page = (n) => readFileSync(new URL(`./fixtures/${n}.html`, import.meta.url), "utf8");
const m = (home, away, result, sets) => ({ home, away, result, sets });

test("girone: gare, risultati e classifica del portale", () => {
  const p = F.parseCampionato(page("fipav-girone"), { id: 93134 });
  assert.equal(p.matches.length, 8); assert.equal(p.matches.filter((x) => x.result).length, 6);
  const { gara, date, time, home, away, result, sets, status } = p.matches[0];
  assert.deepEqual({ gara, date, time, home, away, result, sets, status }, { gara: "986", date: "2026-10-10", time: "15:30", home: "Squadra W", away: "Squadra V", result: "3-0", sets: ["25-11", "25-19", "25-19"], status: "omologata" });
  assert.equal(p.matches.at(-1).result, ""); assert.equal(p.matches.at(-1).status, "da disputare");
  assert.equal(p.standingsSource, "fipav");
  assert.deepEqual([p.standings[0].team, p.standings[0].pt, p.standings[0].qp], ["Squadra M", 29, 1.35]);
});
test("finale: palestra, indirizzo ed elenco dei campionati", () => {
  const h = page("fipav-finale"), p = F.parseCampionato(h, { id: 95029 });
  assert.match(p.name, /^Finale 1° - 2° Posto Trofeo Cavicchi/); assert.equal(p.matches.length, 1);
  assert.equal(p.matches[0].venue, "Pal.Panzacchi"); assert.equal(p.matches[0].address, "Viale 2 Giugno, 49, OZZANO DELL'EMILIA, BO");
  assert.match(p.matches[0].maps, /^https:\/\/www\.google\.com\/maps/); assert.equal(p.standingsSource, "calcolata");
  const list = F.parseCampionatiList(h);
  assert.equal(list.length, 54); assert.deepEqual(list[0], { id: "93380", name: "1^ DIVISIONE FEMMINILE GIRONE A", group: "1^ DIVISIONE FEMMINILE" });
});
test("classifica calcolata: tre punti, tie-break e quozienti", () => {
  const [a, b, c] = F.computeStandings([m("A", "B", "3-2", ["25-20", "20-25", "25-20", "20-25", "15-10"]), m("C", "A", "0-3", ["10-25", "10-25", "10-25"]), m("B", "C", "", [])]);
  assert.deepEqual([a.team, a.pt, a.pv, a.sf, a.ss, a.qs], ["A", 5, 2, 6, 2, 3]);
  assert.deepEqual([b.team, b.pt, b.pp, b.pg], ["B", 1, 1, 1]); assert.deepEqual([c.team, c.pt, c.pos], ["C", 0, 3]);
});
test("link FIPAV incollato e ricostruito", () => {
  const r = F.refFromUrl(" https://bologna.federvolley.it/pagina.aspx?CampionatoID=93134&stagioneid=2450&ComitatoId=70&PId=17192 ");
  assert.deepEqual(r, { base: "https://bologna.federvolley.it", id: "93134", s: "2450", c: "70", p: "17192" });
  assert.equal(F.refFromUrl(F.pageUrl(r)).id, "93134");
});
test("pagina vuota o rotta: nessuna gara, nessun errore", () => {
  for (const h of ["", "<html><body>Servizio non disponibile</body></html>", "<table><tr><td>x"]) { const p = F.parseCampionato(h, { id: 1 }); assert.deepEqual([p.matches, p.standings], [[], []]); }
  assert.equal(F.decode("Citt&agrave; &#39;x&#x27; &boh;"), "Città 'x' &boh;");
});
