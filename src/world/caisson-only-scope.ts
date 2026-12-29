import { fromTerrainPoint, lakeMayBeWithin, lakeSignedDistance, TERRAIN_ANCHORS, TERRAIN_ROUTES } from '../content/world/terrain-layout-v001';
import musicInteriorLayout from '../content/world/music-interior-v005.json';
import { PLAYER_RADIUS } from './movement';
import type { WorldPoint } from './types';

/** Retain the courtyard and its doorstep, including the ordinary spawn. */
export function isCaissonOnlyWalkable(point: WorldPoint): boolean {
  const local = fromTerrainPoint('courtyard', point);
  return local.x >= -25 && local.x <= 1 && local.z >= -25 && local.z <= 8;
}

const musicRoute = TERRAIN_ROUTES.find(route => route.id === 'courtyard-to-valley')!;
const shoulderWidth = musicRoute.width / 2 + 5;
const musicGate = fromTerrainPoint('music', TERRAIN_ANCHORS.musicGate);
const musicCourt = musicInteriorLayout.bounds;
const towerFoot = fromTerrainPoint('music', TERRAIN_ANCHORS.cliffStairFoot);
const towerDoor = fromTerrainPoint('cliff', TERRAIN_ANCHORS.cliffDoor);
const approachMargin = musicGate.x - musicCourt.minX;
// The two routes share their final 14 metres from the fork to the courtyard gate.
const musicForkDepth = musicGate.z + 14;
const lakeClearance = PLAYER_RADIUS + .35;
const musicRouteSegments = musicRoute.points.slice(1).map((end, index) => {
  const start = musicRoute.points[index];
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  return { start, dx, dz, lengthSquared: dx * dx + dz * dz };
});

/** Outdoor extent of the first-to-second route. The usual terrain movement still checks solids and slope. */
export function isCoWorkMusicRouteWalkable(point: WorldPoint): boolean {
  return isCoWorkOutdoorWalkable(point, false);
}

/** The temporary route includes the sand on both sides of the road, up to the closed facade. */
export function isCoWorkOutdoorWalkable(point: WorldPoint, previewTower: boolean): boolean {
  const music = fromTerrainPoint('music', point);
  if (music.x >= musicCourt.minX && music.x <= musicCourt.maxX && music.z >= musicCourt.minZ && music.z < musicCourt.maxZ - .001) return false;
  if (lakeMayBeWithin(point.x, point.z, lakeClearance) && lakeSignedDistance(point.x, point.z) < lakeClearance - .00001) return false;
  if (previewTower && music.z >= musicGate.z && music.x >= musicCourt.minX - 6 && music.x <= towerFoot.x + approachMargin) {
    return fromTerrainPoint('cliff', point).z >= towerDoor.z + PLAYER_RADIUS;
  }

  // Leave room to approach the western (inner) bank on the Pavilion side of the lake.
  const pastFork = music.z > musicForkDepth + .2;
  if (pastFork && music.x > musicGate.x) return false;
  if (!pastFork && music.x >= musicCourt.minX - 6 && music.x <= 87 && music.z >= musicCourt.minZ - 6) return true;
  return musicRouteSegments.some(({ start, dx, dz, lengthSquared }) => {
    const x = point.x - start.x;
    const z = point.z - start.z;
    const progress = Math.max(0, Math.min(1, (x * dx + z * dz) / lengthSquared));
    return (x - dx * progress) ** 2 + (z - dz * progress) ** 2 <= shoulderWidth ** 2;
  });
}
