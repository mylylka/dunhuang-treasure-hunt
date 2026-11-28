import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { unlockMusicForTest, unlockPatternsForTest } from './gallery-unlock-fixtures';

const fullGalleryPath = '/first-gallery-v001.html';
const themeTitles = ['纹样与色彩', '飞天、乐舞与服饰', '壁画故事与宗教文化'];
const directGameWorld = (page: Page) => page.getByRole('link', { name: '直接体验小游戏' });
const themeCards = (page: Page) => page.getByTestId('theme-choice-grid').getByRole('heading', { includeHidden: true });
const unavailable = (page: Page) => page.getByRole('heading', { name: '这个入口尚未开放' });
const previewGames = (page: Page) => page.getByRole('button', { name: '试玩小游戏', exact: true });
const developerTools = (page: Page) => page.getByRole('link', { name: '开发者功能', exact: true });
const unlockRoutes = (page: Page) => page.getByRole('button', { name: '一键解锁所有场馆' });
const galleryToReset = (page: Page) => page.getByRole('combobox', { name: '选择要清除进度的展馆' });

async function openDeveloperTools(page: Page) {
  await developerTools(page).click();
  await expect(page).toHaveURL(/#\/settings\/developer$/);
  await expect(page.getByRole('heading', { name: '开发者功能' })).toBeVisible();
}

test('三馆未通关时没有选角入口，复制的小游戏地址也无法进入', async ({ page }) => {
  await page.goto(fullGalleryPath);
  await expect(page.getByRole('button', { name: '开启敦煌之旅' })).toBeVisible();
  await expect(directGameWorld(page)).toHaveCount(0);
  for (const [path, title] of [
    ['/themes', '这个入口尚未开放'],
    ['/theme/patterns/games/spot-difference', '这个入口尚未开放'],
    ['/play/music-apsara-shadow', '乐舞小游戏尚未解锁'],
    ['/play-latest/music/shadow-match', '乐舞小游戏尚未解锁'],
    ['/result/puzzle-nine-colored-deer', '壁画小游戏尚未解锁'],
  ]) {
    await page.goto(`${fullGalleryPath}#${path}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(themeCards(page)).toHaveCount(0);
    await expect(page.getByTestId('phaser-player')).toHaveCount(0);
  }
});

test('场馆通关后选角入口和目录随各馆记录开放', async ({ page }) => {
  await unlockPatternsForTest(page);
  await page.goto(fullGalleryPath);
  await directGameWorld(page).click();
  await expect(themeCards(page)).toHaveText(themeTitles.slice(0, 1));

  await unlockMusicForTest(page);
  await page.reload();
  await expect(themeCards(page)).toHaveText(themeTitles.slice(0, 2));
  await page.goto(`${fullGalleryPath}#/theme/stories/games`);
  await expect(page.getByRole('heading', { name: '壁画小游戏尚未解锁' })).toBeVisible();
  await page.goto(`${fullGalleryPath}#/themes`);

  const exhibit = JSON.parse(readFileSync('src/content/world/mogao-exhibit-v001.json', 'utf8')) as { items: { id: string }[] };
  await page.addInitScript(viewed => {
    for (const id of ['bandits', 'burning-house', 'story-demo', 'novice-story']) {
      localStorage.setItem(`dunhuang:mogao-hall-a:progress:v2:${id}`, 'complete');
    }
    localStorage.setItem('dunhuang:mogao-hall-a:progress:v2:award', 'received');
    localStorage.setItem('dunhuang:mogao-exhibit:progress:v1', JSON.stringify({ version: 1, viewed, introSeen: true, noticeSeen: true }));
  }, exhibit.items.map(item => item.id));
  await page.reload();
  await expect(themeCards(page)).toHaveText(themeTitles);
});

test('设置里的小游戏试玩临时开放三馆，离开和刷新后恢复门禁', async ({ page }) => {
  await page.goto(`${fullGalleryPath}#/settings`);
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(developerTools(page)).toBeInViewport({ ratio: 1 });
  await expect(previewGames(page)).toHaveCount(0);
  await expect(unlockRoutes(page)).toHaveCount(0);
  await expect(galleryToReset(page)).toHaveCount(0);
  await openDeveloperTools(page);
  await expect(unlockRoutes(page)).toHaveCount(0);

  await previewGames(page).click();
  await expect(themeCards(page)).toHaveText(themeTitles);
  await page.getByRole('link', { name: themeTitles[2] }).click();
  await page.getByRole('link', { name: '拼图', exact: true }).click();
  await page.getByRole('link', { name: '进入关卡：九色鹿王本生' }).click();
  await expect(page.getByRole('heading', { name: '九色鹿王本生' })).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: '返回游戏选择' }).click();
  await page.getByRole('button', { name: '返回上一级' }).click();
  await page.getByTestId('world-return').click();
  await expect(page.getByRole('button', { name: '开启敦煌之旅' })).toBeVisible();
  await expect(directGameWorld(page)).toHaveCount(0);
  await page.goto(`${fullGalleryPath}#/themes`);
  await expect(unavailable(page)).toBeVisible();

  await page.goto(`${fullGalleryPath}#/settings`);
  await openDeveloperTools(page);
  await previewGames(page).click();
  await expect(themeCards(page)).toHaveText(themeTitles);
  await page.reload();
  await expect(unavailable(page)).toBeVisible();
});

test('三馆地图仅在入口显式启用时可临时开放，小游戏仍按通关解锁', async ({ page }) => {
  await page.route(`**${fullGalleryPath}`, async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({ response, body: html.replace('id="root"', 'id="root" data-preview-all-galleries="v001"') });
  });
  await page.goto(`${fullGalleryPath}#/settings`);
  await openDeveloperTools(page);
  await unlockRoutes(page).click();
  await expect(page.getByRole('button', { name: '恢复正常门禁' })).toBeVisible();
  await page.evaluate(() => { window.location.hash = '/themes'; });
  await expect(unavailable(page)).toBeVisible();
});

test('开发者功能里取消清档保留记录，确认后仅重置选中的第一馆任务', async ({ page }) => {
  await unlockPatternsForTest(page);
  await page.goto(`${fullGalleryPath}#/settings`);
  await openDeveloperTools(page);
  const readGallery = () => page.evaluate(() => JSON.parse(localStorage.getItem('dunhuang:first-gallery:v1')!));
  const before = await readGallery();
  expect(before.caissonCompleted).toBe(true);
  expect(before.ceremonySeen).toBe(true);
  await galleryToReset(page).selectOption('first');
  await page.getByRole('combobox', { name: '选择清除范围' }).selectOption('caisson');
  const clearTask = page.getByRole('button', { name: '清除所选任务进度' });
  const confirm = page.getByRole('dialog', { name: /三兔共耳/ });
  await clearTask.click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(confirm).toBeHidden();
  expect(await readGallery()).toEqual(before);

  await clearTask.click();
  await confirm.getByRole('button', { name: '确认清除' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('已清除第一馆 · 纹彩院的「三兔共耳」任务进度。')).toBeVisible();
  expect(await readGallery()).toEqual({ ...before, caissonCompleted: false, ceremonySeen: false });
  await page.getByRole('link', { name: '返回设置' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(galleryToReset(page)).toHaveCount(0);
  await page.goto(`${fullGalleryPath}#/themes`);
  await expect(unavailable(page)).toBeVisible();
});

test('Co-Work 直接打开开发者地址时显示普通设置和第一馆清档', async ({ page }) => {
  await page.goto('/#/settings/developer');
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '开发者功能' })).toHaveCount(0);
  await expect(developerTools(page)).toHaveCount(0);
  await expect(previewGames(page)).toHaveCount(0);
  await expect(unlockRoutes(page)).toHaveCount(0);
  await expect(galleryToReset(page)).toBeVisible();
  await expect(galleryToReset(page).locator('option')).toHaveText(['请选择展馆', '第一馆 · 纹彩院']);
});
