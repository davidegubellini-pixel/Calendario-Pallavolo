// Aspetto: caratteri serviti dall'app e testi leggibili nei temi scuri (contrasto WCAG AA).
import { test, expect, tab, follow } from "./common.mjs";

// Contrasto di ogni testo visibile, sommando sfondi trasparenti, sfumature (il punto peggiore) e opacità.
const scan = () => {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
  const lum = (c) => c.slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bad = {}, walk = document.createTreeWalker(document.querySelector("dialog[open]") || document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode, el = t.parentElement, txt = t.textContent.trim(), cs = getComputedStyle(el);
    if (!/[\p{L}\p{N}]/u.test(txt) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.closest("svg, option, script, style") || cs.color === "rgba(0, 0, 0, 0)" || (cs.webkitTextFillColor === "rgba(0, 0, 0, 0)")) continue;
    const chain = []; let op = 1;
    for (let e = el; e; e = e.parentElement) { chain.unshift(e); op *= +getComputedStyle(e).opacity; }
    let bgs = [[255, 255, 255]];
    for (const e of chain) {
      const s = getComputedStyle(e), c = rgba(s.backgroundColor); bgs = bgs.map((b) => over(c, b));
      const g = e.tagName === "BODY" || s.backgroundClip === "text" ? [] : (s.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) || []).map(rgba).filter((x) => x[3] > 0);
      if (g.length) bgs = bgs.flatMap((b) => g.map((x) => over(x, b)));
    }
    const fg = rgba(cs.color), r = Math.min(...bgs.map((b) => ratio(over([...fg.slice(0, 3), fg[3] * op], b), b)));
    const px = parseFloat(cs.fontSize), min = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700) ? 3 : 4.5;
    const k = `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} in ${el.parentElement.className || el.parentElement.id || el.parentElement.tagName}`;
    if (r < min && !(bad[k]?.r < r)) bad[k] = { r: +r.toFixed(2), min, txt: txt.slice(0, 24) };
  }
  return bad;
};

// un giro completo per tema, in due parti: è lungo, quindi ha più tempo degli altri
const start = async (page, theme) => {
  const width = page.viewportSize().width;
  const bad = {}, look = async (where) => { await page.waitForTimeout(350); expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: più larga dello schermo`).toBeLessThanOrEqual(width); for (const [k, v] of Object.entries(await page.evaluate(scan))) bad[`${where} › ${k}`] = `${v.r} (minimo ${v.min}) «${v.txt}»`; };
  await tab(page, "set"); await page.locator(`[data-theme-opt=${theme}]`).click(); await tab(page, "list");
  return { bad, look, close: () => page.locator("#sheet .icon-btn").click() };
};

for (const theme of ["notte", "tech"]) {
  test(`testi leggibili, tema ${theme}: partite, calendario e classifiche`, async ({ page, context }) => {
    test.setTimeout(60000);
    await context.route("**/api/poi?**", (r) => r.fulfill({ json: { lat: 44.44, lon: 11.47, r: 1000, items: ["bar", "pizzeria"].map((k) => ({ n: `Locale ${k}`, k, lat: 44.44, lon: 11.47, d: 50, a: "Via Prova 1", h: "Mo-Fr 08:00-20:00", tel: "051", w: "x.test" })) } }));
    const { bad, look, close } = await start(page, theme);
    await page.locator("#showPast").check(); await page.locator("#showOthers").check(); await look("partite");
    await page.locator("#next [data-poi]").click(); await expect(page.locator(".poi")).toHaveCount(2); await look("dintorni"); await close();
    await tab(page, "cal"); await page.locator(".day.has").first().click(); await look("calendario");
    await tab(page, "rank"); await expect(page.locator("#rankBody table").first()).toBeVisible(); await look("classifiche");
    await page.locator("#rankBody tr.tap:not(.me)").first().click(); await look("squadra scelta");
    expect(bad).toEqual({});
  });
  test(`testi leggibili, tema ${theme}: impostazioni, fase finale e diretta`, async ({ page }) => {
    test.setTimeout(60000);
    const { bad, look, close } = await start(page, theme);
    await tab(page, "set"); await look("impostazioni");
    await page.locator("[data-edit='0']").click(); await expect(page.locator("#teamList .opt").first()).toBeVisible(); await look("modifica campionato"); await close();
    await page.locator("#tManual").click(); await look("evento a mano"); await close();
    await page.locator("#addRef").click(); await page.waitForTimeout(500); await look("aggiungi campionato"); await close();
    for (const id of ["93903", "93904"]) { await follow(page, id, "Trofeo Cavicchi", { theme }); await look(`${id} partite`); await tab(page, "rank"); await expect(page.locator("#rankBody table").first()).toBeVisible(); await look(`${id} classifiche`); }
    await follow(page, "93905", "Oggi", { theme, live: "https://www.example.com/live" }); await look("diretta");
    expect(bad).toEqual({});
  });
}

test("caratteri: arrivano dall'app e mai da Google", async ({ page, context }) => {
  const out = []; page.on("request", (r) => { if (new URL(r.url()).hostname !== "localhost") out.push(r.url()); });
  await page.reload(); await expect(page.locator("#next .teams")).toBeVisible();
  for (const [theme, font] of [["classico", "Poppins"], ["tech", "Inter"], ["tech", "JetBrains Mono"], ["manga", "Bangers"]]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect.poll(() => page.evaluate((f) => [...document.fonts].some((x) => x.family.replace(/"/g, "") === f && x.status === "loaded"), font), `${font} nel tema ${theme}`).toBe(true);
  }
  expect(out).toEqual([]);
  // dopo la prima apertura restano disponibili anche senza rete
  await page.evaluate(() => navigator.serviceWorker.ready); await context.setOffline(true);
  expect(await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).filter((r) => r.url.endsWith(".woff2")).length)).toBe(6);
  await context.setOffline(false);
});
