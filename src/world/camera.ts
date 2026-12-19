import * as THREE from 'three';
import { WORLD_COLLIDERS } from './movement';
import { FOLLOW_CAMERA_DISTANCE } from './layout';
import courtyardProps from '../content/world/courtyard-props.json';

export { FOLLOW_CAMERA_DISTANCE } from './layout';

export interface CameraBoxDefinition { id: string; min: number[]; max: number[] }
export const COURTYARD_CAMERA_BOXES: readonly CameraBoxDefinition[] = courtyardProps.cameraBoxes;

// Exported model-piece bounds include the real low caisson, brackets and gate eaves.
// Ground and stair meshes are excluded: they support the player rather than block sight.
export const WORLD_CAMERA_OBSTACLES = [
  ...WORLD_COLLIDERS.filter(box => !box.circle).map(box => new THREE.Box3(
    new THREE.Vector3(box.minX, -.2, box.minZ), new THREE.Vector3(box.maxX, box.height, box.maxZ),
  )),
  ...COURTYARD_CAMERA_BOXES.map(box => new THREE.Box3(
    new THREE.Vector3(...box.min as [number, number, number]),
    new THREE.Vector3(...box.max as [number, number, number]),
  )),
];
export interface CameraCylinder { id: string; x: number; z: number; radius: number; minY: number; maxY: number }
export const WORLD_CAMERA_CYLINDERS: readonly CameraCylinder[] = WORLD_COLLIDERS.flatMap(box => box.circle
  ? [{ id: box.id ?? 'prop', ...box.circle, minY: -.2, maxY: box.height }] : []);
export const CAMERA_CLEARANCE = .24;

/** Nearest intersection with a finite cylinder, including its top and bottom caps. */
export function intersectCameraCylinder(ray: THREE.Ray, cylinder: CameraCylinder, padding = 0): number | null {
  const radius = cylinder.radius + padding;
  const minY = cylinder.minY - padding, maxY = cylinder.maxY + padding;
  const x = ray.origin.x - cylinder.x, z = ray.origin.z - cylinder.z;
  const { x: dx, y: dy, z: dz } = ray.direction;
  if (x * x + z * z <= radius * radius && ray.origin.y >= minY && ray.origin.y <= maxY) return 0;
  let nearest = Infinity;
  const a = dx * dx + dz * dz;
  const b = 2 * (x * dx + z * dz);
  const c = x * x + z * z - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (a > 1e-12 && discriminant >= 0) {
    const root = Math.sqrt(discriminant);
    for (const distance of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
      const y = ray.origin.y + dy * distance;
      if (distance >= 0 && y >= minY && y <= maxY) nearest = Math.min(nearest, distance);
    }
  }
  if (Math.abs(dy) > 1e-12) {
    for (const y of [minY, maxY]) {
      const distance = (y - ray.origin.y) / dy;
      if (distance >= 0 && (x + dx * distance) ** 2 + (z + dz * distance) ** 2 <= radius * radius) {
        nearest = Math.min(nearest, distance);
      }
    }
  }
  return Number.isFinite(nearest) ? nearest : null;
}
const cameraBoxes = WORLD_CAMERA_OBSTACLES.map(box => box.clone().expandByScalar(CAMERA_CLEARANCE));
export interface CameraSpace {
  boxes: readonly THREE.Box3[];
  /** Rigid region transforms keep rotated walls exact instead of expanding AABBs. */
  orientedBoxes?: readonly { bounds:THREE.Box3; inverse:THREE.Matrix4 }[];
  cylinders: readonly CameraCylinder[];
  shelters?: readonly (readonly [number,number,number,number])[];
  landmarkFraming?: { bounds: readonly [number,number,number,number]; targetLift: number };
  subjectHeight?: number;
}
const defaultSpace: CameraSpace = { boxes: cameraBoxes, cylinders: WORLD_CAMERA_CYLINDERS };
const ARM_RETREAT = .04;
// A wall just beyond the desired eye can still shorten the arm. Keep a
// millimetre of slack for the rigid world-to-venue conversion at either end.
const ARM_MARGIN = ARM_RETREAT + .001;

/** Sweep a small camera volume, not merely its centre, from a valid player anchor. */
export function clearCameraPosition(target: THREE.Vector3, desired: THREE.Vector3, space: CameraSpace = defaultSpace): THREE.Vector3 {
  const direction = desired.clone().sub(target);
  let distance = direction.length();
  if (distance < .00001) return desired.clone();
  const ray = new THREE.Ray(target, direction.normalize());
  const intersection = new THREE.Vector3();
  const sweep = new THREE.Box3();
  if (space.boxes.length) sweep.expandByPoint(target).expandByPoint(desired).expandByScalar(ARM_MARGIN);
  for (const box of space.boxes) {
    if (!sweep.intersectsBox(box)) continue;
    // A contained target can occur only with an invalid/stale anchor. Do not jump
    // to the far exit of a solid and pretend that it is a clear line of sight.
    if (box.containsPoint(target)) { distance = 0; break; }
    const hit = ray.intersectBox(box, intersection);
    if (hit) distance = Math.min(distance, Math.max(0, target.distanceTo(hit) - ARM_RETREAT));
  }
  // All walls of a venue share one rigid transform. Reuse its ray without
  // mutating the world ray or changing the order of intersection tests.
  let lastInverse: THREE.Matrix4 | undefined;
  let localRay: THREE.Ray | undefined;
  for (const item of space.orientedBoxes ?? []) {
    if (!localRay || item.inverse !== lastInverse) {
      localRay ??= new THREE.Ray();
      localRay.copy(ray).applyMatrix4(item.inverse);
      sweep.makeEmpty().expandByPoint(localRay.origin).expandByPoint(localRay.at(distance, intersection)).expandByScalar(ARM_MARGIN);
      lastInverse = item.inverse;
    }
    if (!sweep.intersectsBox(item.bounds)) continue;
    if(item.bounds.containsPoint(localRay.origin)){distance=0;break;}
    const hit=localRay.intersectBox(item.bounds,intersection);
    // Region matrices contain rotation and translation only, so ray distances
    // are identical in local metres and world metres.
    if(hit)distance=Math.min(distance,Math.max(0,localRay.origin.distanceTo(hit)-ARM_RETREAT));
  }
  // A hit can shorten the arm by a further .04 m even past its endpoint.
  const reach = CAMERA_CLEARANCE + ARM_MARGIN;
  const minX = Math.min(target.x, desired.x) - reach, maxX = Math.max(target.x, desired.x) + reach;
  const minZ = Math.min(target.z, desired.z) - reach, maxZ = Math.max(target.z, desired.z) + reach;
  for (const cylinder of space.cylinders) {
    if (cylinder.x + cylinder.radius < minX || cylinder.x - cylinder.radius > maxX ||
        cylinder.z + cylinder.radius < minZ || cylinder.z - cylinder.radius > maxZ) continue;
    const hit = intersectCameraCylinder(ray, cylinder, CAMERA_CLEARANCE);
    if (hit !== null) distance = Math.min(distance, Math.max(0, hit - ARM_RETREAT));
  }
  return target.clone().addScaledVector(direction, distance);
}

function areaBlend(x: number, z: number, minX: number, maxX: number, minZ: number, maxZ: number) {
  const edge = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
  return THREE.MathUtils.smoothstep(edge, -2.5, 1);
}

export function followCameraPose(x: number, y: number, z: number, yaw: number, space: CameraSpace = defaultSpace) {
  // Anticipate the doorway and hall while the camera is still outside them.
  // A low shoulder view keeps both the traveler and the route below lintels.
  const sheltered = Math.max(areaBlend(x, z, -16, -8, -7, 7), areaBlend(x, z, -20.5, -3.5, -24, -10),
    ...(space.shelters ?? []).map(bounds=>areaBlend(x,z,...bounds)));
  // A tall landmark needs a slightly higher aim while approaching; keep the
  // camera height and ordinary controls, and blend back beneath its porch.
  const lift = space.landmarkFraming ? areaBlend(x,z,...space.landmarkFraming.bounds)*space.landmarkFraming.targetLift*(1-sheltered) : 0;
  const target = new THREE.Vector3(x, y + 1.8 - sheltered * .35 + lift, z);
  const arm = FOLLOW_CAMERA_DISTANCE - sheltered * 3.5;
  const rise = 2.7 - sheltered * 1.1 - lift;
  const subjectTarget=space.subjectHeight===undefined?undefined:new THREE.Vector3(x,y+space.subjectHeight,z);
  const candidate = (angle: number, length: number, height: number) => clearSubjectPosition(target,
    clearCameraPosition(target,target.clone().add(new THREE.Vector3(Math.sin(angle) * length, height, Math.cos(angle) * length)),space),space,subjectTarget);
  let position = candidate(yaw, arm, rise);
  // Near a wall/pillar, try a low shoulder offset before collapsing into the avatar.
  // Prefer the user's yaw whenever it still leaves a readable third-person view.
  if (position.distanceTo(target) < 3.8) {
    let score = position.distanceTo(target);
    for (const offset of [0, -.45, .45, -.9, .9, -1.35, 1.35]) {
      const alternative = candidate(yaw + offset, Math.min(arm, 5.7), .85);
      const nextScore = alternative.distanceTo(target) - Math.abs(offset) * .85;
      if (nextScore > score + .05) { position = alternative; score = nextScore; }
    }
  }
  if(subjectTarget&&lift>0){
    // Once the wall shortens the camera arm, frame the whole traveler rather
    // than retaining the distant-building aim and cropping their feet.
    target.y-=(lift+.25)*(1-THREE.MathUtils.smoothstep(position.distanceTo(target),5.5,8.5));
  }
  return { target, position, subjectTarget };
}

/** A high wall can hide the body even when the raised look-at anchor is clear. */
function clearSubjectPosition(target:THREE.Vector3, position:THREE.Vector3, space:CameraSpace, subject?:THREE.Vector3) {
  if(!subject)return position;
  const full=subject.distanceTo(position);
  if(full<.001)return position;
  const clear=clearCameraPosition(subject,position,space).distanceTo(subject);
  return clear<full-.001?target.clone().lerp(position,Math.max(0,clear/full-.015)):position;
}

/** Apply after easing: an interpolation between two safe poses can cross a beam. */
export function settleFollowCamera(target: THREE.Vector3, interpolated: THREE.Vector3, desired: THREE.Vector3, space: CameraSpace = defaultSpace, subject?: THREE.Vector3) {
  const safe = clearSubjectPosition(target,clearCameraPosition(target, interpolated, space),space,subject);
  // Retreat from a new obstruction immediately, then ease out on subsequent frames.
  return safe.distanceTo(target) < 3.4 && desired.distanceTo(target) > safe.distanceTo(target) + .8
    ? clearSubjectPosition(target,clearCameraPosition(target, desired, space),space,subject) : safe;
}

export function caissonCameraPose() {
  return { position: new THREE.Vector3(-12, 1.3, -10), target: new THREE.Vector3(-12, 4.75, -17.3) };
}
