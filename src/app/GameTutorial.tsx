import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { readTutorial, tutorialKey, type PlayStep, type TutorialEdition, type TutorialStep } from '../services/game-tutorial';
import '../styles/game-tutorial.css';

interface Tutorial {
  enabled: boolean;
  seen: ReadonlySet<string>;
  remember(...steps: (TutorialStep | 'skip')[]): void;
  replay(): void;
  saveFailed: boolean;
  retrySave(): void;
}

const TutorialContext = createContext<Tutorial | null>(null);

export function useGameTutorial() {
  const tutorial = useContext(TutorialContext);
  if (!tutorial) throw new Error('GameTutorialProvider is missing');
  return tutorial;
}

// Keep failed writes in memory across the walk, the easel and game routes.
export function GameTutorialProvider({ edition, disabled, inWorld, children }: {
  edition: TutorialEdition | null; disabled: boolean; inWorld: boolean; children: ReactNode;
}) {
  const key = edition && tutorialKey(edition);
  const [seen, setSeen] = useState(() => {
    try { return readTutorial(key && localStorage.getItem(key)); }
    catch { return new Set<string>(); }
  });
  const [saveFailed, setSaveFailed] = useState(false);
  const current = useRef(seen);
  const unsaved = useRef(new Set<string>());
  const replacing = useRef(false);
  const enabled = !!edition && !disabled && !seen.has('skip');

  const save = useCallback(() => {
    if (!key) return;
    try {
      const next = replacing.current ? new Set<string>() : readTutorial(localStorage.getItem(key));
      for (const step of unsaved.current) next.add(step);
      localStorage.setItem(key, JSON.stringify([...next]));
      current.current = next;
      unsaved.current.clear();
      replacing.current = false;
      setSaveFailed(false);
    } catch { setSaveFailed(true); }
    setSeen(current.current);
  }, [key]);

  const remember = useCallback((...steps: (TutorialStep | 'skip')[]) => {
    if (!enabled || steps.every(step => current.current.has(step))) return;
    for (const step of steps) unsaved.current.add(step);
    current.current = new Set([...current.current, ...steps]);
    save();
  }, [enabled, save]);

  const replay = useCallback(() => {
    replacing.current = true;
    unsaved.current = new Set(['replay']);
    current.current = new Set(unsaved.current);
    save();
  }, [save]);

  return <TutorialContext.Provider value={{ enabled, seen, remember, replay, saveFailed, retrySave: save }}>
    {saveFailed && !inWorld && <div className="global-notice notice tutorial-save-notice" role="status">
      <p>新手指引的记录暂未保存。</p>
      <button type="button" className="text-link" onClick={save}>重试保存</button>
    </div>}
    {children}
  </TutorialContext.Provider>;
}

export function TutorialSettings() {
  const { enabled, seen, remember, replay } = useGameTutorial();
  const restarted = enabled && seen.size === 1 && seen.has('replay');
  return <div className="setting-row tutorial-settings">
    <div>
      <h2>新手指引</h2>
      <p role="status">{!enabled ? '已跳过。重新开启后，漫游和小游戏会再次显示操作提示。'
        : restarted ? '已重新开启。探索进度和作品都已保留。' : '第一次遇到新操作时显示简短的文字提示。'}</p>
    </div>
    {enabled && !restarted && <button type="button" className="text-link" onClick={replay}>重新显示指引</button>}
    <label className="toggle">
      <input type="checkbox" checked={enabled} onChange={event => event.target.checked ? replay() : remember('skip')} />
      <span className="toggle-track" aria-hidden="true" /><span className="visually-hidden">新手指引</span>
    </label>
  </div>;
}

export function usePlayTutorial(step: PlayStep) {
  const { enabled, seen, remember } = useGameTutorial();
  const finish = useCallback(() => remember(step), [remember, step]);
  return { visible: enabled && !seen.has(step), finish };
}

export function PlayTip({ step, onDismiss, children }: {
  step: PlayStep; onDismiss(): void; children: ReactNode;
}) {
  return <button type="button" className="play-tutorial" data-testid="play-tutorial" data-step={step}
    onClick={onDismiss} title="收起这条指引">
    <span>{children}</span><span className="visually-hidden">，收起这条指引</span><span aria-hidden="true">×</span>
  </button>;
}
