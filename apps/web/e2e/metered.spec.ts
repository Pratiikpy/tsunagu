import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, signUp, startMining } from "./helpers";

/** A short mono WAV of a tone, so each chapter is a real playable audio file. */
function wav(seconds: number, hz: number): Buffer {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), 44 + i * 2);
  return b;
}

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Pay per chapter: four chapters, the first free. The listener caps spending at two chapters; the
 * player buys each next chapter just before it's needed, stops at the cap, and charges exactly that.
 */
test("a story plays chapter by chapter, buying ahead within the listener's cap", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Pay as you go/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("Title", { exact: true }).fill("Shop walk in Osaka");
  await creator.page.getByLabel("Price per chapter (CKB)").fill("2");
  for (const [i, name] of ["Leaving Tenjinbashi", "The little paper shop", "Choosing the pearl sheets"].entries()) {
    await creator.page.getByLabel(`Chapter ${i + 1} title`).fill(name);
    await creator.page.getByLabel(`Chapter ${i + 1} file`).setInputFiles({ name: `ch${i + 1}.wav`, mimeType: "audio/wav", buffer: wav(2, 330 + i * 110) });
    await creator.page.getByRole("button", { name: "Add chapter" }).click();
    await expect(creator.page.getByTestId("chapter-list").locator("li")).toHaveCount(i + 1, { timeout: 60_000 });
  }
  await expect(creator.page.getByTestId("chapter-list")).toContainText("free");
  // The free first chapter stays the creator's choice after chapters exist.
  await expect(creator.page.getByRole("checkbox", { name: /First chapter free/ })).toBeEnabled();
  // Chapter 4 is filled in but not added: Save adds it too (the audit lost it), so the story has all four.
  await creator.page.getByLabel("Chapter 4 title").fill("Home to pack");
  await creator.page.getByLabel("Chapter 4 file").setInputFiles({ name: "ch4.wav", mimeType: "audio/wav", buffer: wav(2, 660) });
  await expect(creator.page.getByTestId("pending-chapter")).toBeVisible();
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-53b-chapter-pending.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-story-block")).toContainText("Live", { timeout: 60_000 });
  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("story-block").click();
  await expect(fan.page.getByTestId("chapter").first()).toContainText("Free");
  // Cap at 4 CKB: chapter 1 is free, chapters 2 and 3 are bought ahead, chapter 4 is not.
  await fan.page.getByLabel("Spend cap (CKB)").fill("4");
  await fan.page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(fan.page.locator(".alert, [data-testid='player-done']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("player-done")).toHaveAttribute("data-spent", "400000000");
  await expect(fan.page.getByTestId("player-done")).toContainText("spend cap");
  await expect(fan.page.getByTestId("player-done")).toContainText("3 of 4");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-54-player-done.png`, fullPage: true });
  // Exactly two chapters reached the creator: 2 × 1.98 CKB.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(396_000_000n);

  // Resuming pays for exactly the last chapter and plays it to the end.
  await fan.page.getByRole("button", { name: "Resume at chapter 4 · 2 CKB" }).click();
  await expect(fan.page.locator(".alert, [data-testid='player-done']").first()).toBeVisible({ timeout: 300_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("player-done")).toContainText("That's the whole story");
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(594_000_000n);

  // A stranger can play the free chapter's key but not a paid one, and cannot buy the free one.
  const other = await person(await browser.newContext(info.project.use), "w", errors);
  const blockId = new URL(fan.page.url()).searchParams.get("b")!;
  expect((await other.page.request.get(`/api/metered/${blockId}/chapters/0/key`)).status()).toBe(200);
  expect((await other.page.request.get(`/api/metered/${blockId}/chapters/1/key`)).status()).toBe(403);
  expect((await other.page.request.post(`/api/metered/${blockId}/chapters/0/buy`, { data: {} })).status()).toBe(409);
  // Two buys of one chapter sent at the same moment: one payment, the other refused.
  const buys = await Promise.all([1, 2].map(() => other.page.request.post(`/api/metered/${blockId}/chapters/1/buy`, { data: {} })));
  expect(buys.map((r) => r.status()).sort()).toEqual([200, 409]);

  // She can change her mind: chapter 1 paid from now on, then free again with the same key.
  const freeKey = ((await (await other.page.request.get(`/api/metered/${blockId}/chapters/0/key`)).json()) as { key: string }).key;
  const editor = `/home/blocks/${blockId}`;
  const setFree = async (on: boolean) => {
    await creator.page.goto(editor);
    const box = creator.page.getByRole("checkbox", { name: /First chapter free/ });
    if (on) await box.check(); else await box.uncheck();
    await creator.page.getByRole("button", { name: "Save pay as you go" }).click();
    await expect(creator.page).toHaveURL(/\/home(\?.*)?$/, { timeout: 120_000 });
  };
  await setFree(false);
  // ADR-42 (QA area C, finding 7): the people who opened it while it was free keep it, with the
  // same key, and are never sold it; someone new pays for it.
  for (const p of [fan.page, other.page]) {
    const kept = await p.request.get(`/api/metered/${blockId}/chapters/0/key`);
    expect(kept.status()).toBe(200);
    expect(await kept.json()).toMatchObject({ free: true, key: freeKey });
    expect((await p.request.post(`/api/metered/${blockId}/chapters/0/buy`, { data: {} })).status()).toBe(409);
  }
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("story-block").click();
  await expect(fan.page.getByTestId("chapter").first()).toContainText("Yours, free");
  await expect(fan.page.getByTestId("chapter").first()).toHaveAttribute("data-owned", "yes");
  const newcomer = await signUp(await browser.newContext(info.project.use), "n", errors);
  expect((await newcomer.page.request.get(`/api/metered/${blockId}/chapters/0/key`)).status()).toBe(403);
  expect((await newcomer.page.request.post(`/api/metered/${blockId}/chapters/0/buy`, { data: {} })).status()).toBe(200);
  await setFree(true);
  const back = (await (await other.page.request.get(`/api/metered/${blockId}/chapters/0/key`)).json()) as { free: boolean; key: string };
  expect(back).toMatchObject({ free: true, key: freeKey });
  await stop();
  expect(errors).toEqual([]);
});
