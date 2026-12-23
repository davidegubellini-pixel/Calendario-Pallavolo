// Amichevoli e tornei della società nell'app: compaiono da soli, si scelgono, restano senza rete.
import { test, expect, tab } from "./common.mjs";

const day = (n) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(Date.now() + n * 864e5), O = "PALLAVOLO OZZANO";
const m = (gara, team, d, away, o = {}) => ({ gara, team, date: day(d), time: "09:00", home: O, away, venue: "PalaAltair", address: "Via Roma 1, Vicenza", competition: "", ...o });
const CLUB = {
  base: "https://bologna.federvolley.it",
  teams: [{ id: "t14", name: "Under 14", championships: [{ id: "93134", team: O }] }, { id: "t16", name: "Under 16", championships: [{ id: "94000", team: O }] }, { id: "mini", name: "Minivolley", championships: [] }],
  matches: [m("a1", "t14", 1, "Jesolo", { competition: "Torneo Torri" }), m("a2", "t14", 6, "Volley <b>Zola"), m("a3", "t16", 7, "Montichiari"), m("a4", "mini", 8, "Castenaso", { home: "Minivolley" })],
};
const card = (page, text) => page.locator("#list .match", { hasText: text });
test.beforeEach(async ({ page, context }) => { await context.route("**/api/club", (r) => r.fulfill({ json: CLUB })); await page.reload(); await expect(card(page, "Jesolo")).toBeVisible(); });

test("torneo e amichevole della squadra seguita, senza importare nulla", async ({ page }) => {
  await expect(page.locator("#next .teams")).toContainText("Jesolo"); // è la prossima
  await expect(card(page, "Jesolo")).toContainText("TORNEO"); await expect(card(page, "Jesolo")).toContainText("Torneo Torri"); await expect(card(page, "Jesolo")).toContainText("ore 09:00 · U14"); await expect(card(page, "Jesolo")).toContainText("Via Roma 1, Vicenza");
  await expect(card(page, "<b>Zola")).toContainText("AMICHEVOLE"); await expect(card(page, "Montichiari")).toHaveCount(0); await expect(card(page, "Castenaso")).toBeVisible();
  // segue il filtro del campionato; la squadra senza campionato ha il suo
  await page.locator("#chips .chip", { hasText: "U14" }).click(); await expect(card(page, "Jesolo")).toHaveCount(0); await expect(card(page, "Castenaso")).toBeVisible();
  await page.locator("#chips .chip", { hasText: "Minivolley" }).click(); await expect(card(page, "Castenaso")).toHaveCount(0);
  await page.goto("/?gara=bc-a1"); await expect(page.locator("#list #g-bc-a1")).toHaveClass(/flash/);
});
test("impostazioni: aggiungere e togliere squadre, anche nel link del calendario", async ({ page }) => {
  await tab(page, "set"); const box = (n) => page.locator("#clubTeams label", { hasText: n }).locator("input");
  await expect(box("Under 14")).toBeChecked(); await expect(box("Under 16")).not.toBeChecked(); await expect(box("Minivolley")).toBeChecked();
  await box("Under 16").check(); await box("Under 14").uncheck(); await page.reload(); await expect(card(page, "Montichiari")).toBeVisible(); await expect(card(page, "Jesolo")).toHaveCount(0);
  await tab(page, "set"); await expect(box("Under 16")).toBeChecked(); await expect(box("Under 14")).not.toBeChecked();
  const url = await page.locator("#ical").getAttribute("href"), cfg = JSON.parse(Buffer.from(url.match(/cal\/([\w-]+)/)[1], "base64url")); expect(cfg.club).toEqual({ t16: true, t14: false });
});
test("torneo già importato a mano: la partita non si raddoppia", async ({ page }) => {
  await page.evaluate(([date]) => { const s = JSON.parse(localStorage.getItem("pv-settings")) || {}; s.tours = [{ id: "x", name: "Torri", color: "#E05297", team: "OZZANO", matches: [{ date, time: "09:00", home: "OZZANO", away: "JESOLO VOLLEY", venue: "" }], groups: {}, teams: [] }]; s.refs ??= [{ b: "https://bologna.federvolley.it", id: "93134", s: "2450", c: "70", p: "17192", t: "Ozzano", n: "Under 14", sh: "U14", color: "#14A3A3" }]; localStorage.setItem("pv-settings", JSON.stringify(s)); }, [day(1)]);
  await page.reload(); await expect(card(page, "JESOLO")).toHaveCount(1); await expect(card(page, "JESOLO")).toContainText("Torri"); await expect(card(page, "<b>Zola")).toBeVisible();
});
test("Bordocampo fermo o telefono senza rete: resta l'ultima copia", async ({ page, context, errors }) => {
  await context.unroute("**/api/club"); await context.route("**/api/club", (r) => r.fulfill({ status: 502, body: "" })); await page.reload();
  await expect(card(page, "Jesolo")).toBeVisible(); errors.length = 0;
});
test("senza società la sezione non compare", async ({ page, context }) => {
  await context.unroute("**/api/club"); await page.reload(); await expect(card(page, "Jesolo")).toHaveCount(0); await tab(page, "set"); await expect(page.locator("#clubBox")).toBeHidden();
});
