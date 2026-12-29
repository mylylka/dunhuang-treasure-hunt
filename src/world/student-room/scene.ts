import {
  Color, DataTexture, Float32BufferAttribute, Group, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshBasicMaterial, PlaneGeometry, RepeatWrapping, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WorldPoint } from '../types';
import { createStudentContent } from './content';
import { ROOM, roomOrigin, roomPoint, vaultHeight } from './layout';

// Subtle two-metre joints give a sense of walking speed and scale on a bare floor.
function floorTexture() {
  const n = 128, data = new Uint8Array(n * n * 4).fill(255);
  for (let i = 0; i < n; i++) {
    data.fill(202, i * 4, i * 4 + 3);
    data.fill(202, i * n * 4, i * n * 4 + 3);
  }
  const map = new DataTexture(data, n, n);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function footShadow() {
  const plane = new PlaneGeometry(1.34, 1, 16, 16).rotateX(-Math.PI / 2);
  const vertices = plane.getAttribute('position');
  const colors = [];
  for (let i = 0; i < vertices.count; i++) {
    const r2 = (vertices.getX(i) / .67) ** 2 + (vertices.getZ(i) / .5) ** 2;
    colors.push(1, 1, 1, .42 * Math.max(0, 1 - r2) ** 3);
  }
  plane.setAttribute('color', new Float32BufferAttribute(colors, 4));
  const mesh = new Mesh(plane, new MeshBasicMaterial({ color: 0x412913, transparent: true,
    vertexColors: true, depthWrite: false, fog: false, toneMapped: false }));
  mesh.name = 'student-room-foot-shadow';
  mesh.visible = false;
  return mesh;
}

/** Inward-facing surfaces with soft daylight baked into the vertices. No room
 * assets, global lights or shadow passes are required by the empty shell. */
export function createStudentRoom() {
  const room = new Group();
  room.name = 'student-room';
  room.position.set(roomOrigin.x, roomOrigin.y, roomOrigin.z);
  const { halfWidth: w, depth: d, capHalf: c, capDepth, doorHalfWidth: door, doorHeight: lintel, passage } = ROOM;
  const rearRun = d - capDepth;
  const frontJoin = w - capDepth;
  const faces: PlaneGeometry[] = [];

  // Each patch lies on one face of the shell, even across the asymmetric roof.
  // Interpolate coarse vertex lighting in metres so adjacent patches meet.
  type Surface = 'floor' | 'wall' | 'roof' | 'cap' | 'passage' | 'ceiling';
  function panel(a: Vector3, b: Vector3, u: Vector3, v: Vector3, tint: number, kind: Surface) {
    const forward = b.clone().sub(a).cross(u.clone().sub(a));
    const observer = new Vector3(0, 1.6, kind === 'passage' || kind === 'ceiling' ? passage / 2 : -d / 2);
    if (forward.dot(observer.sub(a)) < 0) {
      [a, b] = [b, a];
      [u, v] = [v, u];
    }
    const density = kind === 'cap' ? 16 : 1.5;
    // Use identical half-metre stations along adjoining ridges. Rounding the
    // parameters from Float32 UVs can otherwise open a hairline at a seam.
    const columns = Math.ceil(Math.max(a.distanceTo(b), u.distanceTo(v)) * density);
    const rows = kind === 'roof' ? Math.round(2 * Math.abs(u.y - a.y) / ROOM.slope)
      : Math.ceil(Math.max(a.distanceTo(u), b.distanceTo(v)) * density);
    const plane = new PlaneGeometry(1, 1, columns, rows);
    const positions = plane.getAttribute('position'), uv = plane.getAttribute('uv');
    const base = new Color(tint), point = new Vector3(), upper = new Vector3();
    const colors = [];
    for (let i = 0; i < positions.count; i++) {
      const s = (i % (columns + 1)) / columns, t = 1 - Math.floor(i / (columns + 1)) / rows;
      const { x, y, z } = point.lerpVectors(a, b, s).lerp(upper.lerpVectors(u, v, s), t);
      positions.setXYZ(i, x, y, z);
      uv.setXY(i, kind === 'floor' ? x / 2 : .5, kind === 'floor' ? z / 2 : .5);
      const ax = Math.abs(x), az = Math.abs(z + capDepth);
      const doorway = Math.hypot(z, Math.max(0, door - ax));
      const daylight = Math.exp(-((x / 5.5) ** 2 + ((z - 3) / 12) ** 2 + (y / 8) ** 2));
      const crownLight = Math.exp(-((x / 10) ** 2 + ((z + capDepth) / 10) ** 2));
      let level: number;
      if (kind === 'floor') {
        const edge = z > 0 ? door - ax : Math.min(w - ax, d + z, doorway);
        level = .69 + .46 * daylight + .15 * crownLight - .26 * Math.exp(-1.6 * edge);
      } else if (kind === 'wall') {
        const corner = Math.hypot(w - ax, Math.min(d + z, -z));
        const edge = Math.min(corner, y, vaultHeight(x, z) - y);
        level = .73 + .21 * Math.sin(y * .11) + .3 * daylight - .25 * Math.exp(-1.2 * edge);
      } else if (kind === 'roof') {
        const join = Math.min(w - ax, d + z, -z, Math.abs(ax - az));
        level = .65 + .35 * crownLight - .16 * Math.exp(-1.7 * join);
      } else if (kind === 'cap') {
        // A plain square reveal in the same plaster, with a lighter flat centre.
        const rim = c - Math.max(ax, az);
        level = rim < .11 ? .43 : rim < .21 ? .84 : rim < .33 ? .62 : .95 + .17 * Math.min(1, rim);
      } else {
        const edge = kind === 'ceiling' ? door - ax : Math.min(y, lintel - y);
        level = .64 + .32 * daylight + .19 * z / passage - .23 * Math.exp(-1.6 * edge);
      }
      colors.push(base.r * level, base.g * level, base.b * level);
    }
    plane.computeVertexNormals();
    plane.setAttribute('color', new Float32BufferAttribute(colors, 3));
    faces.push(plane);
  }
  const point = (x: number, z: number, y = 0) => new Vector3(x, y, z);
  const top = (x: number, z: number) => point(x, z, vaultHeight(x, z));
  function wall(x1: number, z1: number, x2: number, z2: number, tint: number, bottom = 0) {
    panel(point(x1, z1, bottom), point(x2, z2, bottom), top(x1, z1), top(x2, z2), tint, 'wall');
  }
  panel(point(-w, 0), point(w, 0), point(-w, -d), point(w, -d), 0xd2b791, 'floor');
  panel(point(-door, 0), point(door, 0), point(-door, passage), point(door, passage), 0xd2b791, 'floor');
  panel(point(-door, 0, lintel), point(door, 0, lintel),
    point(-door, passage, lintel), point(door, passage, lintel), 0xb59678, 'ceiling');
  wall(-door, 0, door, 0, 0xe1c3a3, lintel);
  wall(-rearRun, -d, rearRun, -d, 0xe9ceb0);

  for (const side of [-1, 1]) {
    const x = side * w, jamb = side * door, rear = side * rearRun, cap = side * c;
    const plaster = side < 0 ? 0xd9bfa3 : 0xe3c6a2;
    const slope = side < 0 ? 0xb68d68 : 0xd9b28c;
    panel(point(jamb, 0), point(jamb, passage), point(jamb, 0, lintel),
      point(jamb, passage, lintel), 0xc7a483, 'passage');
    wall(jamb, 0, x, 0, 0xe1c3a3);
    wall(x, 0, x, frontJoin, plaster);
    wall(x, frontJoin, x, -d, plaster);
    wall(x, -d, rear, -d, 0xe9ceb0);
    // The side slopes touch the rear wall at both corners before narrowing.
    panel(top(x, frontJoin), top(x, -d),
      top(rear, rearRun - capDepth), top(rear, -d), slope, 'roof');
    panel(top(rear, rearRun - capDepth), top(rear, -d),
      top(cap, c - capDepth), top(cap, -c - capDepth), slope, 'roof');
  }
  panel(top(-w, 0), top(w, 0), top(-w, frontJoin), top(w, frontJoin), 0xcaa17d, 'roof');
  panel(top(-w, frontJoin), top(w, frontJoin), top(-c, c - capDepth), top(c, c - capDepth), 0xcaa17d, 'roof');
  panel(top(-rearRun, -d), top(rearRun, -d), top(-c, -c - capDepth), top(c, -c - capDepth), 0xe2c09b, 'roof');
  panel(top(-c, c - capDepth), top(c, c - capDepth), top(-c, -c - capDepth), top(c, -c - capDepth), 0xf2d7ab, 'cap');
  const shell = new Mesh(mergeGeometries(faces),
    new MeshBasicMaterial({ map: floorTexture(), vertexColors: true, fog: false, toneMapped: false }));
  shell.name = 'student-room-shell';
  const shadow = footShadow();
  const content = createStudentContent();
  room.add(shell, shadow, content);
  return {
    root: room,
    updateTraveler(position: WorldPoint) {
      const { x, z } = roomPoint(position);
      shadow.visible = z <= passage && z >= -d && Math.abs(x) <= (z > 0 ? door : w);
      if (shadow.visible) shadow.position.set(x, .012, z);
    },
  };
}
