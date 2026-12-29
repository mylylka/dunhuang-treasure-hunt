import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ColoringLevel } from '../../src/types';
import type { PuzzleLayout } from '../../src/games/puzzle/rules';
import { tutorialKey, type PlayStep } from '../../src/services/game-tutorial';
import { unlockCompactGamesForTest, unlockPatternsForTest } from './gallery-unlock-fixtures';

const key = tutorialKey('compact');
const coloring = JSON.parse(readFileSync('src/content/levels/coloring-feitian-lotus.json', 'utf8')) as ColoringLevel;
const saved = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]') as string[], key);
const tip = (page: Page) => page.getByTestId('play-tutorial');
const host = (page: Page) => page.getByTestId('phaser-player');
type Rect = { x: number; y: number; width: number; height: number };

async function open(page: Page, id: string, step: PlayStep) {
  await page.goto('/#/play/' + id);
  await expect(tip(page)).toHaveAttribute('data-step', step, { timeout: 30_000 });
  await expect(tip(page)).toBeInViewport({ ratio: .999 });
  expect(await saved(page)).not.toContain(step);
}

async function press(page: Page, box: Rect, x = .5, y = .5) {
  const canvas = host(page).locator('canvas');
  const position = { x: box.x + x * box.width, y: box.y + y * box.height };
  if (test.info().project.use.hasTouch) await canvas.tap({ position });
  else await canvas.click({ position });
}

async function finished(page: Page, step: PlayStep) {
  await expect(tip(page)).toHaveCount(0);
  expect(await saved(page)).toContain(step);
}

test.beforeEach(async ({ page }) => unlockCompactGamesForTest(page));

test('指南只介绍所在版本的路线，小屏横屏也可以重看指引', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 568, height: 320 });
  const guide = page.getByLabel('游玩指南正文');
  await page.goto('/#/help');
  await expect(guide).toContainText('乐舞坊');
  await expect(guide).not.toContainText('九层楼');
  await page.goto('/first-gallery-v001.html#/help');
  await expect(guide).toContainText('九层楼');
  await expect(guide).toContainText('新手指引');
  await guide.getByText('图像说明').scrollIntoViewIfNeeded();
  await expect(guide.getByText('图像说明')).toBeInViewport();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  const reset = page.getByRole('button', { name: '重新显示指引' });
  await reset.scrollIntoViewIfNeeded();
  await expect(reset).toBeInViewport({ ratio: .99 });
  await expect(page.getByRole('checkbox', { name: '新手指引' })).toBeInViewport({ ratio: .99 });
  await reset.click();
  await expect(page.getByText('已重新开启。探索进度和作品都已保留。')).toBeVisible();
  expect(await saved(page)).toEqual([]);
});

test('操作后才记录，三种拼图分别引导，重试和换关不会重复提示', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, 'puzzle-lotus-ceiling', 'rotation');
  const rotation: PuzzleLayout = JSON.parse((await host(page).getAttribute('data-layout'))!);
  await press(page, rotation.pieces[0].targetRect);
  await finished(page, 'rotation');
  await page.getByRole('button', { name: '重新拼图' }).click();
  await expect(tip(page)).toHaveCount(0);

  await open(page, 'puzzle-three-rabbits', 'jigsaw');
  const jigsaw: PuzzleLayout = JSON.parse((await host(page).getAttribute('data-layout'))!);
  const piece = jigsaw.pieces.find(p => p.fullyVisible && !p.placed)!;
  await press(page, piece.displayRect!);
  await expect(tip(page)).toBeVisible();
  await press(page, piece.targetRect);
  await finished(page, 'jigsaw');
  await page.goto('/#/play/puzzle-twin-dragons');
  await expect(page.getByRole('button', { name: '拼图提示' })).toBeEnabled({ timeout: 30_000 });
  await expect(tip(page)).toHaveCount(0);

  await open(page, 'puzzle-nine-colored-deer', 'gallery-order');
  await page.getByTestId('gallery-move-right').click();
  await finished(page, 'gallery-order');
});

test('找不同、配对和填色各自响应第一步操作', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, 'patterns-geometry', 'spot-difference');
  const { edited } = JSON.parse((await host(page).getAttribute('data-layout'))!);
  await press(page, edited, 426 / 1254, 992 / 1254);
  await finished(page, 'spot-difference');
  await open(page, 'music-apsara-shadow-ribbons', 'shadow-match');
  await page.locator('.shadow-match-option').first().click();
  await finished(page, 'shadow-match');
  await open(page, coloring.id, 'coloring');
  const { image } = JSON.parse((await host(page).getAttribute('data-layout'))!);
  const { point } = [...coloring.regions].sort((a, b) => b.pixelCount - a.pixelCount)[0];
  await press(page, image, point.x, point.y);
  await finished(page, 'coloring');
  await expect(page.getByTestId('coloring-status')).toContainText('已着色 1 个区域');
});

test('找物指引只占准备页，阅读不开始计时', async ({ page }) => {
  await open(page, 'music-hidden-objects-intro', 'hidden-object');
  const start = page.getByRole('button', { name: '开始寻找' });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  const timer = page.getByTestId('hidden-object-timer');
  const initial = await timer.getAttribute('aria-label');
  await expect(timer).toBeHidden();
  await page.waitForTimeout(1100);
  await expect(timer).toHaveAttribute('aria-label', initial!);
  await start.click();
  await finished(page, 'hidden-object');
  await expect(timer).toBeVisible();
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await expect(page.getByRole('button', { name: '继续寻找' })).toBeVisible();
});

test('跳过和重看跨页面生效，不改探索进度，也不影响三馆版', async ({ page }) => {
  await unlockPatternsForTest(page);
  await page.goto('/#/settings');
  const before = await page.evaluate(() => localStorage.getItem('dunhuang:first-gallery-caisson:v1'));
  const toggle = page.getByRole('checkbox', { name: '新手指引' });
  await expect(toggle).toBeChecked();
  await page.locator('.tutorial-settings .toggle').click();
  expect(await saved(page)).toEqual(['skip']);
  await page.goto('/#/play/puzzle-lotus-ceiling');
  await expect(page.getByRole('button', { name: '拼图提示' })).toBeEnabled({ timeout: 30_000 });
  await expect(tip(page)).toHaveCount(0);
  await page.goto('/first-gallery-v001.html#/play/puzzle-lotus-ceiling');
  await expect(tip(page)).toHaveAttribute('data-step', 'rotation', { timeout: 30_000 });
  await tip(page).click();
  expect(await saved(page)).toEqual(['skip']);
  await page.goto('/#/settings');
  await page.locator('.tutorial-settings .toggle').click();
  await open(page, 'puzzle-lotus-ceiling', 'rotation');
  await tip(page).click();
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '重新显示指引' }).click();
  expect(await saved(page)).toEqual(['replay']);
  expect(await page.evaluate(() => localStorage.getItem('dunhuang:first-gallery-caisson:v1'))).toBe(before);
});

test('新手指引写入失败后能重试，保留之前的记录', async ({ page }) => {
  await page.addInitScript(key => {
    localStorage.setItem(key, '["walk"]');
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (name === key) {
        Storage.prototype.setItem = write;
        throw new DOMException('Test quota', 'QuotaExceededError');
      }
      return write.call(this, name, value);
    };
  }, key);
  await open(page, 'patterns-intro', 'spot-difference');
  await tip(page).click();
  await expect(page.getByText('新手指引的记录暂未保存。')).toBeVisible();
  expect(await saved(page)).toEqual(['walk']);
  await page.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect(page.locator('.tutorial-save-notice')).toHaveCount(0);
  expect(await saved(page)).toEqual(['walk', 'spot-difference']);
});
