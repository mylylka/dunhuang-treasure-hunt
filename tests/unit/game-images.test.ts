import { describe, expect, it } from 'vitest';
import { readAssetFile } from '../../scripts/world-paths';
import { loadCatalog } from '../../src/content';
import { getGameImagePath } from '../../src/content/game-images';
import { getDifferenceRegions } from '../../src/games/spot-difference/rules';

const catalog = loadCatalog();
const asset = (id: string) => catalog.assets.find(item => item.id === id)!;

describe('游戏目录和局内图片各用相应的版本', () => {
  it('主题和关卡卡片使用小图，默认取图不使用卡片', () => {
    const covers = new Set([
      ...catalog.themes.map(theme => theme.coverAssetId),
      ...catalog.levels.map(level => level.thumbnailAssetId),
    ]);
    for (const id of covers) {
      const { path } = asset(id);
      const card = getGameImagePath(path, 'card');
      expect(card).toMatch(/-card\.webp$/);
      expect(readAssetFile('public' + card).length).toBeLessThanOrEqual(400_000);
      expect(getGameImagePath(path)).not.toBe(card);
    }
  });

  it('计时找物九关各有独立的横向插画，九张小图合计不超过 400 KB', () => {
    const covers = catalog.levels.filter(level => level.gameType === 'hidden-object' && level.chapter)
      .map(level => asset(level.thumbnailAssetId));
    expect(covers).toHaveLength(9);
    expect(new Set(covers.map(cover => cover.path)).size).toBe(9);
    const cards = covers.map(cover => {
      expect(cover.width * 2).toBe(cover.height * 3);
      return getGameImagePath(cover.path, 'card');
    });
    expect(new Set(cards).size).toBe(9);
    expect(cards.reduce((sum, path) => sum + readAssetFile('public' + path).length, 0)).toBeLessThanOrEqual(400_000);
  });

  it('保留填色区域 ID、半透明参照图和未登记的新版本', () => {
    for (const level of catalog.levels) {
      if (level.gameType === 'coloring' || level.gameType === 'shadow-match') {
        const { path } = asset(level.gameType === 'coloring' ? level.regionMapAssetId : level.referenceAssetId);
        expect(getGameImagePath(path)).toBe(path);
      }
    }
    const future = '/assets/themes/cover-patterns-v999.png';
    expect(getGameImagePath(future, 'card')).toBe(future);
    expect(getGameImagePath(future)).toBe(future);
  });

  it('找不同专用局部图覆盖所有主区和附加区的采样边界，其他页面仍可取完整 B 图', () => {
    const manifest = JSON.parse(readAssetFile('art-source/shared/game-images/v001/manifest.json').toString()) as {
      entries: { source: string; role: string; output: string; rectangles?: number[][] }[];
    };
    for (const level of catalog.levels) {
      if (level.gameType !== 'spot-difference') continue;
      const { path, width, height } = asset(level.editedAssetId);
      const overlay = getGameImagePath(path, 'overlay');
      if (overlay === path) continue;
      expect(getGameImagePath(path)).toBe(path);
      const entry = manifest.entries.find(e => e.source === path && e.role === 'overlay');
      expect(entry?.output).toBe(overlay);
      for (const r of level.differences.flatMap(getDifferenceRegions)) {
        // Even a fractional crop may sample the neighboring pixel when zoomed.
        expect(entry?.rectangles?.some(([left, top, right, bottom]) =>
          left <= Math.max(0, Math.floor(r.x * width) - 1) &&
          top <= Math.max(0, Math.floor(r.y * height) - 1) &&
          right >= Math.min(width, Math.ceil((r.x + r.width) * width) + 1) &&
          bottom >= Math.min(height, Math.ceil((r.y + r.height) * height) + 1)), level.id).toBe(true);
      }
    }
  });
});
