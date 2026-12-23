// Barra in basso: icone disegnate, scheda attiva colorata, pallone che rotola al tocco.
import { test, expect, tab } from "./common.mjs";

test("quattro icone, si colora solo la scheda aperta", async ({ page }) => {
  await expect(page.locator(".tabs svg")).toHaveCount(4);
  const filled = () => page.locator(".tabs .fill").evaluateAll((l) => l.map((e) => getComputedStyle(e).fill !== "none"));
  expect(await filled()).toEqual([true, false, false, false, false]);
  await tab(page, "set"); expect(await filled()).toEqual([false, false, false, true, true]);
});
test("il pallone rotola a ogni tocco su Partite, fermo per chi riduce le animazioni", async ({ page }) => {
  const spin = page.locator(".tab-ball .spin"), name = () => spin.evaluate((e) => getComputedStyle(e).animationName);
  expect(await name()).toBe("none"); // all'apertura resta fermo
  await spin.evaluate((e) => { window.giri = 0; e.addEventListener("animationstart", () => window.giri++); });
  for (const n of [1, 2]) { await tab(page, "list"); await expect.poll(() => page.evaluate(() => window.giri)).toBe(n); }
  await page.emulateMedia({ reducedMotion: "reduce" }); expect(await name()).toBe("none");
});
