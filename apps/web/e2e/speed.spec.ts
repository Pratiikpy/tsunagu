import { expect, test, type Page } from "@playwright/test";
import { addTipJar, person, startMining } from "./helpers";

/** Throttle like a mid-range phone on a decent mobile network: 4× slower CPU, ~1.6 Mbps down, 150 ms RTT. */
async function midRangePhone(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
}

/** Largest Contentful Paint of a fresh load, in milliseconds. */
async function lcp(page: Page, path: string): Promise<number> {
  await page.goto(path, { waitUntil: "load" });
  return page.evaluate(() => new Promise<number>((resolve) => {
    let last = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) last = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    setTimeout(() => resolve(last), 1500);
  }));
}

test("pages people first land on are fast on a mid-range phone", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "phone budget");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  await addTipJar(creator.page);
  await stop();
  const visitor = await (await browser.newContext(info.project.use)).newPage();
  await midRangePhone(visitor);
  const results: Record<string, number> = {};
  for (const path of ["/", `/${creator.handle}`, `/${creator.handle}/treat`, "/start"]) {
    // Second load: a returning visitor, with the browser's cache, is the common case; the first is reported too.
    const cold = await lcp(visitor, path);
    const warm = await lcp(visitor, path);
    results[path] = Math.round(cold);
    results[`${path} (again)`] = Math.round(warm);
  }
  // Recorded in the report: see the "lcp-ms" annotation.
  test.info().annotations.push({ type: "lcp-ms", description: JSON.stringify(results) });
  for (const [path, ms] of Object.entries(results)) expect(ms, `${path} LCP`).toBeLessThan(2500);
});
