// Importa il calendario di un torneo da una pagina web (qualsiasi sito con tabelle di partite).
import { htmlToSequence, parseSequence } from "../public/tour-core.js";

const UA = "Mozilla/5.0 (compatible; VolleyCalendar/1.0; calendario genitori pallavolo)";

function badHost(h) {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?$)/i.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || !h.includes(".");
}

function decode(buf, ctype) {
  const bytes = new Uint8Array(buf);
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048));
  const cs = ((ctype || "").match(/charset=([\w-]+)/i) || head.match(/charset=["']?([\w-]+)/i) || [])[1] || "utf-8";
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { /* non è UTF-8 */ }
  try { return new TextDecoder(/8859|latin|1252/i.test(cs) ? "windows-1252" : cs).decode(bytes); } catch (e) { return new TextDecoder("windows-1252").decode(bytes); }
}

export async function importTour(env, raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch (e) { return { error: "Link non valido" }; }
  if (!/^https?:$/.test(u.protocol) || badHost(u.hostname)) return { error: "Link non valido" };
  const key = `tour:${u.href}`;
  const hit = await env.KV.get(key, "json");
  if (hit && Date.now() - hit.at < 10 * 60000) return hit;
  let res;
  try { res = await fetch(u.href, { headers: { "user-agent": UA, accept: "text/html,*/*" }, redirect: "follow" }); }
  catch (e) { return hit || { error: "Non riesco ad aprire la pagina del torneo" }; }
  if (!res.ok) return hit || { error: `La pagina del torneo risponde con errore ${res.status}` };
  const ct = res.headers.get("content-type") || "";
  if (!/html|text\/plain/i.test(ct) && ct) return { error: "Il link non è una pagina web: per PDF ed Excel usa «Importa da file»" };
  const html = decode(await res.arrayBuffer(), ct);
  const out = parseSequence(htmlToSequence(html), new Date());
  if (!out.title) out.title = ((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "").trim() || u.hostname;
  const result = { ...out, url: u.href, at: Date.now() };
  if (!out.matches.length) return { ...result, error: "Nella pagina non ho trovato partite con data e orario" };
  await env.KV.put(key, JSON.stringify(result), { expirationTtl: 30 * 86400 });
  return result;
}
