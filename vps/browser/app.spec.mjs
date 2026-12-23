import { test, expect } from "@playwright/test";

let errors;
test.beforeEach(async ({ page, context }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await context.route((u) => u.hostname !== "localhost", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await page.goto("/");
  await expect(page.locator("#next .teams")).toContainText("Pallavolo Ozzano");
});
test.afterEach(() => { expect(errors).toEqual([]); });
const tab = (page, v) => page.locator(`.tabs [data-view=${v}]`).click();

test("elenco: prossima partita e filtri", async ({ page }) => {
  await expect(page.locator("#next .count")).toHaveText(/Tra \d+ giorni/);
  const list = page.locator("#list .match");
  await expect(list).toHaveCount(8); // 2 in programma × 4 campionati
  await page.getByText("Mostra anche le partite giocate").click(); await expect(list).toHaveCount(16);
  await page.getByText("Mostra anche le partite delle altre squadre").click(); await expect(list).toHaveCount(24);
  await page.locator("#chips .chip").first().click(); await expect(list).toHaveCount(18);
  await expect(page.locator("#list .res").first()).toHaveText("3-0");
  await expect(page.locator("#next a", { hasText: "Portami in palestra" })).toHaveAttribute("href", /google\.com\/maps/);
});
test("calendario: il giorno si sceglie e si toglie", async ({ page }) => {
  await tab(page, "cal");
  const day = page.locator("#grid .day.has").last(), all = await page.locator("#dayList .match").count();
  await day.click(); await expect(page.locator("#dayList .month")).toHaveText("Partite del giorno");
  await page.locator("#grid .day.sel").click(); await expect(page.locator("#dayList .match")).toHaveCount(all);
  const name = await page.locator("#monthName").textContent();
  await page.locator("#nextM").click(); await expect(page.locator("#monthName")).not.toHaveText(name);
});
test("classifiche: squadra avversaria, ritorno e totale", async ({ page }) => {
  await tab(page, "rank");
  const rank = page.locator(".rank tbody tr"); await expect(rank).toHaveCount(4);
  await expect(page.locator(".rank tr.me .tm")).toHaveText("Pallavolo Ozzano");
  await rank.filter({ hasText: "Idea Volley" }).click(); await expect(page.locator(".viewing")).toContainText("Idea Volley");
  await page.locator("[data-back]").click(); await expect(page.locator(".viewing")).toHaveCount(0);
  await expect(page.getByText("Proiezione fine campionato")).toBeVisible();
  await page.getByRole("button", { name: "Totale stagione" }).click(); await expect(page.locator(".kpis b").first()).toHaveText("8");
});
const follow = (page, id, n) => page.evaluate(([id, n]) => localStorage.setItem("pv-settings", JSON.stringify({ refs: [{ b: "https://bologna.federvolley.it", s: "2450", c: "70", p: "17192", id, t: "Ozzano", n, sh: "Cavicchi", color: "#14A3A3" }] })), [id, n]);
test("fasi finali: la finale arriva da sola, podio e conto dei giorni", async ({ page }) => {
  await expect(page.locator("#next .count")).toHaveText("Tra 3 giorni");
  await follow(page, "93903", "Trofeo Cavicchi"); await page.reload();
  await expect(page.locator("#next .teams")).toContainText("Castenaso Volley"); await expect(page.locator("#next .count")).toHaveText("Domani");
  await expect(page.locator("#list .match")).toHaveCount(1); await expect(page.locator("#list .match")).toContainText("Finale 1°–2° posto");
  await tab(page, "rank");
  await expect(page.locator(".rank tr.first .tm")).toHaveText("Pallavolo Ozzano"); await expect(page.locator(".rank [role=img]")).toHaveCount(3);
  await expect(page.locator(".final .tg")).toHaveCount(2); await expect(page.locator(".final .place")).toHaveCount(0);
  await expect(page.locator(".proj")).toHaveCount(0); await expect(page.locator(".kpis b").first()).toHaveText("3");
  await follow(page, "93904", "Trofeo Cavicchi"); await page.reload(); await tab(page, "rank");
  await expect(page.locator(".final .place")).toContainText("2° posto");
});
test("impostazioni: tema, campionato nuovo e calendario da abbonare", async ({ page }) => {
  await tab(page, "set");
  await page.locator("[data-theme-opt=notte]").click();
  await page.locator("#addRef").click(); await page.locator("#campSearch").fill("femminile girone a");
  await page.locator("#campList .opt").first().click();
  await expect(page.locator("#teamList .opt")).toHaveCount(4); await page.locator("#fSave").click();
  await expect(page.locator("#refs .ref")).toHaveCount(5);
  const url = new URL((await page.locator("#ical").getAttribute("href")).replace(/^webcal:/, "http:"));
  const ics = await page.request.get(url.pathname); expect(await ics.text()).toContain("BEGIN:VEVENT");
  await page.reload(); await expect(page.locator("html")).toHaveAttribute("data-theme", "notte");
  await expect(page.locator("#chips .chip")).toHaveCount(5);
});
test("torneo da link ed evento a mano", async ({ page }) => {
  await tab(page, "set");
  await page.locator("#tImpLink").click(); await page.locator("#tlUrl").fill("http://torneo.test:8098/"); await page.locator("#tlGo").click();
  await expect(page.locator("#tpPrev")).toContainText("Trovate 2 partite"); await expect(page.locator("#tpTeam")).toHaveValue("PALLAVOLO OZZANO");
  await page.locator("#tpSave").click();
  await page.locator("#tManual").click(); await page.locator("#mnName").fill("Festa di fine anno");
  await page.locator("#mnDate").fill(await page.evaluate(() => new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10))); await page.locator("#mnSave").click();
  await expect(page.locator("#toursList .tour-item")).toHaveCount(2);
  await tab(page, "list"); await expect(page.locator("#list")).toContainText("SSV BOZEN"); await expect(page.locator("#list")).toContainText("Festa di fine anno");
});
test("senza rete le partite restano visibili", async ({ page, context }) => {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match("/app.js")) return true; return false; })).toBe(true);
  await context.setOffline(true); await page.reload();
  await expect(page.locator("#list .match")).toHaveCount(8);
  errors = []; // le richieste fallite senza rete sono attese
});
test("nessuna schermata esce dai bordi", async ({ page }) => {
  await expect(page.locator(".tabs button")).toHaveText([/Partite/, /Calendario/, /Classifiche/, /Impostazioni/]);
  for (const v of ["list", "cal", "rank", "set"]) {
    await tab(page, v); await expect(page.locator(`#view-${v}`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), v).toBeLessThanOrEqual(0);
  }
});
