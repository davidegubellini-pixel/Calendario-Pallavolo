// Magazzino dati con le stesse funzioni di Cloudflare KV, salvato in un file SQLite.
import { DatabaseSync } from "node:sqlite";

export function createKv(file, { maxBytes = 300 * 1024 * 1024, now = () => Date.now() } = {}) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  // tetto alla dimensione: il file non può riempire il disco del server
  const { page_size } = db.prepare("PRAGMA page_size").get();
  db.exec(`PRAGMA max_page_count = ${Math.floor(maxBytes / page_size)}`);
  db.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER, at INTEGER NOT NULL) WITHOUT ROWID");
  const q = {
    get: db.prepare("SELECT v FROM kv WHERE k = ? AND (exp IS NULL OR exp > ?)"),
    put: db.prepare("INSERT INTO kv (k, v, exp, at) VALUES (?, ?, ?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v, exp = excluded.exp, at = excluded.at"),
    del: db.prepare("DELETE FROM kv WHERE k = ?"),
    // confronto esatto sul prefisso: LIKE tratterebbe % e _ come caratteri speciali
    list: db.prepare("SELECT k FROM kv WHERE substr(k, 1, length(?)) = ? AND (exp IS NULL OR exp > ?) ORDER BY k"),
    expired: db.prepare("DELETE FROM kv WHERE exp IS NOT NULL AND exp <= ?"),
    stale: db.prepare("DELETE FROM kv WHERE at < ? AND (substr(k, 1, 5) = 'camp:' OR substr(k, 1, 4) = 'chg:')"),
  };
  return {
    async get(k, type) {
      const row = q.get.get(k, now());
      if (!row) return null;
      return type === "json" ? JSON.parse(row.v) : row.v;
    },
    async put(k, v, { expirationTtl } = {}) {
      q.put.run(k, String(v), expirationTtl ? now() + expirationTtl * 1000 : null, now());
    },
    async delete(k) { q.del.run(k); },
    async list({ prefix = "" } = {}) {
      return { keys: q.list.all(prefix, prefix, now()).map(({ k }) => ({ name: k })), list_complete: true };
    },
    // toglie i dati scaduti e i campionati che nessuno apre da 60 giorni (si rileggono dalla FIPAV)
    clean() {
      q.expired.run(now());
      q.stale.run(now() - 60 * 86400000);
    },
    // copia coerente anche mentre l'app lavora
    backup(dest) { db.prepare("VACUUM INTO ?").run(dest); },
    close() { db.close(); },
  };
}
