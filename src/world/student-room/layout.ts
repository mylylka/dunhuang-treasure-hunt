import { fromTerrainPoint, TERRAIN_ANCHORS, toTerrainPoint } from '../../content/world/terrain-layout-v001';
import { PLAYER_RADIUS } from '../movement';
import type { WorldPoint } from '../types';

// Local metres. The origin is on the floor just inside the doorway, facing -Z.
// Only the exterior landing anchors this room. It has no cave floor or level IDs.
const door = fromTerrainPoint('cliff', TERRAIN_ANCHORS.cliffDoor);
export const ROOM = {
  halfWidth: 14, depth: 25, height: 39.2,
  capHalf: 2, capDepth: 17, slope: 1.25,
  doorHalfWidth: 3.04, doorHeight: 6.28, passage: 9.6,
  landing: 10, // outer threshold on the retained landing
} as const;

// Four planes meet a square, flat crown. Its centre is 8 m from the rear wall.
export function vaultHeight(x: number, z: number): number {
  const { height, capDepth, capHalf, slope } = ROOM;
  return height - slope * Math.max(0, Math.abs(x) - capHalf, Math.abs(z + capDepth) - capHalf);
}

export const roomOrigin = { x: door.x, y: door.y + .024, z: door.z - ROOM.landing };
export const roomWorldOrigin = toTerrainPoint('cliff', roomOrigin);

export function roomPoint(position: WorldPoint): WorldPoint {
  const p = fromTerrainPoint('cliff', position);
  return { x: p.x - roomOrigin.x, z: p.z - roomOrigin.z };
}

export function worldPointInRoom({ x, z }: WorldPoint): WorldPoint {
  const p = toTerrainPoint('cliff', { x: roomOrigin.x + x, z: roomOrigin.z + z });
  return { x: p.x, z: p.z };
}

const threshold = ROOM.landing + PLAYER_RADIUS;
const epsilon = 1e-6;
function fitsRoom(x: number, z: number): boolean {
  return Math.abs(x) <= ROOM.halfWidth - PLAYER_RADIUS + epsilon
    && z >= -ROOM.depth + PLAYER_RADIUS - epsilon
    && (z <= -PLAYER_RADIUS + epsilon || Math.abs(x) <= ROOM.doorHalfWidth - PLAYER_RADIUS + epsilon);
}

export function isStudentRoomPosition(position: WorldPoint): boolean {
  const { x, z } = roomPoint(position);
  return z <= threshold + epsilon && fitsRoom(x, z);
}

/** Hand motion back to the outdoor solver on the flat landing. Resolve the two
 * axes in the room's own frame, so diagonal movement slides along its walls. */
export function moveInStudentRoom(position: WorldPoint, delta: WorldPoint): WorldPoint | undefined {
  const start = roomPoint(position);
  const travel = Math.hypot(delta.x, delta.z);
  if (!Number.isFinite(travel) || !travel) return isStudentRoomPosition(position) ? position : undefined;
  if (start.z - travel > threshold + epsilon) return;
  const end = roomPoint({ x: position.x + delta.x, z: position.z + delta.z });
  if (start.z > threshold + epsilon) {
    if (end.z > threshold || Math.abs(start.x) > ROOM.doorHalfWidth + PLAYER_RADIUS) return;
  } else if (!fitsRoom(start.x, start.z)) return;
  const count = Math.ceil(travel / (PLAYER_RADIUS / 3));
  const steps = Math.min(count, 128);
  const dx = (end.x - start.x) / count, dz = (end.z - start.z) / count;
  let { x, z } = start;
  for (let i = 0; i < steps; i++) {
    if (z > threshold || fitsRoom(x + dx, z)) x += dx;
    if (z + dz > threshold || fitsRoom(x, z + dz)) z += dz;
  }
  return worldPointInRoom({ x, z });
}
