import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { cleanIcsToken, cleanSubscription, createLimiter, pushAllowed } from "../guard.mjs";
import { listen, start, ORIGIN } from "./helpers.mjs";

function phone(n = 1) { // un telefono finto, che sa decifrare le notifiche
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys(); const auth = randomBytes(16);
  const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/telefono-${n}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: auth.toString("base64url") } };
  const open = (buf) => { // RFC 8291
    const salt = buf.subarray(0, 16), len = buf[20], pub = buf.subarray(21, 21 + len), ct = buf.subarray(21 + len);
    const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(pub), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), pub]), 32));
    const k = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16)), iv = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));
    const d = createDecipheriv("aes-128-gcm", k, iv); d.setAuthTag(ct.subarray(-16));
    const plain = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
  };
  return { sub, open };
}
const REF = { id: "93134", s: "2450", c: "70", p: "17192", b: "https://bologna.federvolley.it", t: "Ozzano", n: "Under 14", sh: "U14" };
const MATCH = { gara: "10", date: "2027-01-10", time: "15:30", home: "Pallavolo Ozzano", away: "Idea Volley", venue: "Panzacchi", result: "", sets: [] };
const seed = (kv, matches = [MATCH]) => kv.put("camp:bologna.federvolley.it:93134", JSON.stringify({ at: Date.now(), data: { name: "Under 14", matches, teams: [], standings: [] } }));
const network = (t, fn) => { const old = globalThis.fetch; globalThis.fetch = fn; t.after(() => { globalThis.fetch = old; }); };

test("serve le pagine con intestazioni di sicurezza e senza uscire dalla cartella", async (t) => {
  const { call } = await start(t);
  const home = await call("/");
  assert.equal(home.status, 200); assert.match(home.headers["content-type"], /html/);
  assert.match(home.headers["content-security-policy"], /frame-ancestors 'none'/); assert.match(home.headers["content-security-policy"], /'sha256-/);
  assert.match((await call("/app.js")).headers["content-type"], /javascript/);
  assert.equal((await call("/", { headers: { "if-none-match": home.headers.etag } })).status, 304);
  assert.equal((await call("/", { method: "HEAD" })).text, "");
  for (const p of ["/../src/worker.js", "/%2e%2e/src/worker.js", "/..%2fvps/server.mjs", "/wrangler.jsonc", "//evil.test/x", "/nulla"]) assert.equal((await call(p)).status, 404, p);
  assert.equal((await call("/", { method: "DELETE" })).status, 405);
  assert.equal((await call("/", { method: "POST" })).status, 404);
  assert.deepEqual((await call("/healthz")).json(), { ok: true, version: "" });
  assert.match((await call("/sw.js")).text, /const CACHE = "pv-[0-9a-f]{12}"/);
});
test("gli strumenti di sviluppo sono chiusi", async (t) => {
  const { call } = await start(t);
  for (const p of ["/api/debug?id=1", "/api/run?key=undefined", "/api/run?key=x"]) assert.equal((await call(p)).status, 404);
});
test("si accettano solo i servizi di notifica veri", () => {
  for (const u of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://db5p.notify.windows.com/w/?t=a"]) assert.equal(pushAllowed(u), true, u);
  for (const u of ["http://fcm.googleapis.com/a", "https://db:5432/", "https://127.0.0.1/", "https://fcm.googleapis.com.evil.test/", "https://evil.test/fcm.googleapis.com", "https://fcm.googleapis.com:8443/", "x"]) assert.equal(pushAllowed(u), false, u);
});
test("le preferenze vengono ripulite", () => {
  const { sub } = phone();
  const c = cleanSubscription({ sub, prefs: { refs: [REF, null, { id: "x" }, { ...REF, b: "https://evil.test" }, ...Array(50).fill(REF)], reminders: [1, 99, "3"], hour: "abc", extra: [{ n: "T", m: [{ date: "boh" }, { date: "2026-12-27", time: "15:45", id: 1, t: "A" }] }, null] } });
  assert.equal(c.prefs.refs.length, 17); assert.deepEqual(c.prefs.refs[0], REF);
  assert.deepEqual(c.prefs.reminders, [1]); assert.equal(c.prefs.hour, 9); assert.equal(c.prefs.changes, true);
  assert.equal(c.prefs.extra[0].m.length, 1); assert.deepEqual(c.prefs.extra[1].m, []);
  assert.deepEqual(cleanSubscription({ sub }).prefs.refs, []);
  for (const bad of [null, {}, { sub: { ...sub, endpoint: "https://evil.test/" } }, { sub: { ...sub, keys: { p256dh: "AA", auth: "AA" } } }, { sub: { endpoint: sub.endpoint } }]) assert.equal(cleanSubscription(bad), null);
});
test("limite di richieste: si riapre alla finestra dopo e vale per indirizzo", () => {
  let n = 0; const ok = createLimiter({ now: () => n, maxKeys: 2 });
  assert.deepEqual([ok("a", "1", 2), ok("a", "1", 2), ok("a", "1", 2), ok("a", "2", 2)], [true, true, false, true]);
  n = 60000; assert.equal(ok("a", "1", 2), true); assert.equal(ok("a", "3", 2), true); assert.equal(ok("a", "4", 2), true);
});
test("chi esagera riceve 429, gli altri no", async (t) => {
  const { call } = await start(t);
  const from = (ip) => call("/api/unsubscribe", { method: "POST", body: { endpoint: "x" }, headers: { "x-forwarded-for": `9.9.9.9, ${ip}` } });
  for (let i = 0; i < 60; i++) assert.equal((await from("1.1.1.1")).status, 200);
  assert.equal((await from("1.1.1.1")).status, 429); assert.equal((await from("2.2.2.2")).status, 200);
});
test("richieste troppo grandi e iscrizioni non valide sono respinte", async (t) => {
  const { call, kv } = await start(t);
  assert.equal((await call("/api/subscribe", { method: "POST", body: "x".repeat(200 * 1024) })).status, 413);
  for (const body of ["{", "null", { sub: { endpoint: "http://db:5432/", keys: {} } }]) assert.equal((await call("/api/subscribe", { method: "POST", body })).status, 400);
  assert.equal((await kv.list({ prefix: "sub:" })).keys.length, 0);
});
test("promemoria: una notifica vera, decifrata, una volta sola", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-09T09:05:00+01:00") }); t.after(() => mock.timers.reset());
  const { app, call, kv } = await start(t); await app.ready(); await seed(kv);
  const p = phone(), sent = [];
  network(t, async (u, o) => { sent.push({ u: String(u), o }); return new Response(null, { status: 201 }); });
  assert.equal((await call("/api/subscribe", { method: "POST", body: { sub: p.sub, prefs: { refs: [REF], reminders: [1], hour: 9 } } })).status, 200);
  assert.deepEqual(await app.reminders(), { subs: 1, sent: 1 });
  assert.equal(sent[0].u, p.sub.endpoint);
  const m = p.open(Buffer.from(sent[0].o.body));
  assert.equal(m.title, "🏐 Domani: U14"); assert.match(m.body, /Pallavolo Ozzano – Idea Volley\ndomenica 10\/1 ore 15:30 · Panzacchi/);
  const claims = JSON.parse(Buffer.from(sent[0].o.headers.Authorization.split(".")[1], "base64url"));
  assert.equal(claims.sub, ORIGIN); assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.deepEqual(await app.reminders(), { subs: 1, sent: 0 });
  assert.equal((await call("/api/test", { method: "POST", body: { endpoint: p.sub.endpoint } })).json().ok, true);
  assert.equal((await call("/api/unsubscribe", { method: "POST", body: { endpoint: p.sub.endpoint } })).status, 200);
  assert.deepEqual(await app.reminders(), { subs: 0, sent: 0 });
});
test("un'iscrizione scaduta si toglie, una rotta non ferma le altre", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-09T10:05:00+01:00") }); t.after(() => mock.timers.reset());
  const { app, call, kv } = await start(t); await app.ready(); await seed(kv);
  const a = phone(1), b = phone(2), c = phone(3), got = [];
  network(t, async (u) => { if (u.endsWith("-1")) return new Response(null, { status: 410 }); if (u.endsWith("-2")) throw new Error("rete"); got.push(u); return new Response(null, { status: 201 }); });
  for (const x of [a, b, c]) await call("/api/subscribe", { method: "POST", body: { sub: x.sub, prefs: { refs: [{ ...REF }, { id: "1", b: "https://evil.test" }], reminders: [1] } } });
  assert.deepEqual(await app.reminders(), { subs: 3, sent: 1 }); assert.deepEqual(got, [c.sub.endpoint]);
  assert.equal((await kv.list({ prefix: "sub:" })).keys.length, 2);
});
test("calendario da abbonare", async (t) => {
  const { call, kv } = await start(t); await seed(kv);
  const token = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const r = await call(`/cal/${token({ name: "Prova", r: [REF] })}.ics`);
  assert.equal(r.status, 200); assert.match(r.headers["content-type"], /text\/calendar/); assert.equal(r.text.match(/BEGIN:VEVENT/g).length, 1);
  assert.equal((await call("/cal/AAAA.ics")).status, 404);
  assert.equal(JSON.parse(Buffer.from(cleanIcsToken(token({ r: Array(500).fill(REF), rem: [1, 999] })), "base64url")).r.length, 20);
});
test("«Aggiorna» non interroga la FIPAV a raffica", async (t) => {
  const { call, kv } = await start(t); await seed(kv); let n = 0;
  network(t, async () => { n++; return new Response("<html></html>"); });
  for (let i = 0; i < 5; i++) assert.equal((await call("/api/campionato?id=93134&s=2450&c=70&p=17192&fresh=1")).json().matches.length, 1);
  assert.equal(n, 1);
});
test("import di un torneo: pagina buona, indirizzo interno, pagina che manda in stallo", async (t) => {
  const page = "<h1>Torneo di prova</h1><table><tr><td>27/12/2026</td></tr><tr><th>Ora</th><th>Palestra</th><th>Squadra A</th><th>Squadra B</th></tr><tr><td>15:45</td><td>PAL 1</td><td>SSV BOZEN</td><td>PALLAVOLO OZZANO</td></tr></table>";
  const s = await listen((q, r) => { r.setHeader("content-type", "text/html"); r.end(q.url === "/stallo" ? "<!--".repeat(400000) : page); });
  t.after(() => { s.close(); s.closeAllConnections(); });
  const port = s.address().port;
  const { call } = await start(t, { importTimeout: 3000, net: { ports: [port], allow: ["127.0.0.1"], hosts: { "torneo.test": "127.0.0.1", "interno.test": "10.0.0.5" } } });
  const imp = (u) => call("/api/import?url=" + encodeURIComponent(u));
  const ok = await imp(`http://torneo.test:${port}/`);
  assert.equal(ok.status, 200); assert.equal(ok.json().matches.length, 1); assert.equal(ok.json().matches[0].away, "PALLAVOLO OZZANO");
  assert.equal((await imp(`http://interno.test:${port}/`)).json().error, "Non riesco ad aprire la pagina del torneo");
  assert.equal((await imp("boh")).json().error, "Link non valido");
  // mentre una pagina è in stallo l'app risponde
  const slow = imp(`http://torneo.test:${port}/stallo`), t0 = Date.now();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal((await call("/healthz")).status, 200); assert.ok(Date.now() - t0 < 1500);
  assert.match((await slow).json().error, /troppo complessa/);
  assert.equal((await imp(`http://torneo.test:${port}/`)).status, 200);
});
