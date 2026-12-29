import { useEffect } from 'react';
import type { JourneyStep } from '../services/game-tutorial';
import { journeyStep, type JourneyContext } from '../world/journey-tutorial';
import { useGameTutorial } from './GameTutorial';

const messages: Record<JourneyStep, string> = {
  'to-music': '沿石板路去月牙泉旁的乐舞坊。想玩小游戏，点「游戏世界」。',
  'music-court': '穿过前庭，走进乐舞坊。二楼有乐器可以试听。',
  'music-stairs': '从正门进来，楼梯在右后方。走近楼梯，点「上楼」。',
  instrument: '点一件乐器，听听它的声音。',
  flying: '走近前庭右侧的飞天壁画，点「唤醒飞天壁画」。',
  'to-mogao': '沿石板路前往九层楼。点右下角的地图查看路线。',
  'ground-story': '一楼两侧各有一幅壁画。走近壁画，点按钮看故事。',
  'mogao-stairs': '靠近楼梯，点「上楼」去二楼绘世厅。再往上是佛法厅。',
  'mural-story': '点壁画或题名看故事。一楼和二楼的故事都记在「任务」里。',
  exhibit: '点墙上的展品看大图。再点一下画面，回到展厅。',
};

export function useJourneyTutorial(context: JourneyContext & {
  enabled: boolean; active: boolean; interaction: JourneyStep | null;
}) {
  const { enabled, seen, remember } = useGameTutorial();
  const { snapshot, interaction, compact } = context;
  const guiding = enabled && context.enabled && context.firstComplete;
  const floor = snapshot.checkpoint.walkSurface;
  const gallery = snapshot.currentGallery;
  useEffect(() => {
    if (!guiding) return;
    if (gallery === 'music') {
      if (floor === 'music-floor-2' || floor === 'music-gallery') remember('to-music', 'music-court', 'music-stairs');
      else if (floor === 'music-floor-1') remember('to-music', 'music-court');
      else remember('to-music');
    } else if (!compact && gallery === 'mogao') {
      if (floor === 'hall-a' || floor === 'hall-b') remember('to-mogao', 'mogao-stairs');
      else remember('to-mogao');
    }
  }, [guiding, gallery, floor, compact, remember]);
  useEffect(() => {
    if (guiding && interaction) remember(interaction);
  }, [guiding, interaction, remember]);

  return guiding && context.active ? journeyStep(context, seen) : null;
}

export function JourneyTutorial({ step, mouseLook }: { step: JourneyStep; mouseLook?: boolean }) {
  const { remember } = useGameTutorial();
  return <aside className="world-tutorial-approach world-tutorial-journey" data-testid="world-tutorial-journey" data-step={step}>
    <p role="status">{mouseLook && <span className="world-desktop-help">按 Tab 唤出光标。</span>}{messages[step]}</p>
    <button type="button" onClick={() => remember(step)}>知道了</button>
  </aside>;
}

export function JourneyReview({ gallery, compact, firstComplete }: {
  gallery: JourneyContext['snapshot']['currentGallery'] | null; compact: boolean; firstComplete: boolean;
}) {
  if (gallery === 'music') return <p>{compact
    ? '从一楼正门往右后方走，靠近楼梯点「上楼」。点二楼的乐器可以试听。'
    : '在前庭和小导游交谈、唤醒飞天壁画。到二楼点乐器试听，打开「任务」查漏掉的乐器。'}</p>;
  if (gallery === 'mogao') return <p>一楼和二楼绘世厅都有壁画故事。三楼佛法厅可以点开展品。打开「任务」查看还缺哪一项。</p>;
  if (firstComplete) return <p>沿石板路去月牙泉旁的乐舞坊。点「游戏世界」可以选择已开启的小游戏。</p>;
  return <p>走到藻井下可以点「抬头看看」。想找下一处探索目标，可以打开右上角的「任务」。</p>;
}
