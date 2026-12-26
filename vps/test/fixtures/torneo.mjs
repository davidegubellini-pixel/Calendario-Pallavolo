// Pagina di un torneo inventato, impaginata come quelle vere: gironi, poi quarti, semifinali e finali ancora da decidere.
// d1..d3 = date dei tre giorni («27/12/2026»); swap = scritte da sostituire, come fa il sito quando si conoscono i nomi.
export function torneo([d1, d2, d3], swap = {}) {
  const table = (gym, rows) => `<table><tr><th>Ora</th><th>N&deg;</th><th>Fase</th><th colspan="2">${gym}</th><th>Ris</th></tr>${rows.map((r) => `<tr>${[...r, ...(r.length < 6 ? ["-"] : [])].map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
  const group = (g, teams) => `<table><tr><th>Girone ${g}</th><th>Pt</th></tr>${teams.map((x) => `<tr><td>${x}</td><td>0</td></tr>`).join("")}</table>`;
  const day = (d) => `<div class="giorno">${d}</div>`;
  const html = `<h1>Coppa di prova</h1>${group("A", ["ROSSI", "VERDI"])}${group("B", ["PALLAVOLO OZZANO", "BIANCHI", "PALLAVOLO OZZANO NORD"])}
    ${day(d1)}${table("PALA UNO", [["09.00", "", "Girone B", "PALLAVOLO OZZANO", "BIANCHI"], ["10.00", "", "Girone A", "ROSSI", "VERDI"]])}
    ${day(d2)}${table("PALA UNO", [["15.00", "S1", "Semifinale", "PRIMA GIRONE A", "SECONDA GIRONE B"]])}${table("PALA DUE", [["16.00", "S2", "Semifinale", "PRIMA GIRONE B", "SECONDA GIRONE A"]])}
    ${day(d3)}${table("PALA DUE", [["10.00", "F2", "Finale 3&deg;-4&deg;", "PERDENTE S1", "PERDENTE S2"], ["12.00", "F1", "Finale 1&deg;-2&deg;", "VINCENTE S1", "VINCENTE S2"]])}`;
  return Object.entries(swap).reduce((h, [a, b]) => h.replaceAll(`<td>${a}</td>`, `<td>${b}</td>`), html);
}
// riga con il risultato: («S2», «1-2») scrive il punteggio nell'ultima cella della gara
export const conRisultato = (html, no, res) => html.replace(new RegExp(`(<td>${no}</td>(?:<td>[^<]*</td>){3})<td>-</td>`), `$1<td>${res}</td>`);
