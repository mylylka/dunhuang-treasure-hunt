import { useEffect, useState } from 'react';
import { fromTerrainPoint, TERRAIN_ANCHORS, TERRAIN_SPAWN } from '../content/world/terrain-layout-v001';
import { loadFirstGallery, subscribeFirstGallery } from '../services/first-gallery';
import { firstGalleryTasks } from '../services/gallery-tasks';
import { hasFirstGalleryTutorial } from '../services/game-tutorial';
import type { WorldSnapshot } from '../world/types';
import { useGameTutorial } from './GameTutorial';

const gate = fromTerrainPoint('courtyard', TERRAIN_ANCHORS.courtyardGate);
const spawn = fromTerrainPoint('courtyard', TERRAIN_SPAWN);

function completedTasks() {
  return firstGalleryTasks(loadFirstGallery().data).filter(task => task.complete).length;
}

export function useFirstGalleryTutorial({ enabled, active, inGallery, snapshot }: {
  enabled: boolean; active: boolean; inGallery: boolean; snapshot: WorldSnapshot;
}) {
  const tutorial = useGameTutorial();
  const { seen, remember } = tutorial;
  const [taskCount, setTaskCount] = useState(() => enabled ? completedTasks() : 0);
  const [returningPlayer] = useState(() => taskCount > 0 && !hasFirstGalleryTutorial(seen));

  const guiding = enabled && tutorial.enabled && !returningPlayer;
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setTaskCount(completedTasks());
    const unsubscribe = subscribeFirstGallery(refresh);
    refresh();
    return unsubscribe;
  }, [enabled]);

  const { x, z } = fromTerrainPoint('courtyard', snapshot.checkpoint.position);
  const gateApproach = Math.abs(x - gate.x) < 4 && z >= gate.z && z < spawn.z + 2;
  const crossedGate = Math.abs(x - gate.x) < 4 && z < gate.z;
  const moved = Math.hypot(x - spawn.x, z - spawn.z) >= .9;
  const turned = Math.hypot(snapshot.manualCameraTurn ?? 0, snapshot.caveLook ?? 0) >= Math.PI / 15;
  const visible = guiding && active;
  const walking = !seen.has('walk');
  const looking = !seen.has('look');
  const gallery = snapshot.gallery;
  const atCaisson = gallery?.nearby === 'caisson';
  const observingCaisson = !!(gallery?.caissonAssist || gallery?.caissonOffer);

  useEffect(() => {
    if (!visible || (!walking && !looking)) return;
    if (crossedGate) remember('walk', 'look');
    else if (gateApproach && moved && walking) remember('walk');
    else if (gateApproach && !walking && turned) remember('look');
  }, [visible, walking, looking, crossedGate, gateApproach, moved, turned, remember]);
  useEffect(() => {
    if (guiding && atCaisson && observingCaisson) remember('caisson');
  }, [guiding, atCaisson, observingCaisson, remember]);

  const invitation = gallery?.easelInvitation || gallery?.mural?.phase === 'invite';
  const tasks = visible && inGallery && taskCount === 1 && !seen.has('tasks') && !invitation && !gallery?.cue && !observingCaisson;
  useEffect(() => {
    if (!tasks) return;
    const timeout = window.setTimeout(() => remember('tasks'), 12000);
    return () => window.clearTimeout(timeout);
  }, [tasks, remember]);

  return {
    approach: visible && gateApproach ? walking ? 'walk' : looking ? 'look' : null : null,
    interaction: visible && !!invitation && !seen.has('interact'),
    caisson: visible && atCaisson && !observingCaisson && !seen.has('caisson'),
    tasks, firstComplete: taskCount === 3,
  } as const;
}
