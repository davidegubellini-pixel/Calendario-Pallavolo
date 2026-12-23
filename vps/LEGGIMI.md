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
| `auto/` | Deploy automatico sul server |
| `import-worker.mjs` | Legge le pagine dei tornei a parte, con un tempo massimo |

- **Prova in locale:** `npm start`, poi http://localhost:8080 (Node 24, nessuna libreria da installare)
- **Dati e copie:** `/opt/calendario-dati` (copie degli ultimi 14 giorni in `backup/`)

## Test

| Comando, da questa cartella | Cosa prova |
|---|---|
| `npm test` | Lettura FIPAV, tornei, promemoria, archivio, sicurezza. Copertura minima: 95% delle righe |
| `npm ci` e `npm run test:browser` | Le schermate su telefono e computer, con il Chrome installato |
| `bash test/deploy.test.sh` | Il deploy automatico, con un Docker finto |

GitHub li esegue a ogni modifica del ramo `vps-parallelo`.

## Deploy automatico

Ogni 5 minuti il server guarda se è cambiato `main` (l'app) o `vps-parallelo` (questa cartella). Se sì:
1. unisce i due rami in una cartella di lavoro, senza scrivere nulla su GitHub;
2. esegue i test di logica: se falliscono non pubblica;
3. avvia la nuova versione e controlla che risponda: se non risponde rimette quella di prima;
4. in caso di problemi manda un'email all'amministratore.

**Per chi modifica l'app:** si lavora su `main` come sempre. Cloudflare pubblica come prima; il server segue da solo.

Sul server, come root:

| Comando | Effetto |
|---|---|
| `/opt/calendario-auto/deploy.sh stato` | Versione online ed eventuale versione scartata |
| `/opt/calendario-auto/deploy.sh ora` | Controlla e pubblica subito |
| `/opt/calendario-auto/deploy.sh indietro` | Torna alla versione precedente e mette in pausa |
| `/opt/calendario-auto/deploy.sh pausa` / `riprendi` | Ferma o riattiva |

La versione online si legge anche da fuori: https://calendario.bordocampo-ai.it/healthz (`main` + `vps-parallelo`).

Registro: `/var/log/calendario-deploy.log`.

`deploy.sh`, `Dockerfile` e `compose.yml` in uso sono copie in `/opt/calendario-auto`: per motivi di sicurezza una modifica su GitHub non li cambia. Per aggiornarli: `git -C /opt/calendario pull --ff-only && bash /opt/calendario/vps/auto/installa.sh`

Se `src/` inizia a usare un nuovo servizio di Cloudflare, o la pagina carica qualcosa da un nuovo sito esterno, va aggiunto anche in `app.mjs`.
