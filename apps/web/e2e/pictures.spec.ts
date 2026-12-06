import { expect, test, type Page } from "@playwright/test";
import { onTestnet, signUp } from "./helpers";

/** A 1600×1200 photo-like PNG with sharp detail, made in the browser (no fixture file needed). */
async function makePhoto(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600; c.height = 1200;
    const ctx = c.getContext("2d")!;
    for (let y = 0; y < 1200; y += 6) for (let x = 0; x < 1600; x += 6) {
      ctx.fillStyle = (x / 6 + y / 6) % 2 ? "#E7849A" : "#FCF0CC";
      ctx.fillRect(x, y, 6, 6);
    }
    ctx.fillStyle = "#2E2430"; ctx.font = "bold 160px sans-serif"; ctx.fillText("SECRET", 380, 660);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(b64, "base64");
}

/** How sharp a served picture is: the mean difference between neighbouring pixels. */
async function sharpness(page: Page, src: string): Promise<{ w: number; h: number; edge: number; type: string }> {
  return page.evaluate(async (url) => {
    const r = await fetch(url);
    const bmp = await createImageBitmap(await r.blob());
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, n = 0;
    for (let i = 0; i + 4 < d.length; i += 4 * 7) { sum += Math.abs(d[i]! - d[i + 4]!); n++; }
    return { w: bmp.width, h: bmp.height, edge: sum / n, type: r.headers.get("content-type") ?? "" };
  }, src);
}

test("a shop item gets a photo and an unlock cover is blurred before it leaves the phone", async ({ browser }, info) => {
  test.skip(onTestnet, "No chain involved; one run on the dev chain covers it");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(300_000);
  const errors: string[] = [];
  const { page, handle } = await signUp(await browser.newContext(info.project.use), "pic", errors);
  const photo = await makePhoto(page);

  // Shop item with a photo.
  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const shopEdit = page.url();
  await page.getByLabel("Item name").fill("Washi tape trio");
  await page.getByTestId("shop-photo").locator("input[type=file]").setInputFiles({ name: "tape.png", mimeType: "image/png", buffer: photo });
  const preview = page.getByTestId("shop-photo").locator("img");
  await expect(preview).toBeVisible({ timeout: 30_000 });
  const shopSrc = (await preview.getAttribute("src"))!;
  const shopPic = await sharpness(page, shopSrc);
  expect(Math.max(shopPic.w, shopPic.h)).toBe(1200);
  expect(shopPic.type).toMatch(/^image\/(webp|jpeg)$/);
  expect(shopPic.edge, "the photo stays sharp").toBeGreaterThan(8);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-70-shop-photo-edit.png`, fullPage: true });
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(page.getByTestId("home-shop-block")).toContainText("Live", { timeout: 60_000 });

  // Fans see it on the page and on the item.
  await page.goto(`/${handle}`);
  await expect(page.getByTestId("shop-block").locator("img.photo")).toHaveAttribute("src", shopSrc);
  await page.getByTestId("shop-block").click();
  await expect(page.getByTestId("shop-photo-view")).toHaveAttribute("src", shopSrc);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-71-shop-photo.png`, fullPage: true });

  // Removing the photo goes back to the plain tile.
  await page.goto(shopEdit);
  await page.getByRole("button", { name: "Remove picture" }).click();
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 });
  await page.goto(`/${handle}`);
  await expect(page.getByTestId("shop-block").locator("img.photo")).toHaveCount(0);

  // Unlock cover: uploaded already blurred, so even the stored picture can't be read.
  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await page.getByTestId("unlock-cover").locator("input[type=file]").setInputFiles({ name: "frame.png", mimeType: "image/png", buffer: photo });
  const cover = page.getByTestId("unlock-cover").locator("img");
  await expect(cover).toBeVisible({ timeout: 30_000 });
  const coverPic = await sharpness(page, (await cover.getAttribute("src"))!);
  expect(coverPic.edge, "the cover is blurred").toBeLessThan(shopPic.edge / 4);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-72-unlock-cover-edit.png`, fullPage: true });

  // The server keeps the rules: photos only, a size limit, and only your own pictures on your blocks.
  expect((await page.request.post("/api/images", { headers: { "content-type": "image/png" }, data: Buffer.from("not a picture") })).status()).toBe(415);
  expect((await page.request.post("/api/images", { headers: { "content-type": "image/jpeg" }, data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1_600_000)]) })).status()).toBe(413);
  expect((await page.request.get("/api/images/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
  const served = await page.request.get(shopSrc);
  expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  expect(served.headers()["cache-control"]).toContain("immutable");
  const other = await signUp(await browser.newContext(info.project.use), "pic2", errors);
  await other.page.goto("/home/add");
  await other.page.getByRole("button", { name: /^Shop item/ }).click();
  await expect(other.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const otherId = other.page.url().split("/").pop()!;
  const steal = await other.page.request.patch(`/api/blocks/${otherId}`, { data: { config: {
    price: "1000000000", stock: 5, description: "", maxPerOrder: 1, photo: shopSrc.split("/").pop(),
    delivery: [{ id: "meetup", kind: "meetup", label: "Meet-up", fee: "0" }] } } });
  expect(steal.status(), "someone else's picture is refused").toBe(400);
  expect(errors).toEqual([]);
});
