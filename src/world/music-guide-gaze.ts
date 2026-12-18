import * as THREE from 'three';

const degrees = Math.PI / 180;
const up = new THREE.Vector3(0, 1, 0);

/** An additive look layered over the current outfit's authored animation. */
export function createMusicGuideGaze(model: THREE.Object3D) {
  let head: THREE.Bone | undefined, neck: THREE.Bone | undefined;
  model.traverse(object => {
    if (!(object instanceof THREE.Bone)) return;
    // GLTFLoader strips the colon from the Mixamo joint names.
    if (/^(?:mixamorig:?)?Head$/.test(object.name)) head = object;
    if (/^(?:mixamorig:?)?Neck$/.test(object.name)) neck = object;
  });
  if (!head) return null;
  const joints = (neck ? [neck, head] : [head]).map(bone => ({
    bone, base: new THREE.Quaternion(),
  }));
  const direction = new THREE.Vector3(), right = new THREE.Vector3();
  const parentRotation = new THREE.Quaternion(), yawRotation = new THREE.Quaternion();
  const rotation = new THREE.Quaternion(), localRotation = new THREE.Quaternion();
  let pitch = 0, yaw = 0, applied = false;

  function restore() {
    if (!applied) return;
    for (const { bone, base } of joints) bone.quaternion.copy(base);
    applied = false;
  }

  return {
    restore,
    reset() {
      restore();
      pitch = yaw = 0;
    },
    update(target: THREE.Vector3, heading: number, speed: number, talking: boolean, dt: number) {
      head!.getWorldPosition(direction);
      direction.subVectors(target, direction);
      const distance = Math.hypot(direction.x, direction.z);
      const relativeYaw = Math.atan2(-direction.x, -direction.z) - heading;
      const yawToTraveler = Math.atan2(Math.sin(relativeYaw), Math.cos(relativeYaw));
      const attention = (1 - THREE.MathUtils.smoothstep(distance, 2.4, 5))
        * (1 - THREE.MathUtils.smoothstep(Math.abs(yawToTraveler), 45 * degrees, 96 * degrees))
        * (1 - THREE.MathUtils.smoothstep(Math.abs(direction.y), .95, 1.45));
      const restingPitch = (speed > 4 ? 2 : 4) * degrees;
      const towardTraveler = THREE.MathUtils.clamp(
        Math.atan2(direction.y, Math.max(distance, .65)) * (talking ? .9 : .65),
        restingPitch, (talking ? 16 : 12) * degrees,
      );
      const pitchGoal = THREE.MathUtils.lerp(restingPitch, towardTraveler, attention);
      const yawGoal = THREE.MathUtils.clamp(yawToTraveler, -16 * degrees, 16 * degrees) * attention
        * (talking || speed < .05 ? .8 : .4);
      const blend = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
      pitch = THREE.MathUtils.lerp(pitch, pitchGoal, blend);
      yaw = THREE.MathUtils.lerp(yaw, yawGoal, blend);

      right.set(Math.cos(heading + yaw), 0, -Math.sin(heading + yaw));
      for (const [index, { bone, base }] of joints.entries()) {
        if (!bone.parent) continue;
        base.copy(bone.quaternion);
        const weight = joints.length === 1 ? 1 : index === 0 ? .25 : .75;
        bone.parent.getWorldQuaternion(parentRotation);
        rotation.setFromAxisAngle(right, pitch * weight)
          .multiply(yawRotation.setFromAxisAngle(up, yaw * weight));
        localRotation.copy(parentRotation).invert().multiply(rotation).multiply(parentRotation);
        bone.quaternion.premultiply(localRotation).normalize();
      }
      applied = true;
    },
    inspect: () => ({ pitch, yaw }),
  };
}
