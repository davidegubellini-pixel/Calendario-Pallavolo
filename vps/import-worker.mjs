// Legge la pagina di un torneo in un thread separato: se una pagina manda in stallo
// l'analisi, si interrompe questo thread e l'app continua a rispondere.
import { parentPort, workerData } from "node:worker_threads";
import { createKv } from "./kv.mjs";
import { createSafeFetch } from "./safe-fetch.mjs";
import { importTour } from "../src/tour.js";

globalThis.fetch = createSafeFetch({ ...workerData.net, maxBytes: 2 * 1024 * 1024 });
const kv = createKv(workerData.db);
try {
  parentPort.postMessage(await importTour({ KV: kv }, workerData.url));
} finally { kv.close(); }
