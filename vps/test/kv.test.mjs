import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKv } from "../kv.mjs";

const folder = (t) => { const d = mkdtempSync(join(tmpdir(), "kv-")); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };

test("scrive, legge, sostituisce ed elimina", async () => {
  const kv = createKv(":memory:");
  assert.equal(await kv.get("a"), null);
  await kv.put("a", "1"); await kv.put("a", '{"x":2}');
  assert.equal(await kv.get("a"), '{"x":2}');
  assert.deepEqual(await kv.get("a", "json"), { x: 2 });
  await kv.delete("a");
  assert.equal(await kv.get("a", "json"), null);
});
test("le scadenze valgono in lettura, in elenco e nella pulizia", async () => {
  let t = 1e12; const kv = createKv(":memory:", { now: () => t });
  await kv.put("sent:1", "1", { expirationTtl: 10 }); await kv.put("sent:2", "1");
  t += 9999; assert.equal(await kv.get("sent:1"), "1");
  t += 1; assert.equal(await kv.get("sent:1"), null);
  assert.deepEqual((await kv.list({ prefix: "sent:" })).keys, [{ name: "sent:2" }]);
  kv.clean(); t -= 5000; assert.equal(await kv.get("sent:1"), null);
});
test("l'elenco usa il prefisso alla lettera", async () => {
  const kv = createKv(":memory:");
  for (const k of ["sub:1", "sub:2", "sent:1", "s_b:1", "SUB:3"]) await kv.put(k, "1");
  assert.deepEqual((await kv.list({ prefix: "sub:" })).keys.map((x) => x.name), ["sub:1", "sub:2"]);
  assert.deepEqual((await kv.list({ prefix: "s_b" })).keys.map((x) => x.name), ["s_b:1"]);
  assert.equal((await kv.list()).keys.length, 5);
});
test("la pulizia toglie i campionati fermi, mai iscrizioni e chiavi", async () => {
  let t = 1e12; const kv = createKv(":memory:", { now: () => t });
  for (const k of ["camp:a", "chg:camp:a", "sub:1", "vapid"]) await kv.put(k, "1");
  t += 61 * 86400000; await kv.put("camp:b", "1"); kv.clean();
  assert.deepEqual((await kv.list()).keys.map((x) => x.name), ["camp:b", "sub:1", "vapid"]);
});
test("i dati restano dopo un riavvio e la copia si riapre", async (t) => {
  const d = folder(t); let kv = createKv(join(d, "a.db"));
  await kv.put("vapid", "chiave"); kv.backup(join(d, "b.db")); kv.close();
  for (const f of ["a.db", "b.db"]) { kv = createKv(join(d, f)); assert.equal(await kv.get("vapid"), "chiave"); kv.close(); }
});
test("il file non supera il tetto", async (t) => {
  let kv; t.after(() => kv.close());
  kv = createKv(join(folder(t), "a.db"), { maxBytes: 200 * 1024 });
  await assert.rejects(async () => { for (let i = 0; i < 50; i++) await kv.put("k" + i, "x".repeat(10000)); }, /full/);
  assert.equal((await kv.get("k0")).length, 10000);
});
