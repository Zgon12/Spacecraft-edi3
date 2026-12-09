import * as THREE from "three";
import type { Door, Surface, Window } from "../api";

type Wall = Exclude<Surface, "floor">;
type Point = [number, number, number];
type Opening = { start: number; end: number; bottom: number; top: number };

export interface RoomEnvelope {
  doors: Door[];
  windows: Window[];
  surfaces: Partial<Record<Surface, string>>;
}

function surfaceMaterial(url: string | undefined, color: number) {
  if (!url) return new THREE.MeshStandardMaterial({ color, roughness: .95 });
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
}

function surfaceMesh(points: Point[], uv: number[], material: THREE.Material, reverse = false) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(reverse ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildRoomEnvelope(
  group: THREE.Group, length: number, width: number, height: number, cutaway: boolean, model: RoomEnvelope,
) {
  const halfL = length / 2;
  const halfW = width / 2;
  const floor = surfaceMaterial(model.surfaces.floor, 0xb9afa0);
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(length, .08, width),
    new THREE.MeshStandardMaterial({ color: 0xaca99d, roughness: 1 }));
  foundation.position.y = -.041;
  group.add(foundation, surfaceMesh(
    [[-halfL, 0, -halfW], [halfL, 0, -halfW], [halfL, 0, halfW], [-halfL, 0, halfW]],
    [0, 0, 1, 0, 1, 1, 0, 1], floor, true,
  ));

  for (const wall of ["north", "south", "east", "west"] as Wall[]) {
    const horizontal = wall === "north" || wall === "south";
    const reversed = wall === "north" || wall === "west";
    const span = horizontal ? length : width;
    const visibleHeight = cutaway && (wall === "north" || wall === "east") ? .42 : height;
    const point = (along: number, y: number): Point => {
      const position = reversed ? span - along : along;
      return horizontal ? [position - halfL, y, wall === "north" ? halfW : -halfW]
        : [wall === "east" ? halfL : -halfL, y, position - halfW];
    };
    const openings: Opening[] = [];
    for (const [items, bottom, top] of [[model.doors, 0, 2.1], [model.windows, .9, 2.05]] as const) {
      for (const item of items) {
        if (item.wall !== wall) continue;
        const axis = item.center[horizontal ? 0 : 1];
        const center = reversed ? span - axis : axis;
        const opening = { start: Math.max(0, center - item.width / 2),
          end: Math.min(span, center + item.width / 2), bottom, top: Math.min(top, visibleHeight) };
        if (opening.end > opening.start && opening.top > opening.bottom) openings.push(opening);
      }
    }
    const x = [...new Set([0, span, ...openings.flatMap(o => [o.start, o.end])])].sort((a, b) => a - b);
    const y = [...new Set([0, visibleHeight, ...openings.flatMap(o => [o.bottom, o.top])])].sort((a, b) => a - b);
    const material = surfaceMaterial(model.surfaces[wall], 0xe2dfd4);
    for (let i = 1; i < x.length; i++) for (let j = 1; j < y.length; j++) {
      const [left, right] = [x[i - 1], x[i]];
      const [bottom, top] = [y[j - 1], y[j]];
      const center = (left + right) / 2;
      const level = (bottom + top) / 2;
      if (openings.some(o => center > o.start && center < o.end && level > o.bottom && level < o.top)) continue;
      group.add(surfaceMesh([point(left, bottom), point(right, bottom), point(right, top), point(left, top)],
        [left / span, bottom / height, right / span, bottom / height,
         right / span, top / height, left / span, top / height], material));
    }
    for (const o of openings) {
      const outline = [point(o.start, o.bottom), point(o.start, o.top), point(o.end, o.top), point(o.end, o.bottom)];
      const geometry = new THREE.BufferGeometry().setFromPoints(outline.map(p => new THREE.Vector3(...p)));
      group.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x415347 })));
    }
  }
}
