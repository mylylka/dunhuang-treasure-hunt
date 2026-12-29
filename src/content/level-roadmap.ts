import type { ContentCatalog, GameType, Level } from '../types';

/** Editorial plans are separate from validated, playable level content. */
export interface LevelRoadmapEntry {
  id: string;
  themeId: string;
  gameType: GameType;
  title: string;
  plannedDifferenceCount?: number;
  plannedPieceCount?: number;
  puzzleMode?: 'rotation' | 'jigsaw';
  learningFocus: string;
  motif: 'caisson' | 'lotus' | 'scroll' | 'beads' | 'rabbits' | 'colors';
}

export const levelRoadmap: readonly LevelRoadmapEntry[] = [
  { id: 'patterns-intro', themeId: 'patterns', gameType: 'spot-difference', title: '藻井寻踪', plannedDifferenceCount: 5, learningFocus: '中心与外圈', motif: 'caisson' },
  { id: 'patterns-lotus', themeId: 'patterns', gameType: 'spot-difference', title: '莲瓣与团花', plannedDifferenceCount: 5, learningFocus: '花瓣层次', motif: 'lotus' },
  { id: 'patterns-scrolls', themeId: 'patterns', gameType: 'spot-difference', title: '忍冬与卷草', plannedDifferenceCount: 5, learningFocus: '叶形曲线', motif: 'scroll' },
  { id: 'patterns-geometry', themeId: 'patterns', gameType: 'spot-difference', title: '联珠与几何', plannedDifferenceCount: 4, learningFocus: '重复单元', motif: 'beads' },
  { id: 'patterns-rabbits', themeId: 'patterns', gameType: 'spot-difference', title: '三兔与旋转', plannedDifferenceCount: 5, learningFocus: '共用轮廓与方向', motif: 'rabbits' },
  { id: 'patterns-colors', themeId: 'patterns', gameType: 'spot-difference', title: '色彩与层次', plannedDifferenceCount: 6, learningFocus: '冷暖与明暗', motif: 'colors' },
];

export const puzzleRoadmap: readonly LevelRoadmapEntry[] = [
  { id: 'puzzle-lotus-ceiling', themeId: 'patterns', gameType: 'puzzle', title: '莲花平棋', plannedPieceCount: 9, puzzleMode: 'rotation', learningFocus: '旋转拼图', motif: 'caisson' },
  { id: 'puzzle-three-rabbits', themeId: 'patterns', gameType: 'puzzle', title: '三兔飞天', plannedPieceCount: 12, puzzleMode: 'jigsaw', learningFocus: '不规则碎片', motif: 'rabbits' },
  { id: 'puzzle-twin-dragons', themeId: 'patterns', gameType: 'puzzle', title: '双龙藻井', plannedPieceCount: 20, puzzleMode: 'jigsaw', learningFocus: '不规则碎片', motif: 'caisson' },
  { id: 'puzzle-rotation-advanced', themeId: 'patterns', gameType: 'puzzle', title: '旋转进阶', puzzleMode: 'rotation', learningFocus: '旋转拼图', motif: 'colors' },
  { id: 'puzzle-floral-assembly', themeId: 'patterns', gameType: 'puzzle', title: '花叶拼合', puzzleMode: 'jigsaw', learningFocus: '不规则碎片', motif: 'scroll' },
  { id: 'puzzle-caisson-panorama', themeId: 'patterns', gameType: 'puzzle', title: '藻井全景', puzzleMode: 'jigsaw', learningFocus: '不规则碎片', motif: 'lotus' },
];

export type LevelChoice =
  | { id: string; title: string; status: 'available'; level: Level; roadmap?: LevelRoadmapEntry }
  | { id: string; title: string; status: 'planned'; roadmap: LevelRoadmapEntry };

const coloringLevelOrder = new Map<string, number>([
  'coloring-floral-scroll',
  'coloring-lotus-rosette',
  'coloring-deer-medallion',
  'coloring-feitian-lotus',
].map((id, index) => [id, index]));

const shadowMatchLevelOrder = new Map<string, number>([
  'music-apsara-shadow',
  'music-apsara-shadow-ribbons',
  'music-winged-horse-shadow',
].map((id, index) => [id, index]));

// Keep archived level data intact for saved artwork and older links, while
// omitting removed activities and the two rejected roadmap slots from menus.
const hiddenLevelChoiceIds = new Set([
  'coloring-grape-lotus',
  'coloring-grape-pomegranate',
  'coloring-lotus-camellia',
  'coloring-three-rabbits',
  'patterns-colors',
  'puzzle-caisson-panorama',
]);

/** Availability comes only from the actual catalog, never from a roadmap slot. */
export function getLevelChoices(catalog: Pick<ContentCatalog, 'levels'>, themeId: string, gameType: GameType): LevelChoice[] {
  const levels = catalog.levels.filter(level => level.themeId === themeId && level.gameType === gameType
    && !hiddenLevelChoiceIds.has(level.id));
  if (themeId === 'patterns' && gameType === 'coloring') {
    levels.sort((a, b) => (coloringLevelOrder.get(a.id) ?? coloringLevelOrder.size)
      - (coloringLevelOrder.get(b.id) ?? coloringLevelOrder.size));
  }
  if (themeId === 'music' && gameType === 'shadow-match') {
    levels.sort((a, b) => (shadowMatchLevelOrder.get(a.id) ?? shadowMatchLevelOrder.size)
      - (shadowMatchLevelOrder.get(b.id) ?? shadowMatchLevelOrder.size));
  }
  if (gameType === 'hidden-object') levels.sort((a, b) => {
    const first = a.gameType === 'hidden-object' ? a.chapter : undefined;
    const second = b.gameType === 'hidden-object' ? b.chapter : undefined;
    if (!first || !second) return first ? -1 : second ? 1 : 0;
    return first.order - second.order || first.level - second.level;
  });
  const actualById = new Map(levels.map(level => [level.id, level]));
  const plans = [...levelRoadmap, ...puzzleRoadmap].filter(entry => entry.themeId === themeId && entry.gameType === gameType
    && !hiddenLevelChoiceIds.has(entry.id));
  const plannedIds = new Set(plans.map(entry => entry.id));
  return [
    ...plans.map((roadmap): LevelChoice => {
      const level = actualById.get(roadmap.id);
      return level
        ? { id: level.id, title: roadmap.title, status: 'available', level, roadmap }
        : { id: roadmap.id, title: roadmap.title, status: 'planned', roadmap };
    }),
    ...levels.filter(level => !plannedIds.has(level.id)).map((level): LevelChoice => ({
      id: level.id, title: level.title, status: 'available', level,
    })),
  ];
}
