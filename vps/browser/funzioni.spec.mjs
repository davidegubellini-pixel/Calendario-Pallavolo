// Notifiche, dintorni, tornei da file, campionati, foto e pulsanti vari.
import { test, expect, tab, toast, follow } from "./common.mjs";

// Il servizio di notifica vero non c'è nei test: il telefono finto ricorda l'iscrizione come farebbe Chrome.
const fakePush = (page, permission = "granted") => page.addInitScript(([permission, id]) => {
  const keys = { p256dh: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
  const endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
  const sub = () => ({ endpoint, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => { localStorage.removeItem("finta"); return true; } });
  PushManager.prototype.getSubscription = async () => (localStorage.getItem("finta") ? sub() : null);
  PushManager.prototype.subscribe = async (o) => { if (o.applicationServerKey.length !== 65) throw new Error("chiave sbagliata"); localStorage.setItem("finta", "1"); return sub(); };
  Notification.requestPermission = async () => permission;
}, [permission, Math.random().toString(36).slice(2)]);
const endpoint = (page) => page.evaluate(async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.endpoint);
const saved = (page, ep) => page.request.post("/api/test", { data: { endpoint: ep } }).then((r) => r.status());

test("notifiche: attivare, cambiare le scelte, provare e disattivare", async ({ page }) => {
  await fakePush(page); await page.reload(); await tab(page, "set");
  await page.locator("#notifOn").click(); await toast(page, "Notifiche attivate 🎉");
  await expect(page.locator("#notifHint")).toContainText("attive su questo telefono"); await expect(page.locator("#notifOn")).toBeHidden();
  const ep = await endpoint(page); expect(await saved(page, ep)).toBe(200);
  await page.locator("#notifTest").click(); await toast(page, "Notifica di prova inviata");
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/subscribe"));
  await page.locator(".rem[value='3']").uncheck(); const { prefs } = (await sent).postDataJSON();
  expect(prefs.reminders).toEqual([1, 0]); expect(prefs.refs).toHaveLength(4);
  await page.locator("#hour").selectOption("18"); await page.locator("#changes").uncheck();
  await page.reload(); await tab(page, "set");
  await expect(page.locator("#hour")).toHaveValue("18"); await expect(page.locator("#changes")).not.toBeChecked(); await expect(page.locator(".rem[value='3']")).not.toBeChecked();
  await page.locator("#notifOff").click(); await toast(page, "Notifiche disattivate"); await expect(page.locator("#notifOn")).toBeVisible();
  expect(await saved(page, ep)).toBe(404);
});
test("notifiche: spente mentre le scelte si stanno ancora salvando, restano spente", async ({ page }) => {
  await fakePush(page); await page.reload(); await tab(page, "set"); await page.locator("#notifOn").click(); await toast(page, "Notifiche attivate 🎉"); const ep = await endpoint(page);
  let go; const slow = new Promise((r) => { go = r; }); await page.route("**/api/subscribe", async (r) => { await slow; await r.continue(); });
  const sent = page.waitForRequest("**/api/subscribe"); await page.locator("#hour").selectOption("18"); await sent; await page.locator("#notifOff").click(); go();
  await toast(page, "Notifiche disattivate"); await page.unrouteAll({ behavior: "wait" }); expect(await saved(page, ep)).toBe(404);
});
test("campionati: elenco lento, intanto si cambia pannello", async ({ page }) => {
  await tab(page, "set"); let go; const slow = new Promise((r) => { go = r; }); await page.route("**/api/campionati?**", async (r) => { await slow; await r.fulfill({ status: 502, json: { error: "lento" } }); });
  await page.locator("#addRef").click(); await page.locator("#pasteLink").fill("https://bologna.federvolley.it/x.aspx?CampionatoId=93904&StagioneId=2450&ComitatoId=70&PId=17192"); await page.locator("#useLink").click();
  await expect(page.locator("#teamList .opt").first()).toBeVisible(); const end = page.waitForResponse("**/api/campionati?**"); go(); await end; await expect(page.locator("#teamList .opt").first()).toBeVisible(); // nessun errore nella pagina: lo controlla common.mjs
});
test("notifiche: permesso negato, o iscrizione persa dal telefono", async ({ page }) => {
  await fakePush(page, "denied"); await page.reload(); await tab(page, "set");
  await page.locator("#notifOn").click(); await toast(page, "Permesso notifiche non concesso"); await expect(page.locator("#notifOn")).toBeVisible();
  await follow(page, "93903", "Trofeo Cavicchi", { notif: true }); await tab(page, "set");
  await expect(page.locator("#notifOn")).toBeVisible(); // il telefono non ha più l'iscrizione: si può riattivare
});

const NODES = [["Pizzeria Da Test", { amenity: "restaurant", cuisine: "pizza", "addr:street": "Via Prova", "addr:housenumber": "1", opening_hours: "Mo-Fr 19:00-23:00; Su off", phone: "+39 051 1", website: "pizzeria.test" }, 0.001], ["Bar <b>Sport", { amenity: "bar" }, 0.04]].map(([name, t, d]) => ({ lat: 44.44 + d, lon: 11.47, tags: { name, ...t } }));
test("nei dintorni: se il server non trova nulla ci pensa il telefono", async ({ page, context, errors }) => {
  await context.route("https://nominatim.openstreetmap.org/**", (r) => r.fulfill({ json: [{ lat: "44.44", lon: "11.47" }] }));
  await context.route(/overpass/, (r) => (r.request().url().includes("overpass-api.de") ? r.fulfill({ status: 504, body: "<html>" }) : r.fulfill({ json: { elements: NODES } })));
  await page.locator("#next [data-poi]").click(); const poi = page.locator("#poiBody .poi");
  await expect(poi).toHaveCount(2); await expect(poi.first()).toContainText("Pizzeria Da Test"); await expect(poi.first()).toContainText("110 m · 2 min a piedi");
  await expect(poi.first()).toContainText("Lun-Ven 19:00-23:00 · Dom chiuso"); await expect(poi.last()).toContainText("Bar <b>Sport"); await expect(poi.last()).toContainText("min in auto");
  await expect(poi.first().getByRole("link", { name: "Portami" })).toHaveAttribute("href", /destination=44\.441,11\.47/); await expect(poi.first().getByRole("link", { name: "Sito" })).toHaveAttribute("href", "https://pizzeria.test");
  await page.locator("[data-pk=bar]").click(); await expect(poi).toHaveCount(1); await page.locator("[data-pk='']").click(); await expect(poi).toHaveCount(2);
  errors.length = 0; // la prima risposta del server è un errore voluto
});
test("nei dintorni: raggio, tipi di locale e servizio fermo", async ({ page, context, errors }) => {
  await tab(page, "set"); await page.locator("#poiR").selectOption("3000"); await toast(page, "Raggio: 3,0 km");
  const cats = page.locator("#poiCats input"); for (let i = 1; i < 10; i++) await cats.nth(i).uncheck();
  await cats.first().click(); await toast(page, "Scegli almeno un tipo di locale"); await expect(cats.first()).toBeChecked();
  let url; await context.route("**/api/poi?**", (r) => { url = r.request().url(); return r.fulfill({ json: { lat: 44.44, lon: 11.47, r: 3000, items: [{ n: "Il Bar", k: "bar", lat: 44.44, lon: 11.47, d: 50 }] } }); });
  await tab(page, "list"); await page.locator("#next [data-poi]").click();
  await expect(page.locator("#poiBody")).toContainText("Nessun locale trovato entro 3,0 km"); expect(url).toContain("r=3000");
  await page.locator("#sheet .icon-btn").click(); await page.reload();
  await context.unroute("**/api/poi?**"); await context.route("**/api/poi?**", (r) => r.abort());
  await page.locator("#next [data-poi]").click(); await expect(page.locator("#poiBody")).toContainText("non raggiungibile");
  await expect(page.locator("#poiBody a")).toHaveAttribute("href", /google\.com\/maps\/search/); errors.length = 0;
});

const soon = (n) => { const d = new Date(Date.now() + n * 864e5), p = (x) => String(x).padStart(2, "0"); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`; };
async function file(page, name, buffer) {
  const ch = page.waitForEvent("filechooser"); await page.locator("#tImpFile").click();
  await (await ch).setFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(buffer) });
}
const ROWS = () => [["Data", "Ora", "Casa", "Ospite", "Palestra"], [soon(5), "09:00", "Pallavolo Ozzano", "SSV Bozen", "PalaTest"], [soon(5), "10:00", "Jesolo", "Montichiari", "PalaTest"]];
test("torneo da file CSV: anteprima, modifica ed eliminazione", async ({ page }) => {
  page.on("dialog", (d) => d.accept()); await tab(page, "set");
  await file(page, "Coppa Natale.csv", ROWS().map((r) => r.join(";")).join("\n"));
  await expect(page.locator("#tpPrev")).toContainText("Trovate 2 partite"); await expect(page.locator("#tpName")).toHaveValue("Coppa Natale"); await expect(page.locator("#tpTeam")).toHaveValue("Pallavolo Ozzano");
  await page.locator("#tpTeam").selectOption(""); await expect(page.locator("#tpPrev .tp-row")).toHaveCount(2); await page.locator("#tpTeam").selectOption("Pallavolo Ozzano");
  await page.locator(".tp-c").nth(3).click(); await page.locator("#tpCity").fill("Vicenza"); await page.locator(".tp-ven summary").click(); await page.locator("[data-ven='0']").fill("Via Roma 1, Vicenza");
  await page.locator("#tpSave").click(); await toast(page, "Torneo aggiunto al calendario 🏆");
  await tab(page, "list"); await expect(page.locator("#list .match", { hasText: "SSV Bozen" })).toContainText("Via Roma 1, Vicenza");
  await tab(page, "set"); await page.locator("[data-tedit]").click(); await page.locator("#tpName").fill("Coppa Epifania"); await page.locator("#tpSave").click(); await expect(page.locator("#toursList")).toContainText("Coppa Epifania");
  await page.locator("[data-tedit]").click(); await page.locator("#tpDel").click(); await toast(page, "Torneo eliminato"); await expect(page.locator("#toursList .tour-item")).toHaveCount(0);
});
test("torneo da Excel e da PDF, file senza partite e formato sconosciuto", async ({ page, context }) => {
  // le due librerie arrivano da internet: qui le sostituisce una versione finta con lo stesso modo d'uso
  await context.route("https://cdn.jsdelivr.net/**", (r) => r.fulfill({ contentType: "text/javascript", body: r.request().url().includes("xlsx")
    ? `window.XLSX={read:()=>({SheetNames:["Under 14","Vuoto"],Sheets:{"Under 14":${JSON.stringify(ROWS())},Vuoto:[]}}),utils:{sheet_to_json:(s)=>s}}`
    : `window.pdfjsLib={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>({getTextContent:async()=>({items:${JSON.stringify(ROWS().slice(1).flatMap((r, y) => r.flatMap((s, x) => [{ str: s.slice(0, 5), width: 20, transform: [1, 0, 0, 1, x * 120, 700 - y * 20] }, { str: s.slice(5), width: 40, transform: [1, 0, 0, 1, x * 120 + 20, 700 - y * 20] }]).filter((i) => i.str)))}})})})})}` }));
  await tab(page, "set"); const close = () => page.locator("#sheet .icon-btn").click();
  for (const f of ["torneo.xlsx", "torneo.pdf"]) { await file(page, f, "x"); await expect(page.locator("#tpPrev"), f).toContainText("Trovate 2 partite"); await expect(page.locator("#tpTeam")).toHaveValue("Pallavolo Ozzano"); await close(); }
  await file(page, "note.txt", "Ciao a tutti\nci vediamo in palestra"); await expect(page.locator("#sheetBody")).toContainText("non ho trovato partite"); await close();
  await file(page, "foto.png", "x"); await expect(page.locator("#sheetBody")).toContainText("Formato non supportato");
});
test("evento a mano: campi obbligatori, più giorni, modifica ed eliminazione", async ({ page }) => {
  page.on("dialog", (d) => d.accept()); await tab(page, "set"); await page.locator("#tManual").click(); await page.locator("#mnSave").click(); await toast(page, "Servono almeno nome e data");
  const iso = (n) => soon(n).split("/").reverse().join("-");
  await page.locator("#mnName").fill("Ritiro"); await page.locator("#mnDate").fill(iso(4)); await page.locator("#mnEnd").fill(iso(6)); await page.locator("#mnVenue").fill("PalaMonti"); await page.locator("#mnAddr").fill("Via Alta 2"); await page.locator("#mnSave").click();
  await tab(page, "list"); const card = page.locator("#list .match", { hasText: "Ritiro" }); await expect(card).toContainText("fino a"); await expect(card).toContainText("Via Alta 2");
  await tab(page, "set"); await page.locator("[data-tedit]").click(); await expect(page.locator("#mnVenue")).toHaveValue("PalaMonti"); await page.locator("#mnDel").click(); await expect(page.locator("#toursList .tour-item")).toHaveCount(0);
});
test("campionati: modifica, tutte le squadre, link incollato e rimozione", async ({ page }) => {
  page.on("dialog", (d) => d.accept()); await tab(page, "set"); await page.locator("[data-edit='0']").click();
  await expect(page.locator("#teamList .opt")).toHaveCount(4); await page.locator("#teamList .opt", { hasText: "Masi" }).click(); await expect(page.locator("#fTeam")).toHaveValue("Masi Volley");
  await page.locator("#fAll").click(); await expect(page.locator("#fTeam")).toHaveValue(""); await page.locator("#fTeam").fill("PV"); await expect(page.locator("#teamList .opt.on")).toHaveCount(1);
  await page.locator("#fName").fill("La mia U13"); await page.locator(".sw").nth(5).click(); await page.locator("#fSave").click();
  await expect(page.locator("#refs .ref").first()).toContainText("La mia U13"); await expect(page.locator("#refs .ref").first()).toContainText("Squadra: PV");
  // rete lenta: i pulsanti rispondono anche prima dell'elenco delle squadre
  let go; const slow = new Promise((r) => { go = r; }); await page.route("**/api/campionato?**", async (r) => { await slow; await r.continue(); });
  await page.locator("[data-edit='0']").click(); await page.locator("#fDel").click(); await expect(page.locator("#refs .ref")).toHaveCount(3);
  go(); await page.unrouteAll({ behavior: "wait" });
  await page.locator("#addRef").click(); await page.locator("#useLink").click(); await toast(page, "Link non valido: deve contenere campionatoId");
  const link = async (id) => { await page.locator("#pasteLink").fill(`https://bologna.federvolley.it/x.aspx?CampionatoId=${id}&StagioneId=2450&ComitatoId=70&PId=17192`); await page.locator("#useLink").click(); await expect(page.locator("#teamList .opt").first()).toBeVisible(); await page.locator("#fSave").click(); };
  await link("93134"); await toast(page, "Campionato già presente"); await page.locator("#sheet .icon-btn").click();
  await page.locator("#addRef").click(); await link("93904"); await expect(page.locator("#refs .ref")).toHaveCount(4);
});
test("diretta: il pulsante compare solo il giorno della partita", async ({ page }) => {
  await tab(page, "set"); await page.locator("#liveTest").click(); await toast(page, "Inserisci prima il link");
  await page.locator("#liveUrl").fill("http://"); await page.locator("#liveUrl").blur(); await toast(page, "Link non valido");
  await page.locator("#liveUrl").fill("www.example.com/live"); await page.locator("#liveUrl").blur(); await toast(page, "Link della diretta salvato");
  const pop = page.waitForEvent("popup"); await page.locator("#liveTest").click(); await (await pop).close();
  await tab(page, "list"); await expect(page.locator(".btn.live")).toHaveCount(0);
  await follow(page, "93905", "Oggi", { live: "https://www.example.com/live" });
  await expect(page.locator("#next .count")).toHaveText("Oggi!"); await expect(page.locator("#next .btn.live")).toHaveAttribute("href", "https://www.example.com/live");
});
test("foto personale, tema, titolo e mese precedente", async ({ page }) => {
  page.on("dialog", (d) => d.accept()); await tab(page, "set");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.locator("#photoInput").setInputFiles([{ name: "a.png", mimeType: "image/png", buffer: png }, { name: "rotta.png", mimeType: "image/png", buffer: Buffer.from("x") }]);
  await toast(page, "Foto aggiunta"); await page.reload(); await expect(page.locator("#next .photo img")).toBeVisible();
  await tab(page, "set"); await page.locator("[data-del]").click(); await toast(page, "Foto eliminata"); await expect(page.locator("#next .photo")).toHaveCount(0);
  await page.locator("[data-art=casuale]").click(); await toast(page, "Immagine a sorpresa a ogni apertura");
  const ch = page.waitForEvent("filechooser"); await page.locator("[data-art=add]").click(); await ch;
  await page.locator("#themeBtn").click(); await toast(page, "Tema: Tech");
  await page.locator("#appTitle").fill("Forza Ozzano"); await page.locator("#appTitle").blur(); await expect(page.locator("#title")).toHaveText("Forza Ozzano");
  await tab(page, "cal"); const name = await page.locator("#monthName").textContent(); await page.locator("#nextM").click(); await page.locator("#prevM").click(); await expect(page.locator("#monthName")).toHaveText(name);
});
test("aggiorna, copia, condividi, installa e apertura da una notifica", async ({ page }) => {
  await page.addInitScript(() => { window.fatto = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { fatto.push(t); } } }); navigator.share = async (d) => { fatto.push(d.url); }; });
  await page.reload(); await page.locator("#refresh").click(); await expect(page.locator("#toast")).toHaveText(/Calendario aggiornato/);
  await tab(page, "set"); await page.locator("#copyIcs").click(); await toast(page, "Link copiato"); await page.locator("#share").click();
  await expect.poll(() => page.evaluate(() => fatto)).toEqual([expect.stringMatching(/^http:\/\/localhost:8099\/cal\/.+\.ics$/), "http://localhost:8099"]);
  await page.evaluate(() => { const e = new Event("beforeinstallprompt"); e.prompt = () => fatto.push("installa"); e.userChoice = Promise.resolve({}); dispatchEvent(e); });
  await page.locator("#installBtn").click(); await expect(page.locator("#installBtn")).toBeHidden(); expect(await page.evaluate(() => fatto.at(-1))).toBe("installa");
  await page.goto("/?gara=94702-4"); await expect(page.locator("#list #g-94702-4")).toHaveClass(/flash/);
});
