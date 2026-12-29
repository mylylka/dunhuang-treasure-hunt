import { describe, expect, it } from 'vitest';
import { Raycaster, Vector3 } from 'three';
import { TERRAIN_ANCHORS, TERRAIN_REGIONS, TERRAIN_SPAWN } from '../../src/content/world/terrain-layout-v001';
import { CAMERA_CLEARANCE, settleFollowCamera } from '../../src/world/camera';
import { sanitizeCoWorkMusicCheckpoint } from '../../src/world/connected-gallery-session';
import { explorationLookTarget, MAX_EXPLORATION_LOOK } from '../../src/world/exploration-look';
import { zoomFollowPose } from '../../src/world/follow-camera-zoom';
import { PLAYER_RADIUS } from '../../src/world/movement';
import { defaultWorldCheckpoint } from '../../src/world/session';
import { clearStudentLintel, createStudentCameraSpace, studentFollowPose, studentLookTarget, usesStudentCamera } from '../../src/world/student-room/camera';
import {
  isStudentRoomPosition, moveInStudentRoom, ROOM, roomPoint, roomWorldOrigin, vaultHeight, worldPointInRoom,
} from '../../src/world/student-room/layout';
import { createStudentRoom } from '../../src/world/student-room/scene';
import { terrainSurfaceHeight } from '../../src/world/terrain-rules-v001';
import type { WorldPoint } from '../../src/world/types';

const at = (x: number, z: number) => worldPointInRoom({ x, z });
function walk(start: WorldPoint, destination: WorldPoint) {
  const delta = { x: destination.x - start.x, z: destination.z - start.z };
  const next = moveInStudentRoom(start, delta);
  if (!next) throw new Error('Expected the student room to handle this step');
  return next;
}

describe('Co-Work 九层楼学生空间', () => {
  it('门洞接平外台基，走过原大佛位置再从同一扇门返回', () => {
    expect(roomPoint(TERRAIN_ANCHORS.cliffDoor).z).toBeCloseTo(ROOM.landing);
    expect(roomWorldOrigin.y).toBeCloseTo(terrainSurfaceHeight(TERRAIN_ANCHORS.cliffDoor));
    const start = at(0, ROOM.landing + 1);
    const entry = walk(start, at(0, ROOM.landing));
    const deep = walk(walk(entry, at(0, -8)), at(0, -23));
    expect(roomPoint(deep).z).toBeCloseTo(-23);
    const exit = walk(walk(deep, entry), start);
    expect(roomPoint(exit).z).toBeCloseTo(ROOM.landing + 1);
    expect(moveInStudentRoom(exit, { x: 0, z: -.5 })).toBeUndefined();
    expect(isStudentRoomPosition(TERRAIN_ANCHORS.cliffStairFoot)).toBe(false);
  });

  it('平层四周可达，墙面和门洞两侧不会穿越，斜走仍能沿墙移动', () => {
    for (const x of [-13.2, -5, 0, 5, 13.2]) {
      const p = walk(at(x, -.8), at(x, -24.2));
      expect(roomPoint(p).z).toBeCloseTo(-24.2);
      expect(roomPoint(walk(p, at(x, -33))).z).toBeGreaterThanOrEqual(-ROOM.depth + PLAYER_RADIUS - .001);
    }
    for (const side of [-1, 1]) {
      const stopped = roomPoint(walk(at(0, -14), at(side * 15, -5)));
      expect(Math.abs(stopped.x)).toBeLessThanOrEqual(ROOM.halfWidth - PLAYER_RADIUS + .001);
      expect(stopped.z).toBeCloseTo(-5);
      expect(roomPoint(walk(at(side * 6, -2), at(side * 6, 4))).z).toBeLessThan(0);
      const jamb = walk(at(0, 4), at(side * 5, 4));
      expect(Math.abs(roomPoint(jamb).x)).toBeLessThanOrEqual(ROOM.doorHalfWidth - PLAYER_RADIUS + .001);
    }
  });

  it('主室通高，四面斜顶在原位收向 4 米见方的素面藻井，入口保持净空', () => {
    const room = createStudentRoom();
    const shell = room.root.getObjectByName('student-room-shell')!;
    const up = new Vector3(0, 1, 0);
    const heightAt = (x: number, z: number) =>
      new Raycaster(new Vector3(x, 1, z), up).intersectObject(shell, false)[0]?.point.y;
    expect(ROOM.halfWidth * 2).toBe(28);
    expect(ROOM.depth).toBe(25);
    expect(ROOM.passage).toBe(9.6);
    expect(ROOM.doorHalfWidth * 2).toBeCloseTo(6.08);
    expect(heightAt(0, 5)).toBeCloseTo(6.28);
    expect(heightAt(0, -.01)).toBeCloseTo(20.4625);
    expect(heightAt(-13.99, -5)).toBeCloseTo(24.2125);
    expect(heightAt(13.99, -23)).toBeCloseTo(24.2125);
    expect(heightAt(0, -24.99)).toBeCloseTo(31.7125);
    for (const x of [-2, 0, 2]) {
      for (const z of [-19, -17, -15]) expect(heightAt(x, z)).toBeCloseTo(39.2);
    }
    for (let z = -.5; z > -25; z -= 2) {
      for (let x = -13.5; x < 14; x += 2) expect(heightAt(x, z)).toBeCloseTo(vaultHeight(x, z), 4);
    }
  });

  it('仰望藻井时可看到正上方，回到通道保持原来的视角', () => {
    for (const z of [-17, 5]) {
      const { x, z: depth } = at(0, z);
      const eye = new Vector3(x, roomWorldOrigin.y + 2, depth);
      const target = new Vector3(x, roomWorldOrigin.y + 1, depth - 6);
      const up = studentLookTarget(eye, target, MAX_EXPLORATION_LOOK);
      if (z < 0) expect(up.clone().sub(eye).normalize().y).toBeGreaterThan(.999);
      else expect(up).toEqual(explorationLookTarget(eye, target, MAX_EXPLORATION_LOOK));
      expect(studentLookTarget(eye, target, 0)).toEqual(target);
    }
  });

  it('刚进主室仰视就能看到藻井，平视、缩放和通道中的镜头保持原样', () => {
    for (const z of [3, -1, -1.6, -4, -7, -10, -17]) {
      const p = at(0, z);
      const initial = studentFollowPose(p.x, roomWorldOrigin.y, p.z, TERRAIN_REGIONS.cliff.yaw);
      for (const zoom of [-4, 0, 10]) {
        const { position, target } = zoomFollowPose(initial, zoom);
        const eye = position.clone();
        clearStudentLintel(eye, target, 0);
        expect(eye).toEqual(position);
        clearStudentLintel(eye, target, MAX_EXPLORATION_LOOK);
        if (z > 0) {
          expect(eye).toEqual(position);
          continue;
        }
        expect(roomPoint(eye).z).toBeLessThan(0);
        const apex = at(0, -ROOM.capDepth);
        const capRay = new Vector3(apex.x, roomWorldOrigin.y + ROOM.height, apex.z).sub(eye);
        const lookRay = studentLookTarget(eye, target, MAX_EXPLORATION_LOOK).sub(eye);
        expect(lookRay.angleTo(capRay)).toBeLessThan(24.5 * Math.PI / 180);
      }
    }
  });

  it('只恢复本次临时开放的空塔站位，拒绝原洞窟的楼层和展厅', () => {
    const checkpoint = defaultWorldCheckpoint({ ...at(0, -19), heading: .55 });
    expect(sanitizeCoWorkMusicCheckpoint(checkpoint, true, true, true)).toEqual(checkpoint);
    expect(sanitizeCoWorkMusicCheckpoint(checkpoint, false, true, true).position).toEqual(TERRAIN_SPAWN);
    expect(sanitizeCoWorkMusicCheckpoint(checkpoint, true).position).toEqual(TERRAIN_SPAWN);
    for (const walkSurface of ['ground', 'entry-tunnel', 'view-east', 'stair-entry', 'hall-a', 'hall-b']) {
      expect(sanitizeCoWorkMusicCheckpoint({ ...checkpoint, walkSurface }, true, true, true).position).toEqual(TERRAIN_SPAWN);
    }
  });

  it('房间、门洞与角落转镜缩放不穿墙，房间中央没有遮挡镜头的旧物件', () => {
    const space = createStudentCameraSpace();
    expect(usesStudentCamera(TERRAIN_ANCHORS.cliffStairFoot)).toBe(false);
    for (const [x, z] of [[0, -16], [-13.2, -24.2], [13.2, -.8], [-2.3, 1], [2.3, 5], [0, 9.3], [0, 11]]) {
      const position = at(x, z);
      expect(usesStudentCamera(position)).toBe(true);
      const y = roomWorldOrigin.y;
      const subject = new Vector3(position.x, y + space.subjectHeight!, position.z);
      for (let i = 0; i < 16; i++) {
        for (const zoom of [-4, 0, 10]) {
          const yaw = TERRAIN_REGIONS.cliff.yaw + Math.PI * i / 8;
          const pose = zoomFollowPose(studentFollowPose(position.x, y, position.z, yaw), zoom);
          const eye = settleFollowCamera(pose.target, pose.position, pose.position, space, subject);
          const local = roomPoint(eye);
          expect(eye.y - y).toBeGreaterThanOrEqual(CAMERA_CLEARANCE);
          expect(local.z).toBeGreaterThanOrEqual(-ROOM.depth + CAMERA_CLEARANCE);
          if (local.z <= 0) expect(Math.abs(local.x)).toBeLessThan(ROOM.halfWidth - CAMERA_CLEARANCE);
          if (local.z > 0 && local.z < ROOM.passage) {
            expect(Math.abs(local.x)).toBeLessThan(ROOM.doorHalfWidth - CAMERA_CLEARANCE);
            expect(eye.y - y).toBeLessThan(ROOM.doorHeight - CAMERA_CLEARANCE);
          }
          if (z === -16 && !zoom) expect(eye.distanceTo(pose.position)).toBeLessThan(.001);
        }
      }
    }
  });

  it('基础空间与学生布置分组，旅人的接地阴影只跟随房间内位置', () => {
    const room = createStudentRoom();
    const content = room.root.getObjectByName('student-room-content')!;
    expect(content.parent).toBe(room.root);
    expect(content.position.toArray()).toEqual([0, 0, 0]);
    const shadow = room.root.getObjectByName('student-room-foot-shadow')!;
    room.updateTraveler(at(-3, -14));
    expect(shadow.visible).toBe(true);
    expect(shadow.position.x).toBeCloseTo(-3);
    expect(shadow.position.z).toBeCloseTo(-14);
    room.updateTraveler(TERRAIN_ANCHORS.cliffStairFoot);
    expect(shadow.visible).toBe(false);
  });
});
