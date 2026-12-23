import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { createSafeFetch, isInternal } from "../safe-fetch.mjs";
import { listen } from "./helpers.mjs";

test("riconosce gli indirizzi interni", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.2", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "nome"]) assert.equal(isInternal(ip), true, ip);
  for (const ip of ["45.138.203.52", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(isInternal(ip), false, ip);
});

// "esterno.test" e "interno.test" sono finti: entrambi sul computer locale, ma solo il primo è permesso
async function setup(t, handler, opts = {}) {
  const s = await listen(handler), port = s.address().port;
  t.after(() => { s.close(); s.closeAllConnections(); });
  const f = createSafeFetch({ ports: [port], resolve: async (h) => [{ address: h === "interno.test" ? "10.0.0.5" : "127.0.0.1", family: 4 }], blocked: (ip) => ip !== "127.0.0.1", ...opts });
  return { f, at: (h, p = "/") => `http://${h}:${port}${p}` };
}
test("nega nomi che puntano dentro, IP scritti a mano, porte e protocolli", async (t) => {
  const { at, f } = await setup(t, (q, r) => r.end("ok"));
  assert.equal(await (await f(at("esterno.test"))).text(), "ok");
  await assert.rejects(f(at("interno.test")), /non consentito/);
  const real = createSafeFetch();
  for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://localhost/", "http://8.8.8.8:5432/", "file:///etc/passwd", "ftp://8.8.8.8/"]) await assert.rejects(real(u), /non consentito/, u);
  await assert.rejects(createSafeFetch({ blockedHosts: ["io.test"] })("https://io.test./"), /non consentito/);
});
test("un reindirizzamento verso l'interno viene fermato", async (t) => {
  let port; const { f, at } = await setup(t, (q, r) => {
    if (q.url === "/ok") { r.writeHead(302, { location: "/fine" }); return r.end(); }
    if (q.url === "/giro") { r.writeHead(302, { location: "/giro" }); return r.end(); }
    if (q.url === "/male") { r.writeHead(302, { location: `http://interno.test:${port}/` }); return r.end(); }
    r.end("fine");
  });
  port = new URL(at("x")).port;
  assert.equal(await (await f(at("esterno.test", "/ok"))).text(), "fine");
  await assert.rejects(f(at("esterno.test", "/male")), /non consentito/);
  await assert.rejects(f(at("esterno.test", "/giro")), /Troppi/);
  assert.equal((await f(at("esterno.test", "/ok"), { method: "POST", body: "x" })).status, 302);
});
test("decomprime, ma si ferma se la risposta è troppo grande o lenta", async (t) => {
  const { f, at } = await setup(t, (q, r) => {
    if (q.url === "/lenta") return;
    r.writeHead(200, { "content-encoding": "gzip", "content-type": "text/html" });
    r.end(zlib.gzipSync(q.url === "/bomba" ? Buffer.alloc(3e6) : "ciao"));
  }, { maxBytes: 1e6, timeout: 300 });
  const r = await f(at("esterno.test"));
  assert.equal(await r.text(), "ciao"); assert.equal(r.headers.get("content-type"), "text/html");
  await assert.rejects(f(at("esterno.test", "/bomba")), /troppo grande/);
  await assert.rejects(f(at("esterno.test", "/lenta")));
});
