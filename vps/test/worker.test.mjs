// Il codice dell'autore visto da fuori: promemoria, partite spostate, calendario, locali e archivio.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIcs } from "../../src/ics.js";
import { start } from "./helpers.mjs";

const PAGE = readFileSync(new URL("./fixtures/fipav-finale.html", import.meta.url), "utf8");
const network = (t, fn) => { const old = globalThis.fetch; globalThis.fetch = fn; t.after(() => { globalThis.fetch = old; }); };
const clock = (t, iso) => { mock.timers.enable({ apis: ["Date"], now: new Date(iso) }); t.after(() => mock.timers.reset()); };
const KEYS = { p256dh: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: KEYS };
const REF = { id: "95029", s: "2450", c: "70", p: "17192", t: "Ozzano", sh: "Finale" };
const Q = "/api/campionato?id=95029&s=2450&c=70&p=17192";
const push = async (t) => { const sent = []; const site = { page: PAGE }; network(t, async (u) => { if (String(u).includes("federvolley")) { if (!site.page) throw new Error("giù"); return new Response(site.page); } sent.push(u); return new Response(null, { status: 201 }); }); return { sent, site }; };

test("campionato: cache di un'ora, e ultimi dati buoni se la FIPAV non risponde", async (t) => {
  clock(t, "2026-12-01T10:00:00Z"); const { call } = await start(t); let n = 0, up = true;
  network(t, async () => { n++; return up ? new Response(PAGE) : new Response("", { status: 503 }); });
  assert.equal((await call(Q)).json().matches.length, 1); await call(Q); assert.equal(n, 1);
  mock.timers.tick(61 * 60000); up = false;
  const r = (await call(Q)).json(); assert.equal(n, 2); assert.equal(r.matches.length, 1); assert.equal(r.stale, true);
  assert.equal((await call(Q.replace("95029", "1"))).status, 500);
  assert.equal((await call("/api/campionato?id=x")).status, 400);
  assert.equal((await call(Q + "&base=https://evil.test")).status, 500);
});
test("promemoria nei giorni e nelle ore scelte, anche a cavallo dell'ora legale", async (t) => {
  // il giorno in Italia, non quello UTC: alle 23:30 UTC del 10 è già l'11
  for (const [now, sent] of [["2026-12-08T23:05:00Z", 0], ["2026-12-09T07:05:00Z", 0], ["2026-12-09T08:05:00Z", 1], ["2026-12-10T10:05:00Z", 0], ["2026-12-11T08:05:00Z", 1], ["2026-12-12T08:05:00Z", 1], ["2026-12-13T08:05:00Z", 0]]) await t.test(now, async (t) => {
    clock(t, now); const { app, call } = await start(t); await push(t);
    await call("/api/subscribe", { method: "POST", body: { sub: SUB, prefs: { refs: [REF], reminders: [3, 1, 0], hour: 9, changes: false } } });
    assert.equal((await app.reminders()).sent, sent);
  });
  await t.test("estate: le 9 italiane sono le 7 UTC", async (t) => {
    clock(t, "2026-07-01T07:05:00Z"); const { app, call } = await start(t); await push(t);
    const x = { n: "Torneo", m: [{ id: "a", date: "2026-07-02", time: "10:00", t: "A – B" }] };
    await call("/api/subscribe", { method: "POST", body: { sub: SUB, prefs: { reminders: [1], hour: 9, extra: [x] } } });
    assert.equal((await app.reminders()).sent, 1); assert.equal((await app.reminders()).sent, 0);
  });
});
test("partita spostata: un avviso solo, e solo a chi lo vuole", async (t) => {
  clock(t, "2026-12-01T10:05:00Z"); const { app, call } = await start(t); const { sent, site } = await push(t);
  const add = (n, changes) => call("/api/subscribe", { method: "POST", body: { sub: { ...SUB, endpoint: SUB.endpoint + n }, prefs: { refs: [REF], reminders: [], changes } } });
  await add("si", true); await add("no", false);
  await app.reminders(); assert.equal(sent.length, 0);
  mock.timers.tick(3 * 3600000); site.page = PAGE.replace("12/12/2026", "13/12/2026"); assert.notEqual(site.page, PAGE);
  await app.reminders(); await app.reminders();
  assert.deepEqual(sent, [SUB.endpoint + "si"]);
});
test("calendario .ics: orari, righe lunghe, caratteri speciali e avvisi", () => {
  const camp = { id: "1", name: "Under 14", short: "U14" };
  const ics = buildIcs([{ camp, m: { gara: "7", giornata: 2, date: "2027-01-10", time: "23:00", home: "Ozzano; A", away: "Idea, B", venue: "Pal. è lunga ".repeat(12), sets: [], result: "" } }, { camp, m: { gara: "8", date: "2027-01-11", home: "A", away: "B", sets: ["25-1"], result: "1-0" } }, { camp, m: { gara: "9" } }], "Prova", [1, 0]);
  assert.match(ics, /DTSTART;TZID=Europe\/Rome:20270110T230000\r\nDTEND;TZID=Europe\/Rome:20270111T003000/); assert.match(ics, /DTSTART;VALUE=DATE:20270111/);
  assert.match(ics, /Ozzano\\; A – Idea\\, B/); assert.match(ics, /TRIGGER:-P1D/); assert.match(ics, /TRIGGER:-PT3H/); assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  for (const l of ics.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, l);
});
test("locali: posizione, ricerca e cache; servizio fermo", async (t) => {
  const { call } = await start(t); let n = 0, up = true;
  network(t, async (u) => { n++; if (!up) return new Response("no", { status: 500 }); return String(u).includes("photon") ? Response.json({ features: [{ geometry: { coordinates: [11, 44] } }] }) : Response.json({ elements: [{ lat: 44.001, lon: 11, tags: { name: "Bar", amenity: "bar" } }] }); });
  const r = await call("/api/poi?q=Ozzano&r=99999"); assert.equal(r.json().items[0].n, "Bar"); assert.equal(r.json().r, 5000);
  await call("/api/poi?q=ozzano&r=5000"); assert.equal(n, 2);
  up = false; assert.equal((await call("/api/poi?q=Altrove")).status, 404);
});
test("archivio scout: si legge col codice, si scrive col PIN", async (t) => {
  const { call } = await start(t), post = (p, body) => call("/api/archive/" + p, { method: "POST", body });
  const a = (await post("create", { name: "<b>Ozzano" })).json(); assert.match(a.pin, /^\d{6}$/); assert.equal(a.name, "bOzzano");
  const scout = { id: "gara-1", level: 1, date: "2026-12-12", usName: "Ozzano", themName: "X", sets: [{ us: 25, them: 20, ev: [] }] }, wrong = a.pin === "000000" ? "111111" : "000000";
  assert.equal((await post("publish", { code: a.code, pin: wrong, scout })).status, 403);
  assert.equal((await post("publish", { code: a.code, pin: a.pin, scout: { level: 9 } })).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await post("publish", { code: a.code, pin: a.pin, scout })).status, 200);
  const list = (await call("/api/archive/" + a.code)).json(); assert.equal(list.items.length, 1); assert.deepEqual(list.items[0].sets, ["25-20"]);
  assert.equal((await call(`/api/archive/${a.code}/gara-1`)).json().usName, "Ozzano");
  assert.equal((await post("check-pin", { code: a.code, pin: a.pin })).status, 200);
  assert.equal((await post("delete", { code: a.code, pin: a.pin, id: "gara-1" })).status, 200);
  assert.equal((await call(`/api/archive/${a.code}/gara-1`)).status, 404); assert.equal((await call("/api/archive/NESSUNO9")).status, 404);
  for (let i = 0; i < 10; i++) await post("check-pin", { code: a.code, pin: wrong });
  assert.equal((await post("check-pin", { code: a.code, pin: a.pin })).status, 429);
});
