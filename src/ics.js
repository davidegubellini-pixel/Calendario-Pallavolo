// Feed iCalendar (.ics) per l'abbonamento da Google Calendar / Calendario iPhone.

function esc(s) {
  return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function fold(line) {
  const cps = Array.from(line);
  const out = [];
  let cur = "", bytes = 0;
  for (const ch of cps) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 73) { out.push(cur); cur = " "; bytes = 1; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n");
}
function dt(date, time) {
  return `${date.replace(/-/g, "")}T${(time || "00:00").replace(":", "")}00`;
}
function plus(date, time, minutes) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = (time || "00:00").split(":").map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi + minutes));
  const p = (n) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`;
}

const VTZ = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Rome",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

// items: [{m: match, camp: {name, short}, reminders: [3,1,0]}]
export function buildIcs(items, calName, reminders = []) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Calendario Pallavolo//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(calName)}`, "X-WR-TIMEZONE:Europe/Rome", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H", ...VTZ];
  for (const { m, camp } of items) {
    if (!m.date) continue;
    const where = [m.venue, m.address].filter(Boolean).join(", ");
    const desc = [
      camp.name,
      m.result ? `Risultato: ${m.result}${m.sets.length ? " (" + m.sets.join(", ") + ")" : ""}` : "",
      m.maps ? `Indicazioni: ${m.maps}` : "",
      m.giornata ? `Gara n. ${m.gara} · Giornata ${m.giornata}` : "",
    ].filter(Boolean).join("\n");
    L.push("BEGIN:VEVENT", `UID:fipav-${camp.id}-${m.gara}@calendario-pallavolo`, `DTSTAMP:${now}`);
    if (m.time) {
      L.push(`DTSTART;TZID=Europe/Rome:${dt(m.date, m.time)}`, `DTEND;TZID=Europe/Rome:${plus(m.date, m.time, 90)}`);
    } else {
      L.push(`DTSTART;VALUE=DATE:${m.date.replace(/-/g, "")}`);
    }
    L.push(`SUMMARY:${esc(`🏐 ${camp.short} · ${m.home} – ${m.away}`)}`);
    if (where) L.push(`LOCATION:${esc(where)}`);
    L.push(`DESCRIPTION:${esc(desc)}`);
    if (m.maps) L.push(`URL:${m.maps}`);
    for (const d of reminders) {
      L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(`Partita ${m.home} – ${m.away}`)}`,
        d === 0 ? "TRIGGER:-PT3H" : `TRIGGER:-P${d}D`, "END:VALARM");
    }
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
