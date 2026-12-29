import { Box3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { TERRAIN_REGIONS } from '../../content/world/terrain-layout-v001';
import { CAMERA_CLEARANCE, type CameraSpace } from '../camera';
import { explorationLookTarget, MAX_EXPLORATION_LOOK } from '../exploration-look';
import type { WorldPoint } from '../types';
import { isStudentRoomPosition, ROOM, roomPoint, roomWorldOrigin } from './layout';

// Cover the threshold from both sides. Outside this strip the original stairs
// have their own camera, including their individual risers.
export function usesStudentCamera(position: WorldPoint): boolean {
  const { x, z } = roomPoint(position);
  return (z >= ROOM.landing && z <= ROOM.landing + 2.5 && Math.abs(x) <= ROOM.doorHalfWidth + 1)
    || isStudentRoomPosition(position);
}

export function createStudentCameraSpace(): CameraSpace {
  const inverse = new Matrix4().makeRotationY(TERRAIN_REGIONS.cliff.yaw)
    .setPosition(roomWorldOrigin.x, roomWorldOrigin.y, roomWorldOrigin.z).invert();
  const box = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => ({
    bounds: new Box3(new Vector3(x1, y1, z1), new Vector3(x2, y2, z2)).expandByScalar(CAMERA_CLEARANCE),
    inverse,
  });
  const { halfWidth: w, height: h, depth: d, doorHalfWidth: door, doorHeight, passage, landing,
    capHalf, capDepth, slope } = ROOM;
  // Align each of the four roof planes with the lower face of a camera box.
  const peak = new Matrix4().makeTranslation(0, -h - slope * capHalf, capDepth).multiply(inverse);
  const run = Math.hypot(1, slope);
  const roof = (x: number, z: number) => ({
    bounds: box(-w * run, 0, -(d - capDepth) * run, w * run, h, capDepth * run).bounds,
    inverse: new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(
      new Vector3(x, 1, z).normalize(), new Vector3(0, 1, 0),
    )).multiply(peak),
  });
  return {
    boxes: [], cylinders: [], subjectHeight: .65,
    orientedBoxes: [
      box(-w, -1, -d, w, 0, passage),
      box(-w, h, -d, w, h + 1, 0),
      roof(-slope, 0), roof(slope, 0), roof(0, -slope), roof(0, slope),
      box(-w, 0, -d - 1, w, h, -d),
      box(-w - 1, 0, -d, -w, h, 0),
      box(w, 0, -d, w + 1, h, 0),
      box(-w, 0, 0, -door, h, passage),
      box(door, 0, 0, w, h, passage),
      box(-door, doorHeight, 0, door, h, passage),
      // The retained exterior porch has a low eave and a timber post at either
      // side of the landing. A rotated or zoomed-out eye can reach both.
      box(-w, 6.8, passage, w, h, landing + 5.1),
      box(-3.4, 0, landing + 4.43, -2.9, 6.8, landing + 4.91),
      box(2.9, 0, landing + 4.43, 3.4, 6.8, landing + 4.91),
    ],
  };
}

export function studentFollowPose(x: number, y: number, z: number, yaw: number) {
  const inside = MathUtils.smoothstep(-roomPoint({ x, z }).z, 0, 6);
  const arm = MathUtils.lerp(4.4, 7, inside);
  const rise = MathUtils.lerp(2.4, 1.25, inside);
  const target = new Vector3(x, y + 1.6, z);
  const position = target.clone().add(new Vector3(Math.sin(yaw) * arm, rise, Math.cos(yaw) * arm));
  return { target, position };
}

// The traveller crosses the doorway several metres before the follow camera.
// When looking up, shorten only the part of the arm still below the lintel.
export function clearStudentLintel(eye: Vector3, target: Vector3, offset: number) {
  if (offset <= .25) return;
  const depth = -roomPoint(target).z;
  if (depth <= 0) return;
  const z = roomPoint(eye).z;
  const clearance = Math.min(.45, depth * .5);
  if (z <= -clearance) return;
  const weight = MathUtils.smoothstep(depth, 0, .65) * MathUtils.smoothstep(offset, .25, .86);
  eye.lerp(target, weight * (z + clearance) / (z + depth));
}

// The full upward gesture frames the crown from the door and allows an almost
// vertical view further inside. Downward and outdoor controls remain unchanged.
export function studentLookTarget(eye: Vector3, target: Vector3, offset: number) {
  const inside = MathUtils.smoothstep(-roomPoint(target).z, 0, 1.2);
  if (offset <= 0 || !inside) return explorationLookTarget(eye, target, offset);
  const ray = target.clone().sub(eye);
  const horizontal = Math.hypot(ray.x, ray.z);
  if (horizontal < .001) return target.clone();
  const base = Math.atan2(ray.y, horizontal);
  const limit = MathUtils.lerp(1.25, Math.PI / 2 - .015, MathUtils.smoothstep(-roomPoint(eye).z, 0, 7));
  const pitch = MathUtils.lerp(Math.min(1.28, base + offset),
    MathUtils.lerp(base, limit, offset / MAX_EXPLORATION_LOOK), inside);
  const scale = ray.length() * Math.cos(pitch) / horizontal;
  return new Vector3(eye.x + ray.x * scale, eye.y + ray.length() * Math.sin(pitch), eye.z + ray.z * scale);
}
