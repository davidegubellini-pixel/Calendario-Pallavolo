// fetch() che non può raggiungere la rete interna del server.
// L'indirizzo viene controllato al momento della connessione, quindi un nome che punta
// a un IP interno viene rifiutato, e il controllo si ripete a ogni reindirizzamento.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import dns from "node:dns/promises";
import zlib from "node:zlib";

const inner = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) inner.addSubnet(a, n, "ipv4");
const global6 = new net.BlockList();
global6.addSubnet("2000::", 3, "ipv6"); // gli unici IPv6 pubblici
const tunnel6 = new net.BlockList();
for (const [a, n] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]]) tunnel6.addSubnet(a, n, "ipv6");

export function isInternal(ip) {
  const v = net.isIP(ip);
  if (v === 4) return inner.check(ip, "ipv4");
  if (v === 6) return !global6.check(ip, "ipv6") || tunnel6.check(ip, "ipv6");
  return true;
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

// hosts (nome → IP) e allow (IP permessi) servono solo ai test
export function createSafeFetch({
  hosts = {}, allow = [],
  resolve = async (host) => (hosts[host] ? [{ address: hosts[host], family: 4 }] : dns.lookup(host, { all: true })),
  blocked = (ip) => isInternal(ip) && !allow.includes(ip), ports = [80, 443], blockedHosts = [],
  timeout = 15000, maxBytes = 5 * 1024 * 1024, maxRedirects = 4,
} = {}) {
  function check(u) {
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new TypeError("Indirizzo non consentito");
    const port = +u.port || (u.protocol === "https:" ? 443 : 80);
    const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
    if (!ports.includes(port) || blockedHosts.includes(host) || (net.isIP(host) && blocked(host))) throw new TypeError("Indirizzo non consentito");
  }
  function lookup(host, opts, cb) {
    resolve(host).then((list) => {
      if (!list.length || list.some((x) => blocked(x.address))) return cb(new TypeError("Indirizzo non consentito"));
      return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    }).catch(cb);
  }
  function once(u, { method, headers, body, signal }) {
    return new Promise((ok, ko) => {
      const req = (u.protocol === "https:" ? https : http).request(u, { method, headers, lookup, signal, agent: false }, (res) => {
        const enc = String(res.headers["content-encoding"] || "").toLowerCase();
        const un = enc === "gzip" || enc === "x-gzip" ? zlib.createGunzip() : enc === "br" ? zlib.createBrotliDecompress() : enc === "deflate" ? zlib.createInflate() : null;
        const src = un ? res.pipe(un) : res;
        const parts = [];
        let size = 0;
        const fail = (e) => { req.destroy(); ko(e); };
        res.on("error", fail);
        src.on("error", fail);
        src.on("data", (c) => {
          size += c.length; // contato dopo la decompressione
          if (size > maxBytes) fail(new TypeError("Risposta troppo grande")); else parts.push(c);
        });
        src.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
      });
      req.on("error", ko);
      req.end(body);
    });
  }
  return async function safeFetch(input, init = {}) {
    let u = new URL(input), method = (init.method || "GET").toUpperCase(), body = init.body;
    const headers = Object.fromEntries(new Headers(init.headers));
    headers["accept-encoding"] = "gzip, br";
    if (body != null) { body = Buffer.from(body); headers["content-length"] = String(body.length); }
    const signal = AbortSignal.timeout(timeout); // vale per tutta la catena
    for (let i = 0; ; i++) {
      check(u);
      const r = await once(u, { method, headers, body, signal });
      const to = r.headers.location;
      // le notifiche (POST) non seguono reindirizzamenti
      if (REDIRECT.has(r.status) && to && method === "GET" && init.redirect !== "manual") {
        if (i >= maxRedirects) throw new TypeError("Troppi reindirizzamenti");
        u = new URL(to, u);
        continue;
      }
      const h = new Headers();
      if (r.headers["content-type"]) h.set("content-type", r.headers["content-type"]);
      return new Response([204, 205, 304].includes(r.status) ? null : r.body, { status: r.status, headers: h });
    }
  };
}
