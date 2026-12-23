// Calendario con dati finti: date sempre intorno a oggi, nessuna richiesta verso l'esterno.
import http from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.mjs";
import { createKv } from "../kv.mjs";
import { createLimiter } from "../guard.mjs";
import { computeStandings } from "../../src/fipav.js";

const day = (n) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(Date.now() + n * 86400000);
const O = "Pallavolo Ozzano", T = ["Idea Volley", "Masi Volley", "PV Bologna"];
const g = (gara, d, home, away, sets = []) => {
  const w = sets.filter((s) => +s.split("-")[0] > +s.split("-")[1]).length;
  return { gara, giornata: 1, date: day(d), time: "15:30", home, away, result: sets.length ? `${w}-${sets.length - w}` : "", sets, venue: "Pal.Panzacchi", address: "Viale 2 Giugno, 49", maps: "", status: "" };
};
const data = (name) => {
  const matches = [g("1", -14, O, T[0], ["25-20", "25-18", "25-15"]), g("2", -7, T[1], O, ["25-20", "20-25", "25-23", "25-22"]), g("3", -7, T[2], T[0], ["25-10", "25-10", "25-10"]), g("4", 3, O, T[2]), g("5", 3, T[0], T[1]), g("6", 40, T[0], O)];
  return { name, matches, teams: [O, ...T], standings: computeStandings(matches), standingsSource: "fipav", updated: new Date().toISOString() };
};

const db = join(mkdtempSync(join(tmpdir(), "cal-browser-")), "x.db"), kv = createKv(db);
for (const [id, n] of [["94702", "Under 13"], ["93134", "Under 14"], ["93140", "Under 15"], ["93829", "Trofeo Benuzzi"], ["93380", "1^ Divisione Femminile Girone A"]]) await kv.put(`camp:bologna.federvolley.it:${id}`, JSON.stringify({ at: Date.now() + 3600000, data: data(n) }));

// girone finito con la sua finale, seguito solo dalla prova delle fasi finali
const put = (id, name, matches, phaseRefs = []) => kv.put(`camp:bologna.federvolley.it:${id}`, JSON.stringify({ at: Date.now() + 3600000, data: { name, matches, teams: [O, ...T], standings: computeStandings(matches), standingsSource: "fipav", phaseRefs, updated: new Date().toISOString() } }));
const FIN = "Finale 1° - 2° Posto Trofeo Cavicchi", three = ["25-20", "25-18", "25-15"], two = ["25-20", "25-23"];
await put("93903", "Trofeo Cavicchi Girone C", [g("1", -30, O, T[0], three), g("2", -25, T[1], O, ["20-25", "20-25", "20-25"]), g("3", -24, T[2], T[0], three), g("4", -20, T[1], T[2], three)], [{ id: "95029", name: FIN }, { id: "95030", name: "Semifinali Trofeo Cavicchi" }]);
await put("95030", "Semifinali Trofeo Cavicchi", [g("8", -10, O, "Volley Zola", two)]);
await put("95029", FIN, [g("9", 1, "Castenaso Volley", O)]);
await put("93904", "Trofeo Cavicchi Girone D", [g("1", -30, O, T[0], three)], [{ id: "95031", name: FIN }]);
await put("95031", FIN, [g("9", -3, "Castenaso Volley", O, two)]);
await put("93905", "Trofeo di oggi", [g("5", 0, O, T[1])]);

const PAGE = readFileSync(new URL("../test/fixtures/fipav-finale.html", import.meta.url), "utf8");
globalThis.fetch = async (u) => { if (String(u).startsWith("https://bologna.federvolley.it/")) return new Response(PAGE); if (String(u).startsWith("https://fcm.googleapis.com/")) return new Response(null, { status: 201 }); throw new Error("rete chiusa nei test"); };
const [y, m, d] = day(5).split("-");
const TOUR = `<h1>Coppa di prova</h1><table><tr><td>${d}/${m}/${y}</td></tr><tr><th>Ora</th><th>Casa</th><th>Ospite</th></tr><tr><td>9:00</td><td>PALLAVOLO OZZANO</td><td>SSV BOZEN</td></tr><tr><td>10:00</td><td>JESOLO</td><td>MONTICHIARI</td></tr></table>`;
http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(TOUR); }).listen(8098, "127.0.0.1");

const app = createApp({ kv, db, origin: "http://localhost:8099", net: { ports: [8098], allow: ["127.0.0.1"], hosts: { "torneo.test": "127.0.0.1" } }, limiter: createLimiter({ now: () => 0, maxKeys: 0 }) });
await app.ready();
http.createServer(app.handler).listen(8099);
