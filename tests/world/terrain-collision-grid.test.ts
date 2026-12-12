import { expect, it } from 'vitest';
import { OASIS_OBSTACLES } from '../../src/world/desert-oasis-obstacles-v013';
import { PLAYER_RADIUS, isWalkable } from '../../src/world/movement';
import { COMPOSED_CONNECTED_TERRAIN_PLAYER_COLLIDERS, TERRAIN_BOUNDS, TERRAIN_ROUTES, terrainCollisionCandidates } from '../../src/world/terrain-rules-v001';

it('matches the unfiltered collision scan along both roads, cell edges and obstacle boundaries', () => {
  const all = [...OASIS_OBSTACLES, ...COMPOSED_CONNECTED_TERRAIN_PLAYER_COLLIDERS];
  const points = TERRAIN_ROUTES.flatMap(route => route.points.map(({x,z}) => ({x,z})));
  for (let x = -72; x <= 424; x += 8) for (let z = -120; z <= 184; z += 8) points.push({x,z});
  for (const box of all) {
    const r = PLAYER_RADIUS + (box.padding ?? 0);
    for (const e of [-.001,0,.001]) {
      points.push({x:box.minX-r+e,z:(box.minZ+box.maxZ)/2}, {x:(box.minX+box.maxX)/2,z:box.maxZ+r+e});
    }
  }
  const mismatch = points.find(p => isWalkable(p, all, TERRAIN_BOUNDS) !== isWalkable(p, terrainCollisionCandidates(p), TERRAIN_BOUNDS));
  expect(mismatch).toBeUndefined();
});
