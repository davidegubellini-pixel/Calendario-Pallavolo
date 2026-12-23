// Copertura delle schermate: somma tutte le prove nel browser. Sotto la soglia finisce con errore.
import { readdirSync, readFileSync } from "node:fs";
const SOGLIA = 85, dir = new URL("../.copertura/", import.meta.url), files = {};
for (const f of readdirSync(dir)) for (const e of JSON.parse(readFileSync(new URL(f, dir), "utf8"))) {
  const n = e.url.split("/").pop(); if (/-core\.js$|^art\.js$/.test(n)) continue; // logica: la misurano gli altri test
  const o = files[n] ??= { s: e.source, hit: new Uint8Array(e.source.length), fn: new Map() }, c = new Uint8Array(e.source.length).fill(1);
  // dal blocco più grande al più piccolo: vale quello più interno
  for (const r of e.functions.flatMap((x) => x.ranges).sort((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset))) c.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
  c.forEach((v, i) => { if (v) o.hit[i] = 1; });
  for (const x of e.functions) if (x.functionName) { const at = x.ranges[0].startOffset; o.fn.set(at, { n: x.functionName, ok: o.fn.get(at)?.ok || x.ranges[0].count > 0 }); }
}
let tot = 0, ok = 0;
for (const [n, { s, hit, fn }] of Object.entries(files).sort()) {
  let p = 0, l = 0, h = 0; const miss = [];
  s.split("\n").forEach((t, i) => {
    const b = t.trim(), a = p + t.indexOf(b); p += t.length + 1;
    if (!b || b.startsWith("//") || /^[\])};,\s]+$/.test(b)) return;
    l++; if (hit.subarray(a, a + b.length).reduce((x, y) => x + y, 0) * 2 >= b.length) h++; else miss.push(i + 1);
  });
  tot += l; ok += h; const off = [...fn].filter(([, f]) => !f.ok).map(([at, f]) => `${f.n}:${s.slice(0, at).split("\n").length}`);
  console.log(`${n}: righe ${(100 * h / l).toFixed(1)}%, funzioni ${fn.size - off.length}/${fn.size}\n  righe scoperte: ${miss.join(" ") || "-"}\n  funzioni scoperte: ${off.join(" ") || "-"}`);
}
const pct = tot ? 100 * ok / tot : 0;
console.log(`Schermate: ${pct.toFixed(1)}% delle righe (minimo ${SOGLIA}%)`);
if (pct < SOGLIA) process.exit(1);
