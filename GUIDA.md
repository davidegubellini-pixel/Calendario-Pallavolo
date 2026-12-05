# Calendario Pallavolo: come pubblicare l'app

Tempo: circa 30 minuti, da fare **una volta sola dal computer**. Dopo, l'app si usa solo dal telefono.
Costo: **zero**. Servono due account gratuiti: GitHub (dove salvi il codice) e Cloudflare (che fa girare l'app).

---

## 1. Metti il codice su GitHub

1. Vai su **github.com** e crea un account gratuito (Sign up).
2. In alto a destra tocca **+** e poi **New repository**.
3. Come nome scrivi `calendario-pallavolo`, lascia **Public** e tocca **Create repository**.
4. Nella pagina che si apre, tocca il link **uploading an existing file**.
5. Estrai lo zip che ti ho mandato. Trascina nella pagina **il contenuto** della cartella: le cartelle `public` e `src` e i file `wrangler.jsonc` e `GUIDA.md`.
   Le cartelle vanno trascinate intere, non i file uno per uno. Usa Chrome o Edge.
6. In fondo tocca **Commit changes**.

## 2. Crea il "magazzino dati" su Cloudflare

1. Vai su **dash.cloudflare.com** e crea un account gratuito.
2. Nel menu a sinistra apri **Storage & Databases → Workers KV** (oppure cerca "KV").
3. Tocca **Create** (o *Create namespace*), come nome scrivi `pallavolo` e conferma.
4. Nella lista compare `pallavolo` con un **ID**, cioè una lunga sequenza di lettere e numeri. **Copialo.**

## 3. Incolla l'ID nel codice

1. Torna su GitHub, nel tuo repository, e apri il file `wrangler.jsonc`.
2. Tocca la **matita** ✏️ (Edit).
3. Sostituisci `INCOLLA_QUI_ID_KV` con l'ID che hai copiato e lascia le virgolette.
4. Tocca **Commit changes**.

## 4. Pubblica l'app con Cloudflare

1. Su Cloudflare apri **Workers & Pages** (detto anche *Compute*) e tocca **Create**.
2. Scegli **Import a repository** (o *Connect to Git*) e collega il tuo account GitHub.
3. Seleziona il repository `calendario-pallavolo`.
4. Lascia le impostazioni proposte. Il comando di pubblicazione deve essere `npx wrangler deploy`. Poi tocca **Deploy**.
5. Dopo uno o due minuti ottieni un indirizzo simile a
   **https://calendario-pallavolo.TUONOME.workers.dev**. È l'indirizzo della tua app.

D'ora in poi, ogni modifica fatta su GitHub viene ripubblicata da sola.

## 5. Installala sul telefono

**Android (Chrome)**: apri l'indirizzo e tocca **Installa** oppure menu ⋮ → **Aggiungi a schermata Home**.

**iPhone (Safari)**: apri l'indirizzo, tocca il tasto Condividi ⬆️ e poi **Aggiungi alla schermata Home**.
Dopo, apri l'app **dall'icona**: solo così l'iPhone permette le notifiche (serve iOS 16.4 o successivo).

## 6. Prime impostazioni (dal telefono)

- I 4 campionati di Pallavolo Ozzano 2026/27 sono già impostati.
- Il pulsante 🎨 in alto cambia il tema: Classico, Manga o Notte. Puoi sceglierlo anche in Impostazioni → Tema.
- In Impostazioni → Immagine della home scegli il disegno da mostrare, oppure «La tua foto» per usare una foto dal telefono.
- **Impostazioni → Notifiche**: scegli 3 giorni prima, 1 giorno prima e il giorno stesso, poi l'ora. Tocca **Attiva notifiche** e poi **Invia una prova**.
- **Impostazioni → Google Calendar**: tocca **Aggiungi a Google Calendar** per collegare il calendario che si aggiorna da solo.
  Per avere i promemoria anche da Google: apri Google Calendar dal computer, vai su Impostazioni, scegli il calendario «Pallavolo Ozzano» e imposta le *Notifiche evento predefinite*.
- Per condividerla con gli altri genitori, usa **Condividi l'app**. Ognuno sceglie i propri campionati e la propria squadra.

## Nuova stagione

In **Impostazioni** tocca **+ Aggiungi campionato** e scegli dall'elenco del sito FIPAV, oppure incolla il link della pagina calendario. Poi rimuovi i campionati vecchi.

## Se qualcosa non va

- **Nessuna partita**: apri nel browser
  `https://TUO-INDIRIZZO.workers.dev/api/debug?id=94702&s=2450&c=70&p=17192`
  e mandami il testo che compare. Probabilmente la FIPAV ha cambiato la pagina e il lettore va aggiornato.
- **Le notifiche non arrivano**: controlla che siano permesse nelle impostazioni del telefono per l'app. Su iPhone l'app va aperta dall'icona sulla schermata Home.
- Il sito FIPAV viene controllato una volta ogni ora. I promemoria partono all'ora che hai scelto, oppure qualche ora prima per le partite del mattino.
