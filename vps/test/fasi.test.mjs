// Fasi finali: riconoscerle, collegarle al girone giusto, farle arrivare ad app, calendario e promemoria.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isConcluded, phaseInfo, phasesFor, placement } from "../../public/phase-core.js";
import { parseCampionatiList } from "../../src/fipav.js";
import { start } from "./helpers.mjs";

const PAGE = readFileSync(new URL("./fixtures/fipav-finale.html", import.meta.url), "utf8");
const LIST = parseCampionatiList(PAGE);
const ids = (id, list = LIST) => phasesFor(id, list).map((p) => p.id);
const c = (id, name, group = "") => ({ id, name, group });

test("nomi delle fasi", () => {
  const f = (n) => { const p = phaseInfo(n); return p && [p.label, p.places]; };
  assert.deepEqual(f("FINALE 1° - 2° POSTO TROFEO CAVICCHI"), ["Finale 1°–2° posto", [1, 2]]);
  assert.deepEqual(f("Finale 4°/3° posto"), ["Finale 3°–4° posto", [3, 4]]);
  for (const [n, l] of [["SEMIFINALI TROFEO BENUZZI", "Semifinale"], ["QUARTI DI FINALE U14", "Quarti di finale"], ["BENUZZI FINAL FOUR", "Final four"], ["PLAY OFF 1^ DIVISIONE", "Fase finale"]]) assert.deepEqual(f(n), [l, null]);
  for (const n of ["UNDER 14 FEMMINILE GIRONE A", "", undefined]) assert.equal(phaseInfo(n), null);
});
test("elenco vero del portale: le finali vanno solo ai gironi dello stesso gruppo", () => {
  assert.deepEqual(ids("93903").sort(), ["95028", "95029"]); assert.deepEqual(ids("93902").sort(), ["95028", "95029"]);
  for (const id of LIST.map((x) => x.id).filter((x) => !["93902", "93903"].includes(x))) assert.deepEqual(ids(id), [], id);
  assert.deepEqual(ids("0"), []);
});
test("gruppo senza gironi: decide il nome, senza mescolare le categorie", () => {
  const l = [c("1", "UNDER 13 FEMMINILE GIRONE A", "U13"), c("2", "UNDER 14 FEMMINILE GIRONE B", "U14"), c("3", "UNDER 14 FEMMINILE ECCELLENZA GIRONE A", "U14E"), c("4", "UNDER 14 MASCHILE", "U14M"),
    c("8", "FINALE 1° - 2° POSTO UNDER 14 FEMMINILE", "FINALI"), c("9", "SEMIFINALI UNDER 14 FEMMINILE ECCELLENZA", "FINALI")];
  assert.deepEqual(["1", "2", "3", "4"].map((i) => ids(i, l)), [[], ["8"], ["9"], []]);
});
test("piazzamento e girone concluso", () => {
  const p = (name, ...ms) => ({ ...phaseInfo(name), matches: ms.map(([home, away, result, date = "2026-12-01"]) => ({ home, away, result, date })) });
  const semi = p("SEMIFINALI", ["Ozzano", "B", "2-0"]);
  assert.equal(placement([p("FINALE 1° - 2° POSTO", ["B", "OZZANO", "2-0"]), semi], "Ozzano"), 2);
  assert.equal(placement([p("FINALE 3° - 4° POSTO", ["B", "Ozzano", "0-2"])], "Ozzano"), 3);
  assert.equal(placement([semi, p("FINALE 1° - 2° POSTO", ["Ozzano", "B", ""])], "Ozzano"), null);
  assert.equal(placement([p("FINALE 1° - 2° POSTO", ["Ozzano B", "C", "2-0"])], "Ozzano"), null);
  assert.equal(placement([p("FINAL FOUR", ["Ozzano", "C", "0-3", "2026-12-02"], ["B", "Ozzano", "3-0", "2026-12-01"])], "Ozzano"), 4);
  assert.equal(placement([p("FINAL FOUR", ["Ozzano", "C", "3-0"])], "Ozzano"), null);
  assert.equal(isConcluded([{ result: "3-0" }]), true); assert.equal(isConcluded([{ result: "3-0" }, { result: "" }]), false); assert.equal(isConcluded([]), false);
});

// girone 93903 finto (stessa squadra, altra data), finale 95029 vera, finale 95028 fra altre squadre
const REF = { id: "93903", s: "2450", c: "70", p: "17192", t: "Ozzano", sh: "Cavicchi" }, Q = "/api/campionato?id=93903&s=2450&c=70&p=17192";
const GIRONE = PAGE.replaceAll("12/12/2026", "10/10/2026").replaceAll("2708", "1877"), ALTRE = PAGE.replaceAll("PALLAVOLO OZZANO", "SQUADRA X").replaceAll("PALLAVOLO BOLOGNA B", "SQUADRA Y");
function site(t) {
  const old = globalThis.fetch, s = { down: "", sent: 0, page: { 93903: GIRONE, 95029: PAGE, 95028: ALTRE } }; t.after(() => { globalThis.fetch = old; });
  globalThis.fetch = async (u) => { const id = new URL(u).searchParams.get("campionatoId"); if (!id) { s.sent++; return new Response(null, { status: 201 }); } if (s.down === id) throw new Error("giù"); return new Response(s.page[id]); };
  return s;
}
test("il girone porta con sé la finale della sua squadra, e resta visibile se la finale non si legge", async (t) => {
  assert.notEqual(ALTRE, PAGE); assert.notEqual(GIRONE, PAGE); const { call } = await start(t), s = site(t);
  s.down = "95029"; let d = (await call(Q)).json(); assert.equal(d.matches.length, 1); assert.deepEqual(d.phases, []);
  s.down = ""; d = (await call(Q)).json();
  assert.deepEqual(d.phases.map((p) => [p.id, p.label, p.places, p.matches.length]), [["95029", "Finale 1°–2° posto", [1, 2], 1]]);
  assert.deepEqual((await call(Q.replace("93903", "95029"))).json().phases, []);
});
test("calendario da abbonare: finale una volta sola, anche se seguita a parte", async (t) => {
  const { call } = await start(t); site(t);
  const ics = async (r) => (await call(`/cal/${Buffer.from(JSON.stringify({ name: "x", r })).toString("base64url")}.ics`)).text.replaceAll("\r\n ", "");
  const one = await ics([REF]); assert.match(one, /UID:fipav-95029-2708@/); assert.match(one, /Cavicchi · Finale 1°–2° posto · /); assert.equal(one.match(/BEGIN:VEVENT/g).length, 2);
  for (const r of [[REF, { ...REF, id: "95029" }], [REF, { ...REF, id: "93902" }]]) { const x = await ics(r); assert.equal(x.match(/UID:fipav-95029-/g).length, 1); }
});
test("promemoria e spostamento della finale a chi segue solo il girone", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-01T10:05:00Z") }); t.after(() => mock.timers.reset());
  const { app, call } = await start(t), s = site(t);
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", auth: "BTBZMqHH6r4Tts7J_aSIgg" } };
  await call("/api/subscribe", { method: "POST", body: { sub, prefs: { refs: [REF], reminders: [1], hour: 9, changes: true } } });
  await app.reminders(); assert.equal(s.sent, 0);
  mock.timers.tick(3 * 3600000); s.page[95029] = PAGE.replaceAll("12/12/2026", "03/12/2026");
  await app.reminders(); assert.equal(s.sent, 1, "avviso di spostamento");
  mock.timers.setTime(Date.parse("2026-12-02T10:05:00Z")); await app.reminders(); await app.reminders(); assert.equal(s.sent, 2, "promemoria del giorno prima, una volta");
});
