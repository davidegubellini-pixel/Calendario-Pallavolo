// Turni successivi di un torneo: solo nel calendario, nei giorni in cui si potrebbe giocare.
import { nextRounds } from "../../src/bracket.js";
import { htmlToSequence, parseSequence } from "../../public/tour-core.js";
import { torneo } from "../test/fixtures/torneo.mjs";
import { test, expect, tab } from "./common.mjs";

const day = (n) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(Date.now() + n * 864e5), it = (n) => day(n).split("-").reverse().join("/");
const rounds = (from) => nextRounds(parseSequence(htmlToSequence(torneo([it(from), it(from + 1), it(from + 2)]))), "PALLAVOLO OZZANO").map((r) => ({ ...r, games: r.games.map((g) => ({ ...g, address: "Via Due 2" })) }));
const club = (from) => ({ base: "https://bologna.federvolley.it", matches: [], teams: [{ id: "t14", name: "Under 14", short: "U14", championships: [{ id: "93134", team: "PALLAVOLO OZZANO" }] }, { id: "t16", name: "Under 16", short: "U16", championships: [{ id: "94000", team: "PALLAVOLO OZZANO" }] }],
  next: [{ team: "t14", name: "Coppa <b>Prova", rounds: rounds(from) }, { team: "t16", name: "Altro torneo", rounds: rounds(from) }] });
const serve = async (page, context, from) => { await context.route("**/api/club", (r) => r.fulfill({ json: club(from) })); await page.reload(); };

test("nel calendario: il giorno ha il pallino tratteggiato e le gare possibili, una volta sola", async ({ page, context }) => {
  await serve(page, context, 0); await expect(page.locator("#next .teams")).not.toBeEmpty(); await expect(page.locator(".next-rounds")).toHaveCount(0); // non nelle partite
  await tab(page, "cal"); const d = day(2), now = day(0);
  for (let i = 0; i < 12 && !(await page.locator(`#grid [data-d="${d}"]`).count()); i++) await page.locator((await page.locator("#grid [data-d]").first().getAttribute("data-d")) > now ? "#prevM" : "#nextM").click();
  const cell = page.locator(`#grid [data-d="${d}"]`); await expect(cell.locator(".dot.other")).toHaveCount(1); await cell.click();
  const rows = page.locator("#dayList .nr"); await expect(rows).toHaveCount(2); await expect(rows.first()).toContainText("Finale 3°-4°"); await expect(rows.first()).toContainText("Se arriva 1ª e perde, oppure 2ª e perde");
  await expect(rows.first().locator("a")).toHaveAttribute("href", /Via%20Due%202/); await expect(rows.first()).toContainText("10:00");
  const box = page.locator("#dayList .next-rounds"); await expect(box).toHaveCount(1); await expect(box).toContainText("Coppa <b>Prova"); // non l'altro torneo: quella squadra non si segue
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tab(page, "list"); await page.locator("#chips .chip", { hasText: "U14" }).click(); await tab(page, "cal"); await expect(page.locator(".next-rounds")).toHaveCount(0); await expect(cell.locator(".dot.other")).toHaveCount(0);
});
test("torneo finito: non resta nulla", async ({ page, context }) => {
  await serve(page, context, -5); await tab(page, "cal"); const cell = page.locator(`#grid [data-d="${day(0)}"]`);
  for (let i = 0; i < 12 && !(await cell.count()); i++) await page.locator((await page.locator("#grid [data-d]").first().getAttribute("data-d")) > day(0) ? "#prevM" : "#nextM").click();
  await cell.click(); await expect(page.locator(".next-rounds")).toHaveCount(0); await expect(page.locator("#grid .dot.other")).toHaveCount(0);
});
