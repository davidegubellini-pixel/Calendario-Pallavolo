# Calendario su un server proprio

Questa cartella fa girare la stessa app su un normale server, **in parallelo a Cloudflare**.
La pubblicazione su Cloudflare non cambia: `wrangler.jsonc`, `src/` e `public/` sono gli stessi file per entrambe.

Le due versioni hanno dati separati: chi attiva le notifiche o crea un archivio su un indirizzo non li ritrova sull'altro.

| File | A cosa serve |
|---|---|
| `server.mjs` | Avvio, controllo ogni ora al minuto 5, copia giornaliera dei dati |
| `app.mjs` | Collega `src/worker.js` a un server HTTP, con limiti e intestazioni di sicurezza |
| `kv.mjs` | Stesse funzioni di Cloudflare KV, su un file SQLite |
| `safe-fetch.mjs` | Impedisce all'app di raggiungere la rete interna del server |
| `guard.mjs` | Controlla iscrizioni alle notifiche e link dei calendari |
| `import-worker.mjs` | Legge le pagine dei tornei a parte, con un tempo massimo |

- **Test:** `npm test` da questa cartella (Node 24, nessuna libreria da installare).
- **Prova in locale:** `npm start`, poi http://localhost:8080
- **Server:** `bash /opt/calendario/vps/aggiorna.sh`
- **Dati e copie:** `/opt/calendario-dati` (copie degli ultimi 14 giorni in `backup/`)

Se `src/` inizia a usare un nuovo servizio di Cloudflare, o la pagina carica qualcosa da un nuovo sito esterno, va aggiunto anche in `app.mjs`.
