// Base comune delle prove: app aperta con dati finti, nessun errore in pagina, copertura del codice misurata.
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test as base, expect } from "@playwright/test";

export { expect };
export const COPERTURA = new URL("../.copertura/", import.meta.url);
export const tab = (page, v) => page.locator(`.tabs [data-view=${v}]`).click();
export const toast = (page, text) => expect(page.locator("#toast")).toHaveText(text);
export const REF = { b: "https://bologna.federvolley.it", s: "2450", c: "70", p: "17192", t: "Ozzano", sh: "Cavicchi", color: "#14A3A3" };
// segue un solo campionato e riapre l'app
export async function follow(page, id, n, extra = {}) {
  await page.evaluate((s) => localStorage.setItem("pv-settings", s), JSON.stringify({ refs: [{ ...REF, id, n }], ...extra }));
  await page.reload(); await expect(page.locator("#title")).not.toBeEmpty();
}

export const test = base.extend({
  errors: async ({}, use) => { await use([]); },
  app: [async ({ page, context, errors }, use) => {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await context.route((u) => u.hostname !== "localhost", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
    const begin = () => page.coverage.startJSCoverage({ resetOnNavigation: false });
    const flush = async () => {
      const list = (await page.coverage.stopJSCoverage()).filter((e) => /:8099\/[\w-]+\.js$/.test(e.url));
      mkdirSync(COPERTURA, { recursive: true }); writeFileSync(new URL(`${randomUUID()}.json`, COPERTURA), JSON.stringify(list));
    };
    // ricaricando la pagina Chrome butta i conteggi: si salvano prima
    const reload = page.reload.bind(page); page.reload = async (o) => { await flush(); await begin(); return reload(o); };
    await begin(); await page.goto("/");
    await expect(page.locator("#next .teams")).toContainText("Pallavolo Ozzano");
    await use(); await flush();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
