import { getAssetUrl } from '../content';
import { getLevelChoices } from '../content/level-roadmap';
import type { ContentCatalog, GameType, ThemeDefinition } from '../types';
import '../styles/selection.css';

export interface GameSelectScreenProps {
  catalog: ContentCatalog;
  theme: ThemeDefinition;
  onBack: () => void;
  hrefForGame: (type: GameType) => string;
}

const names: Record<GameType, string> = {
  'spot-difference': '找不同', puzzle: '拼图', coloring: '填色',
  'hidden-object': '计时找物', 'shadow-match': '影子配对',
};

function GamePreview({ catalog, theme, type, thumbnailId }: {
  catalog: ContentCatalog; theme: ThemeDefinition; type: GameType; thumbnailId?: string;
}) {
  const useLevelCover = type === 'coloring' || type === 'puzzle' || type === 'shadow-match';
  const image = getAssetUrl(catalog, useLevelCover && thumbnailId ? thumbnailId : theme.coverAssetId, 'card');
  return <div className={`game-choice-picture preview-${type}`}>
    <img src={image} alt="" draggable={false} />
    {type === 'spot-difference' && <span className="difference-preview-marks" aria-hidden="true"><i /><i /></span>}
    {type === 'puzzle' && <span className="puzzle-preview-grid" aria-hidden="true" />}
    {type === 'coloring' && <img className="coloring-preview-overlay" src={image} alt="" draggable={false} />}
  </div>;
}

export function GameSelectScreen({ catalog, theme, onBack, hrefForGame }: GameSelectScreenProps) {
  return <div className="page selection-screen game-select-screen">
    <header className="selection-topbar">
      <button className="selection-back" type="button" onClick={onBack} aria-label="返回上一级">
        <img src={getAssetUrl(catalog, 'icon-back')} alt="" /><span>返回</span>
      </button>
      <h1>选择游戏</h1>
    </header>
    <div className="game-choice-stage">
      <div className="game-choice-grid" data-game-count={theme.allowedGameTypes.length} aria-label={`${theme.title}小游戏`}>
        {theme.allowedGameTypes.map(type => {
          const available = getLevelChoices(catalog, theme.id, type).find(choice => choice.status === 'available');
          const content = <><GamePreview catalog={catalog} theme={theme} type={type} thumbnailId={available?.level.thumbnailAssetId} /><h2>{names[type]}</h2>{!available && <span className="selection-state">未开放</span>}</>;
          return available
            ? <a key={type} className={`game-choice-card game-choice-${type}`} href={hrefForGame(type)}>{content}</a>
            : <button key={type} className={`game-choice-card game-choice-${type}`} type="button" disabled>{content}</button>;
        })}
      </div>
    </div>
  </div>;
}
