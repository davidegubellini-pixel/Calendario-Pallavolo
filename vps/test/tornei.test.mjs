// Import dei tornei e classificazione dei locali: il codice è lo stesso sul telefono e sul server.
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../../public/tour-core.js";
import * as P from "../../public/poi-core.js";

const NOW = new Date(2026, 11, 23);
const short = (r) => r.matches.map((m) => [m.date, m.time, m.home, m.away, m.venue, m.result].join("|"));

test("date in tutti i formati che usano i siti", () => {
  for (const s of ["Domenica 27 dicembre", "dom 27/12", "27-12-2026", "2026-12-27", "27.12.26", "27 dic. 2026"]) assert.equal(T.findDate(s, NOW), "2026-12-27", s);
  assert.equal(T.findDate("6 gennaio", NOW), "2027-01-06");
  for (const s of ["", "ore 15:45", "Girone A", "45/13"]) assert.equal(T.findDate(s, NOW), null, s);
});
test("pagina web: palestra nell'intestazione, gironi e segnaposto", () => {
  const r = T.parseSequence(T.htmlToSequence(`<h1>Coppa di Natale</h1>
    <table><tr><th>Girone B</th></tr><tr><td>SSV BOZEN</td><td>3</td></tr><tr><td>PALLAVOLO OZZANO</td><td>0</td></tr></table>
    <h2>Domenica 27 dicembre</h2><table><tr><th>Ora</th><th>N°</th><th>Fase</th><th>PAL. CARTA 1</th><th></th><th>Ris</th></tr>
    <tr><td>15:45</td><td>12</td><td>Girone B</td><td>SSV BOZEN</td><td>PALLAVOLO OZZANO</td><td>2-0</td><td>25-20</td><td>25-18</td></tr>
    <tr><td>18.15</td><td>13</td><td>Quarti</td><td>PRIMA GIRONE A</td><td>SECONDA GIRONE B</td><td></td></tr></table>`), NOW);
  assert.equal(r.title, "Coppa di Natale"); assert.deepEqual(short(r)[0], "2026-12-27|15:45|SSV BOZEN|PALLAVOLO OZZANO|PAL. CARTA 1|2-0");
  assert.deepEqual(r.matches[0].sets, ["25-20", "25-18"]); assert.equal(r.matches[1].time, "18:15");
  assert.deepEqual(r.groups["Girone B"].map((x) => x.team), ["SSV BOZEN", "PALLAVOLO OZZANO"]);
  assert.deepEqual(r.teams, ["PALLAVOLO OZZANO", "SSV BOZEN"]); assert.equal(T.isPlaceholder("VINCENTE S1"), true);
});
test("CSV con intestazioni, virgolette e punto e virgola", () => {
  assert.deepEqual(T.csvToRows('a;"b;""c"""\r\n1;2'), [["a", 'b;"c"'], ["1", "2"]]);
  const r = T.parseSequence(T.rowsToSequence(T.csvToRows("Data;Ora;Casa;Ospite;Campo;Risultato\n27/12/2026;9:00;OZZANO;MONTICHIARI;Tiepolo;\n")), NOW);
  assert.deepEqual(short(r), ["2026-12-27|09:00|OZZANO|MONTICHIARI|Tiepolo|"]);
});
test("righe di testo, come nei PDF", () => {
  const r = T.parseSequence(T.linesToSequence(["Lunedì 28 dicembre", "9.00 OZZANO VOLLEY - UNION JESOLO", "10:30   Asolo - Torbole   Palestra Nord"]), NOW);
  assert.deepEqual(short(r), ["2026-12-28|09:00|OZZANO VOLLEY|UNION JESOLO||", "2026-12-28|10:30|Asolo|Torbole|Palestra Nord|"]);
});
test("locali: tipo, distanza, doppioni e ordine", () => {
  const at = (name, tags, lat) => ({ lat, lon: 11, tags: { name, ...tags } });
  const r = P.parseElements([at("Da Gino", { amenity: "restaurant", cuisine: "pizza" }, 44.002), at("Bar Sport", { amenity: "bar" }, 44.001), at("Bar Sport", { amenity: "bar" }, 44.003), at("Banca", { amenity: "bank" }, 44), { tags: { amenity: "bar" } }], 44, 11);
  assert.deepEqual(r.map((x) => [x.n, x.k, x.d]), [["Bar Sport", "bar", 111], ["Da Gino", "pizzeria", 222]]);
  const k = { "Osteria Vecchia": [{ amenity: "restaurant" }, "osteria"], "Arci Nord": [{ amenity: "bar" }, "circolo"], "Dolce": [{ shop: "pastry" }, "pasticceria"], "Vino": [{ shop: "wine" }, "enoteca"], "Giochi": [{ shop: "games" }, "ludoteca"], "The": [{ amenity: "pub" }, "pub"], "Fast": [{ amenity: "fast_food" }, "fastfood"], "Rosa": [{ amenity: "restaurant" }, "ristorante"] };
  for (const [name, [t, want]] of Object.entries(k)) assert.equal(P.classify({ name, ...t }), want, name);
});
