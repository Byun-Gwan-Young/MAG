import { test, expect } from "@playwright/test";

test("first visit shows detailed guide; view choice survives reopening", async ({ page }) => {
  await page.goto("/?preview=1#guide");
  await expect(page.getByRole("heading", { name: "OpenAI로 MAG 연결하기", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /7.*다음부터 요약 보기/ }).click();
  await page.getByRole("button", { name: "다음부터 요약 보기", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "MAG 연결 요약", exact: true })).toBeVisible();
  const reopened = await page.context().newPage();
  await reopened.goto("/?preview=1#guide");
  await expect(reopened.getByRole("heading", { name: "MAG 연결 요약", exact: true })).toBeVisible();
  await reopened.getByRole("button", { name: "상세 가이드 보기", exact: true }).click();
  await reopened.reload();
  await expect(reopened.getByRole("heading", { name: "OpenAI로 MAG 연결하기", exact: true })).toBeVisible();
});

test("guide uses selected OS commands, copies code and fits a phone", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/?preview=1#guide");
  await page.getByRole("button", { name: "macOS", exact: true }).click();
  await expect(page.getByRole("group", { name: "Python 확인 명령" }).or(page.locator('pre[aria-label="Python 확인 명령"]'))).toHaveText("python3 --version");
  await page.getByRole("button", { name: "Python 확인 명령 복사", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("python3 --version");
  await page.setViewportSize({ width: 390, height: 844 });
  for (let n = 1; n <= 7; n++) {
    await page.getByRole("navigation", { name: "처음 연결 단계" }).getByRole("button").nth(n - 1).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  }
});
