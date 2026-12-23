// Controlli sulle richieste, prima che arrivino al codice dell'app.
import { isInternal } from "./safe-fetch.mjs";

// Servizi di notifica dei browser: Chrome/Edge/Samsung, Firefox, Safari, Windows.
const PUSH = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function pushAllowed(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && endpoint.length <= 1000 && PUSH.some((r) => r.test(u.hostname));
  } catch { return false; }
}

const txt = (v, n) => String(v ?? "").slice(0, n);
const digits = (v) => (/^\d{1,9}$/.test(String(v ?? "")) ? String(v) : "");
const FIPAV = /^https:\/\/[a-z0-9.-]+\.federvolley\.it$/i;
const day = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z"));
const hhmm = (v) => (/^\d{1,2}:\d{2}$/.test(v) ? v : "");

export function cleanRefs(list, max = 20) {
  return (Array.isArray(list) ? list : []).slice(0, max)
    .filter((r) => r && digits(r.id) && (!r.b || FIPAV.test(r.b)))
    .map((r) => ({ id: digits(r.id), s: digits(r.s), c: digits(r.c), p: digits(r.p), ...(r.b ? { b: String(r.b) } : {}), t: txt(r.t, 80), n: txt(r.n, 80), sh: txt(r.sh, 20) }));
}

// Squadre della società scelte a mano: solo sì o no per ogni codice.
const cleanClubChoice = (c) => (c && typeof c === "object" ? Object.fromEntries(Object.entries(c).filter(([k, v]) => /^[\w-]{1,60}$/.test(k) && typeof v === "boolean").slice(0, 60)) : {});

// Una sola iscrizione malformata fermerebbe i promemoria di tutti: si salva solo quello che serve.
export function cleanSubscription(body) {
  const { sub, prefs } = body || {};
  const key = (v, n) => typeof v === "string" && /^[A-Za-z0-9_-]+=*$/.test(v) && Buffer.from(v, "base64url").length === n;
  if (!sub || typeof sub.endpoint !== "string" || !pushAllowed(sub.endpoint)) return null;
  if (!key(sub.keys?.p256dh, 65) || !key(sub.keys?.auth, 16)) return null;
  const p = prefs && typeof prefs === "object" ? prefs : {};
  const hour = Number(p.hour ?? 9);
  return {
    sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    prefs: {
      refs: cleanRefs(p.refs),
      reminders: [3, 1, 0].filter((d) => Array.isArray(p.reminders) && p.reminders.includes(d)),
      hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 9,
      changes: p.changes !== false,
      club: cleanClubChoice(p.club),
      extra: (Array.isArray(p.extra) ? p.extra : []).slice(0, 10).map((x) => ({
        n: txt(x?.n, 80),
        m: (Array.isArray(x?.m) ? x.m : []).slice(0, 30).filter((m) => m && day(m.date))
          .map((m) => ({ id: txt(m.id, 80), date: m.date, time: hhmm(m.time), venue: txt(m.venue, 120), t: txt(m.t, 160) })),
      })),
    },
  };
}

// Calendario da abbonare: il link contiene l'elenco dei campionati, scritto da chi lo crea.
export function cleanIcsToken(token) {
  try {
    const cfg = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    const rem = (Array.isArray(cfg.rem) ? cfg.rem : []).slice(0, 5).filter((n) => Number.isInteger(n) && n >= 0 && n <= 30);
    return Buffer.from(JSON.stringify({ name: txt(cfg.name, 60), r: cleanRefs(cfg.r), club: cleanClubChoice(cfg.club), ...(rem.length ? { rem } : {}) })).toString("base64url");
  } catch { return null; }
}

// Limite di richieste per indirizzo, a finestra fissa.
export function createLimiter({ now = () => Date.now(), maxKeys = 20000 } = {}) {
  const hits = new Map();
  return function allow(name, who, max, windowMs = 60000) {
    const t = now(), k = `${name}|${who}`;
    let h = hits.get(k);
    if (!h || h.until <= t) {
      if (hits.size >= maxKeys) for (const [x, v] of hits) if (v.until <= t) hits.delete(x);
      if (hits.size >= maxKeys) hits.clear();
      h = { n: 0, until: t + windowMs };
      hits.set(k, h);
    }
    return ++h.n <= max;
  };
}

export { isInternal };
