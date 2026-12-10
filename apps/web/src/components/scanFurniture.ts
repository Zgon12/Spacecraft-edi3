import type { CapturedFurniture } from "../api";
import { furnitureDimensionsCm } from "./furnitureCatalog";
import { focalLength, wallProjector } from "./scanGeometry";
import type { ScanLens, ScanSize, SegmentedFrame } from "./scanGeometry";

const kinds = ["bed", "wardrobe", "desk", "table", "chair", "shelf", "drawer", "sofa"] as const;
const dimensions = kinds.map(kind => furnitureDimensionsCm[kind].map(cm => cm / 100));
const categories = new Map([[7, 0], [35, 1], [33, 2], [15, 3], [64, 3], [19, 4], [30, 4], [75, 4],
  [24, 5], [62, 5], [10, 6], [44, 6], [23, 7]]);
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
type Observation = { kind: number; x: number | null; y: number | null; area: number };
type Position = { x: number; y: number };

function observe(frame: SegmentedFrame, size: ScanSize, cameraHeight: number, pitch: number, lens: ScanLens): Observation[] {
  const { columns, rows, labels, image } = frame;
  const focal = focalLength(image.width, image.height, lens);
  const camera = wallProjector(size, cameraHeight, frame.yaw, pitch, focal, image.width, image.height);
  const types = Uint8Array.from(labels, label => (categories.get(label) ?? -1) + 1);
  const visited = new Uint8Array(labels.length);
  const observations: Observation[] = [];
  for (let start = 0; start < labels.length; start++) {
    const type = types[start];
    if (!type || visited[start]) continue;
    const group = [start];
    visited[start] = 1;
    const bottom = new Int16Array(columns).fill(-1);
    for (let i = 0; i < group.length; i++) {
      const pixel = group[i], x = pixel % columns, y = Math.floor(pixel / columns);
      bottom[x] = Math.max(bottom[x], y);
      for (const neighbor of [x > 0 ? pixel - 1 : -1, x + 1 < columns ? pixel + 1 : -1,
        pixel - columns, pixel + columns]) {
        if (neighbor >= 0 && neighbor < labels.length && !visited[neighbor] && types[neighbor] === type) {
          group.push(neighbor);
          visited[neighbor] = 1;
        }
      }
    }
    const area = group.length / labels.length;
    if (area < .0025) continue;
    const kind = type - 1;
    const contacts: Position[] = [];
    const bottomValues = Array.from(bottom).filter(y => y >= 0);
    const centralBottom = median(bottomValues);
    for (let x = 2; x < columns - 2; x++) {
      const y = bottom[x];
      if (y < centralBottom - 3 || y < 0 || y >= rows - 2) continue;
      const contact = camera.ground((x + .5) / columns, (y + 1) / rows);
      if (contact) contacts.push({ x: contact[0], y: contact[1] });
    }
    if (contacts.length < Math.max(3, bottomValues.length / 6)) {
      observations.push({ kind, x: null, y: null, area });
      continue;
    }
    // The bottom edge tends to be the nearest visible part. Move inward by
    // part of the catalog depth to estimate the center of the footprint.
    const x = median(contacts.map(contact => contact.x));
    const y = median(contacts.map(contact => contact.y));
    const distance = Math.hypot(x, y);
    const offset = .36 * dimensions[kind][1] / Math.max(.3, distance);
    observations.push({ kind, x: x * (1 + offset), y: y * (1 + offset), area });
  }
  return observations;
}

type Track = { kind: number; centers: Position[]; center: Position | null; frames: Set<number>; strength: number };

export function identifyFurniture(frames: SegmentedFrame[], size: ScanSize, cameraHeight: number,
  pitch: number, lens: ScanLens): CapturedFurniture[] {
  const tracks: Track[] = [];
  const sightings = new Map<number, Set<number>>();
  const largest = new Map<number, number>();
  for (const [frameIndex, frame] of frames.entries()) {
    for (const item of observe(frame, size, cameraHeight, pitch, lens)) {
      const framesForKind = sightings.get(item.kind) ?? new Set<number>();
      framesForKind.add(frameIndex);
      sightings.set(item.kind, framesForKind);
      largest.set(item.kind, Math.max(largest.get(item.kind) ?? 0, item.area));
      if (item.x === null || item.y === null) continue;
      const center = { x: item.x, y: item.y };
      let bestDistance = .42 + .4 * dimensions[item.kind][1];
      let nearest: Track | undefined;
      for (const candidate of tracks) {
        if (candidate.kind !== item.kind || candidate.frames.has(frameIndex) || !candidate.center) continue;
        const distance = Math.hypot(candidate.center.x - center.x, candidate.center.y - center.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          nearest = candidate;
        }
      }
      if (!nearest) {
        nearest = { kind: item.kind, centers: [], center, frames: new Set(), strength: 0 };
        tracks.push(nearest);
      }
      nearest.frames.add(frameIndex);
      nearest.centers.push(center);
      nearest.center = { x: median(nearest.centers.map(p => p.x)), y: median(nearest.centers.map(p => p.y)) };
      nearest.strength = Math.max(nearest.strength, item.area);
    }
  }
  const confirmed = tracks.filter(track => track.frames.size >= 2);
  for (const [kind, evidence] of sightings) {
    const strength = largest.get(kind) ?? 0;
    if (confirmed.some(track => track.kind === kind) || (evidence.size < 2 && strength < .034)) continue;
    const best = tracks.filter(track => track.kind === kind).sort((a, b) => b.strength - a.strength)[0];
    confirmed.push(best && best.strength >= .035 ? best : { kind, center: null, centers: [], frames: evidence, strength });
  }
  const counts = new Map<number, number>();
  return confirmed.sort((a, b) => b.frames.size - a.frames.size || b.strength - a.strength).slice(0, 30).map(track => {
    const { kind, center } = track;
    const number = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, number);
    const type = kinds[kind];
    const name = type[0].toUpperCase() + type.slice(1) + (number > 1 ? " " + number : "");
    const [width_m, depth_m, height_m] = dimensions[kind];
    let x_m: number | null = null, y_m: number | null = null;
    let rotation_deg: 0 | 90 = 0;
    if (center) {
      const gapX = size.length / 2 - Math.abs(center.x);
      const gapY = size.width / 2 - Math.abs(center.y);
      if (gapX < gapY && gapX < .8) rotation_deg = 90;
      const [w, d] = rotation_deg === 90 ? [depth_m, width_m] : [width_m, depth_m];
      if (w <= size.length && d <= size.width) {
        x_m = Math.max(0, Math.min(size.length - w, center.x + size.length / 2 - w / 2));
        y_m = Math.max(0, Math.min(size.width - d, center.y + size.width / 2 - d / 2));
      }
    }
    return { name, type, width_m, depth_m, height_m, x_m, y_m, rotation_deg };
  });
}
