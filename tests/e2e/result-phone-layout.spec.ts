import { expect, test } from '@playwright/test';
import { unlockCompactGamesForTest } from './gallery-unlock-fixtures';

for (const [id, title] of [['music-apsara-shadow', '配对完成'], ['music-hidden-objects-intro', '寻宝完成']] as const) {
  test(`${title}在手机横屏完整显示`, async ({ browser }, info) => {
    const context = await browser.newContext({ baseURL: String(info.project.use.baseURL), viewport: { width: 874, height: 260 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    try {
      await unlockCompactGamesForTest(page);
      await page.addInitScript(({ id }) => {
        localStorage.setItem('dunhuang:progress:v1', JSON.stringify({ version: 1, completed: { [id]: '2026-11-09T00:00:00.000Z' }, settings: { reducedMotion: true } }));
      }, { id });
      await page.goto(`/#/result/${id}`);
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
      const heading = (await page.locator('.result-heading').boundingBox())!;
      const review = (await page.locator('.result-review').boundingBox())!;
      const actions = (await page.locator('.result-actions').boundingBox())!;
      await page.screenshot({ path: info.outputPath(`result-${id}-phone.png`) });
      expect(review.y).toBeGreaterThanOrEqual(heading.y + heading.height - 1);
      expect(review.y + review.height).toBeLessThanOrEqual(actions.y + 1);
      expect(actions.y + actions.height).toBeLessThanOrEqual(260);
      const documentSize = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
      expect(documentSize).toEqual([874, 260]);
      if (id === 'music-apsara-shadow') {
        await expect(page.locator('.result-reference, .result-summary')).toHaveCount(0);
        await expect(page.locator('.shadow-result-images figure')).toHaveCount(2);
        const pair = (await page.locator('.shadow-result-images').boundingBox())!;
        expect(pair.width).toBeGreaterThan(review.width * .95);
        for (const figure of await page.locator('.shadow-result-images figure').all()) {
          const rect = (await figure.boundingBox())!;
          expect(rect.y).toBeGreaterThanOrEqual(review.y);
          expect(rect.y + rect.height).toBeLessThanOrEqual(review.y + review.height + 1);
          await expect(figure.locator('img')).toBeVisible();
        }
      } else {
        const illustration = page.locator('.hidden-object-result-screen .result-image img');
        await expect(illustration).toBeVisible();
        await expect(illustration).toHaveAttribute('src', /\/pipa-dance\.webp\?/);
        await expect(illustration).toHaveJSProperty('naturalWidth', 1080);
        await expect(illustration).toBeInViewport({ ratio: .999 });
        const reference = (await page.locator('.result-reference').boundingBox())!;
        expect(reference.width).toBeGreaterThan(150);
      }
    } finally { await context.close(); }
  });
}
