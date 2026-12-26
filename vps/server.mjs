// Avvio sul server: sito, controllo orario e copia giornaliera dei dati.
import http from "node:http";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApp } from "./app.mjs";
import { createKv } from "./kv.mjs";
import { createSafeFetch } from "./safe-fetch.mjs";
import { TORNEI } from "./tornei.mjs";

const origin = new URL(process.env.ORIGIN || "http://localhost:8080").origin;
const dir = resolve(process.env.DATA_DIR || "./dati");
const backups = join(dir, "backup"), db = join(dir, "calendario.db");
mkdirSync(backups, { recursive: true, mode: 0o700 });

const net = { blockedHosts: [new URL(origin).hostname] };
globalThis.fetch = createSafeFetch(net); // tutto il traffico in uscita passa dal controllo
const kv = createKv(db);
const app = createApp({ kv, db, origin, net, version: process.env.VERSION || "",
  // amichevoli e tornei che la società inserisce in Bordocampo (CLUB_FEED vuoto = funzione spenta)
  clubFeed: process.env.CLUB_FEED ?? "https://app.bordocampo-ai.it/api/partite-pubbliche", clubTours: TORNEI });
await app.ready(); // crea le chiavi delle notifiche al primo avvio

function backup() {
  const file = join(backups, `calendario-${new Date().toISOString().slice(0, 10)}.db`);
  if (existsSync(file)) return;
  rmSync(file + ".tmp", { force: true });
  kv.backup(file + ".tmp");
  renameSync(file + ".tmp", file);
  const old = readdirSync(backups).filter((f) => /^calendario-[\d-]+\.db$/.test(f)).sort().slice(0, -14);
  for (const f of old) rmSync(join(backups, f));
}
async function hourly() {
  try { kv.clean(); backup(); } catch (e) { console.error("copia dei dati:", e.message); }
  try { console.log("promemoria:", JSON.stringify(await app.reminders())); } catch (e) { console.error("promemoria:", e.message); }
}
// come su Cloudflare: al minuto 5 di ogni ora
let timer;
function schedule() {
  const now = Date.now(), next = new Date(now);
  next.setMinutes(5, 0, 0);
  if (next <= now) next.setHours(next.getHours() + 1);
  timer = setTimeout(() => { schedule(); hourly(); }, next - now);
}
schedule();

const server = http.createServer({ requestTimeout: 30000, headersTimeout: 15000 }, app.handler);
server.listen(+(process.env.PORT || 8080), () => console.log(`Calendario attivo: ${origin}`));

for (const s of ["SIGTERM", "SIGINT"]) process.once(s, async () => {
  clearTimeout(timer);
  server.close();
  setTimeout(() => process.exit(0), 8000).unref();
  server.closeIdleConnections();
  await Promise.resolve(app.busy()).catch(() => {});
  kv.close();
  process.exit(0);
});
