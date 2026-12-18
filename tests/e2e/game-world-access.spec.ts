import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { unlockMusicForTest, unlockPatternsForTest } from './gallery-unlock-fixtures';

const fullGalleryPath = '/first-gallery-v001.html';
const compactProgressKey = 'dunhuang:first-gallery-caisson:v1';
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

test('Co-Work 选角和直链入口随本版第一馆通关和清档更新', async ({ page }) => {
  test.setTimeout(60_000);
  await unlockPatternsForTest(page);
  await unlockMusicForTest(page);
  const enter = page.getByRole('button', { name: '开启敦煌之旅' });
  await page.goto('/');
  await expect(enter).toBeVisible();
  await expect(directGameWorld(page)).toHaveCount(0);
  for (const path of [
    '/themes', '/theme/patterns', '/theme/music/games', '/theme/patterns/games/coloring',
    '/play/coloring-feitian-lotus', '/play-latest/music/shadow-match', '/result/puzzle-nine-colored-deer',
  ]) {
    await page.goto('/#' + path);
    await expect(unavailable(page)).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#' + path);
    await expect(themeCards(page)).toHaveCount(0);
    await expect(page.getByTestId('phaser-player')).toHaveCount(0);
  }

  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({
    version: 1, muralParts: ['lotus', 'bird', 'grapes'], caissonCompleted: true,
    coloringCompleted: false, ceremonySeen: false, displayedArtworkId: null, artworks: {},
  })), compactProgressKey);
  await page.goto('/');
  await expect(enter).toBeVisible();
  await expect(directGameWorld(page)).toHaveCount(0);

  // A two-task legacy save remains eligible only if it already saw the ceremony.
  await page.evaluate(key => {
    const record = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...record, ceremonySeen: true }));
  }, compactProgressKey);
  await page.reload();
  await expect(directGameWorld(page)).toBeVisible();

  await page.evaluate(key => localStorage.setItem(key, localStorage.getItem('dunhuang:first-gallery:v1')!), compactProgressKey);
  await page.reload();
  await directGameWorld(page).click();
  await expect(page).toHaveURL(/#\/themes$/);
  await expect(themeCards(page)).toHaveText(themeTitles);
  await expect(page.getByTestId('world-host')).toHaveCount(0);
  await page.goto('/#/play/music-apsara-shadow');
  await expect(page.getByRole('heading', { name: '飞天寻影', exact: true })).toBeVisible();

  await page.goto('/#/settings');
  await openDeveloperTools(page);
  await galleryToReset(page).selectOption('first');
  await page.getByRole('combobox', { name: '选择清除范围' }).selectOption('easel');
  await page.getByRole('button', { name: '清除所选任务进度' }).click();
  await page.getByRole('dialog', { name: /画架设色/ }).getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByText('已清除第一馆 · 纹彩院的「画架设色」任务进度。')).toBeVisible();
  await page.goto('/');
  await expect(enter).toBeVisible();
  await expect(directGameWorld(page)).toHaveCount(0);
  await page.goto('/#/themes');
  await expect(unavailable(page)).toBeVisible();
  await page.goto('/#/play/coloring-feitian-lotus');
  await expect(unavailable(page)).toBeVisible();
});

test('Co-Work 未通关时 3D 加载失败只提供恢复漫游的操作', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route('**/*.glb', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  const failure = page.getByTestId('world-error');
  await expect(failure).toBeVisible({ timeout: 45_000 });
  await expect(failure.getByRole('button', { name: '重新加载' })).toBeEnabled();
  await expect(failure.getByRole('button', { name: '重新选人' })).toBeEnabled();
  await expect(failure.getByRole('button', { name: /兼容游玩/ })).toHaveCount(0);
  await expect(failure.getByRole('link', { name: '直接进入游戏世界' })).toHaveCount(0);

  await unlockPatternsForTest(page, compactProgressKey);
  await page.reload();
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(failure).toBeVisible({ timeout: 45_000 });
  await failure.getByRole('link', { name: '直接进入游戏世界' }).click();
  await expect(themeCards(page)).toHaveText(themeTitles);
});

test('Co-Work 手机横屏提示的小游戏入口也跟随第一馆进度', async ({ page, isMobile }) => {
  test.skip(!isMobile, '此测试复核手机横竖屏切换');
  await page.setViewportSize({ width: 390, height: 844 });
  const start = page.getByRole('button', { name: '开启敦煌之旅' });
  const rotate = page.getByTestId('world-rotate');
  const gameEntry = rotate.getByRole('link', { name: '直接进入游戏世界' });

  await page.goto('/');
  await start.tap();
  await expect(rotate).toBeVisible();
  await expect(gameEntry).toHaveCount(0);

  await unlockPatternsForTest(page, compactProgressKey);
  await page.reload();
  await start.tap();
  await expect(rotate).toBeVisible();
  await expect(gameEntry).toBeVisible();
  await gameEntry.tap();
  await expect(page).toHaveURL(/#\/themes$/);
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

test('Co-Work 的场馆试玩仅在开发者功能显示，小游戏和清档沿用本版范围', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '开发者功能' })).toHaveCount(0);
  await expect(developerTools(page)).toBeInViewport({ ratio: 1 });
  await expect(galleryToReset(page)).toHaveCount(0);
  await expect(unlockRoutes(page)).toHaveCount(0);
  await openDeveloperTools(page);
  await expect(page.getByRole('heading', { name: '场馆试玩' })).toBeVisible();
  await expect(previewGames(page)).toHaveCount(0);
  await expect(unlockRoutes(page)).toBeVisible();
  await expect(galleryToReset(page)).toBeVisible();
  await expect(galleryToReset(page).locator('option')).toHaveText(['请选择展馆', '第一馆 · 纹彩院']);
  await unlockRoutes(page).click();
  await expect(page.getByRole('button', { name: '恢复正常门禁' })).toBeVisible();
  await expect(previewGames(page)).toHaveCount(0);
  await page.getByRole('link', { name: '返回设置' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(galleryToReset(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '恢复正常门禁' })).toHaveCount(0);
  for (const path of ['/themes', '/play/music-apsara-shadow', '/play/puzzle-nine-colored-deer']) {
    await page.evaluate(hash => { location.hash = hash; }, path);
    await expect(unavailable(page)).toBeVisible();
    await expect(page.getByTestId('phaser-player')).toHaveCount(0);
  }
  await page.evaluate(() => { location.hash = '/settings/developer'; });
  await expect(page.getByRole('button', { name: '恢复正常门禁' })).toBeVisible();
  await page.reload();
  await expect(unlockRoutes(page)).toBeVisible();
});
