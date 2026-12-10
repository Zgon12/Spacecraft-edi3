import type { Surface } from "../api";
import type { CameraZoom } from "../hooks/roomCamera";

export const scanSurfaces: Surface[] = ["north", "east", "south", "west", "floor"];
export type ScanLens = CameraZoom | 0.5;
export type ScanSize = { length: number; width: number; height: number };
export type ScanFrame = { image: ImageData; yaw: number };
export type SegmentedFrame = ScanFrame & { labels: Uint8Array; columns: number; rows: number };
type Vector = [x: number, y: number, z: number];

export const degrees = Math.PI / 180;
export function focalLength(width: number, height: number, lens: ScanLens) {
  const diagonal = Math.hypot(width, height);
  if (lens === 1) return diagonal / (2 * Math.tan(78 * degrees / 2));
  // The 0.6× framing uses the same calibration as the 0.5× view, scaled by the crop.
  return diagonal / (2 * Math.tan(112 * degrees / 2)) * (lens / 0.5);
}

export function wallProjector(size: ScanSize, cameraHeight: number, yaw: number, pitch: number,
  focal: number, width: number, height: number) {
  const cosine = Math.cos(yaw), sine = Math.sin(yaw);
  const up = Math.sin(pitch), forward = Math.cos(pitch);
  return {
    project([x, y, z]: Vector) {
      const horizontal = x * cosine - y * sine;
      const ahead = x * sine + y * cosine;
      const vertical = z - cameraHeight;
      const depth = ahead * forward + vertical * up;
      if (depth <= .01) return null;
      const u = .5 + horizontal * focal / depth / width;
      const v = .5 - (vertical * forward - ahead * up) * focal / depth / height;
      return u >= 0 && u < 1 && v >= 0 && v < 1 ? [u, v, depth] as const : null;
    },
    ground(u: number, v: number): Vector | null {
      const horizontal = (u - .5) * width / focal;
      const vertical = (.5 - v) * height / focal;
      const dz = up + vertical * forward;
      if (dz >= -.025) return null;
      const t = -cameraHeight / dz;
      const ahead = forward - vertical * up;
      const x = t * (sine * ahead + cosine * horizontal);
      const y = t * (cosine * ahead - sine * horizontal);
      if (Math.abs(x) > size.length / 2 + .05 || Math.abs(y) > size.width / 2 + .05) return null;
      return [x, y, 0];
    },
  };
}

export function surfacePoint(face: Surface, u: number, v: number, size: ScanSize): Vector {
  const x = (u - .5) * size.length;
  const y = (u - .5) * size.width;
  const z = (1 - v) * size.height;
  switch (face) {
    case "north": return [-x, size.width / 2, z];
    case "east": return [size.length / 2, y, z];
    case "south": return [x, -size.width / 2, z];
    case "west": return [-size.length / 2, -y, z];
    case "floor": return [x, (.5 - v) * size.width, 0];
  }
}

const trackingColumns = 180;
const trackingRows = 48;
export type TrackingFrame = { gradient: Float32Array; radiansPerColumn: number };

export function trackingFrame(image: ImageData, lens: ScanLens): TrackingFrame {
  const { width, height, data } = image;
  const focal = focalLength(width, height, lens);
  const halfAngle = .9 * Math.atan(width / 2 / focal);
  const radiansPerColumn = 2 * halfAngle / trackingColumns;
  const grey = new Float32Array(trackingColumns * trackingRows);
  // Undo the usual small downward camera tilt before comparing cylindrical views.
  // Horizontal camera turns then appear approximately as a horizontal shift.
  const pitch = -12 * degrees;
  const sine = Math.sin(pitch), cosine = Math.cos(pitch);
  const verticalRange = .65 * height / focal * Math.cos(halfAngle);
  for (let x = 0; x < trackingColumns; x++) {
    const angle = (x + .5 - trackingColumns / 2) * radiansPerColumn;
    const right = Math.sin(angle), forward = Math.cos(angle);
    for (let y = 0; y < trackingRows; y++) {
      const up = Math.tan(pitch) - (y / trackingRows - .5) * verticalRange;
      const depth = cosine * forward + sine * up;
      const u = Math.max(0, Math.min(width - 1, Math.round(width / 2 + focal * right / depth)));
      const v = Math.max(0, Math.min(height - 1,
        Math.round(height / 2 - focal * (cosine * up - sine * forward) / depth)));
      const offset = (v * width + u) * 4;
      grey[y * trackingColumns + x] = .299 * data[offset] + .587 * data[offset + 1] + .114 * data[offset + 2];
    }
  }
  const gradient = new Float32Array(grey.length * 2);
  for (let y = 1; y < trackingRows - 1; y++) for (let x = 1; x < trackingColumns - 1; x++) {
    const i = y * trackingColumns + x;
    gradient[2 * i] = grey[i + 1] - grey[i - 1];
    gradient[2 * i + 1] = grey[i + trackingColumns] - grey[i - trackingColumns];
  }
  return { gradient, radiansPerColumn };
}

export function estimateTurn(previous: TrackingFrame, current: TrackingFrame): number | null {
  const scores: Array<{ dx: number; dy: number; score: number }> = [];
  const radius = Math.floor(trackingColumns * .27);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -radius; dx <= radius; dx++) {
    let ab = 0, aa = 0, bb = 0, count = 0;
    for (let y = 4; y < trackingRows - 4; y += 4) {
      const aRow = y * trackingColumns;
      const bRow = (y + dy) * trackingColumns;
      for (let x = Math.max(3, 3 - dx); x < Math.min(trackingColumns - 3, trackingColumns - 3 - dx); x += 3) {
        const a = 2 * (aRow + x), b = 2 * (bRow + x + dx);
        const ax = previous.gradient[a], ay = previous.gradient[a + 1];
        const bx = current.gradient[b], by = current.gradient[b + 1];
        ab += ax * bx + ay * by;
        aa += ax * ax + ay * ay;
        bb += bx * bx + by * by;
        count++;
      }
    }
    const energy = Math.sqrt(aa * bb);
    if (energy > count * 9) scores.push({ dx, dy, score: ab / energy });
  }
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  if (!best || best.score < .5 || Math.abs(best.dx) === radius) return null;
  const other = scores.find(row => Math.abs(row.dx - best.dx) >= 4);
  if (other && best.score - other.score < .045) return null;
  const left = scores.find(row => row.dy === best.dy && row.dx === best.dx - 1)?.score ?? best.score;
  const right = scores.find(row => row.dy === best.dy && row.dx === best.dx + 1)?.score ?? best.score;
  const curvature = 2 * best.score - left - right;
  const subpixel = curvature > 0 ? Math.max(-.5, Math.min(.5, (right - left) / (2 * curvature))) : 0;
  return -(best.dx + subpixel) * current.radiansPerColumn;
}

export const sampleLabel = (frame: SegmentedFrame, u: number, v: number) =>
  frame.labels[Math.floor(v * frame.rows) * frame.columns + Math.floor(u * frame.columns)];

const floorLabels = new Set([3, 28]); // floor, rug
const wallLabels = new Set([0, 8, 14, 18, 22, 27, 58, 63, 100]); // wall and attached features
export const isFloor = (label: number) => floorLabels.has(label);
const isWall = (label: number) => wallLabels.has(label);

const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

function floorContactRows(frame: SegmentedFrame): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  for (let x = Math.ceil(frame.columns * .16); x < frame.columns * .84; x += 4) {
    const at = (y: number) => frame.labels[y * frame.columns + x];
    for (let y = 5; y < frame.rows - 5; y++) {
      if (at(y) === 3 && at(y + 2) === 3 && at(y + 4) === 3 && isWall(at(y - 4))) {
        points.push({ x, y });
        break;
      }
    }
  }
  return points;
}

export function estimateWallAlignment(frames: SegmentedFrame[], cameraHeight: number, lens: ScanLens) {
  const bounds = { length: 24, width: 24, height: 8 };
  let sumCos = 0, sumSin = 0, weight = 0, views = 0;
  for (const frame of frames) {
    const { width, height } = frame.image;
    const camera = wallProjector(bounds, cameraHeight, frame.yaw, -12 * degrees,
      focalLength(width, height, lens), width, height);
    const points = floorContactRows(frame).flatMap(({ x, y }) => {
      const contact = camera.ground((x + .5) / frame.columns, y / frame.rows);
      return contact && Math.hypot(contact[0], contact[1]) <= 7 ? [contact] : [];
    });
    let best: { direction: number; support: number } | undefined;
    for (let i = 0; i < points.length; i++) for (let j = i + 4; j < points.length; j++) {
      const [ax, ay] = points[i];
      const dx = points[j][0] - ax, dy = points[j][1] - ay;
      const length = Math.hypot(dx, dy);
      if (length < .6) continue;
      const inliers = points.filter(([x, y]) => Math.abs(dx * (y - ay) - dy * (x - ax)) / length < .09);
      if (inliers.length < Math.max(6, points.length * .55)) continue;
      const support = inliers.length * Math.min(2, length);
      if (!best || support > best.support) best = { direction: Math.atan2(dy, dx), support };
    }
    if (!best) continue;
    sumCos += best.support * Math.cos(4 * best.direction);
    sumSin += best.support * Math.sin(4 * best.direction);
    weight += best.support;
    views++;
  }
  // Fold perpendicular wall directions together and use the alignment
  // only when several camera views agree.
  if (views < 3 || Math.hypot(sumCos, sumSin) / weight < .6) return 0;
  return Math.atan2(sumSin, sumCos) / 4;
}

export function estimateRoomSize(frames: SegmentedFrame[], lens: ScanLens): ScanSize | null {
  const cameraHeight = 1.4;
  const pitch = -12 * degrees;
  const distances = [[], [], [], []] as number[][];
  const heights: number[] = [];
  for (const frame of frames) {
    const direction = Math.round(frame.yaw / (Math.PI / 2));
    if (Math.abs(frame.yaw - direction * Math.PI / 2) > 32 * degrees) continue;
    const face = (direction % 4 + 4) % 4;
    const { width, height } = frame.image;
    const focal = focalLength(width, height, lens);
    const camera = wallProjector({ length: 24, width: 24, height: 8 },
      cameraHeight, frame.yaw, pitch, focal, width, height);
    const frameDistances: number[] = [];
    for (const { x, y: bottom } of floorContactRows(frame)) {
      if (x < frame.columns * .28 || x > frame.columns * .72) continue;
      const at = (y: number) => frame.labels[y * frame.columns + x];
      const u = (x + .5) / frame.columns;
      const contact = camera.ground(u, bottom / frame.rows);
      if (!contact) continue;
      const distance = Math.abs(contact[face % 2 ? 0 : 1]);
      const tangent = Math.abs(contact[face % 2 ? 1 : 0]);
      if (distance < .5 || distance > 9 || tangent > .9 * distance) continue;
      frameDistances.push(distance);

      for (let y = 4; y < bottom - 8; y++) {
        if (at(y - 3) !== 5 || !isWall(at(y + 3))) continue;
        const top = (.5 - y / frame.rows) * height / focal;
        const bottomRay = (.5 - bottom / frame.rows) * height / focal;
        const scaleAtFloor = -cameraHeight / (Math.sin(pitch) + bottomRay * Math.cos(pitch));
        const scaleAtCeiling = scaleAtFloor * (Math.cos(pitch) - bottomRay * Math.sin(pitch)) /
          (Math.cos(pitch) - top * Math.sin(pitch));
        const ceiling = cameraHeight + scaleAtCeiling * (Math.sin(pitch) + top * Math.cos(pitch));
        if (ceiling >= 1.9 && ceiling <= 4.8) heights.push(ceiling);
        break;
      }
    }
    if (frameDistances.length >= 4) distances[face].push(median(frameDistances));
  }
  const sides = distances.map(values => values.length ? median(values) : 0);
  if (sides.filter(Boolean).length < 3) return null;
  const span = (first: number, second: number) => first && second ? first + second : 2 * (first || second);
  const round = (metres: number) => Math.round(metres * 10) / 10;
  return { length: round(span(sides[1], sides[3])), width: round(span(sides[0], sides[2])),
    height: heights.length >= 6 ? round(median(heights)) : 2.6 };
}

export function estimatePitch(frames: SegmentedFrame[], size: ScanSize, cameraHeight: number, lens: ScanLens) {
  const angles = [-24, -18, -12, -6, 0, 6];
  const scores = angles.map(pitch => {
    let score = 0;
    for (const frame of frames) {
      const { width, height } = frame.image;
      const camera = wallProjector(size, cameraHeight, frame.yaw, pitch * degrees,
        focalLength(width, height, lens), width, height);
      let floors = 0, walls = 0, correctFloor = 0, correctWall = 0;
      for (let y = 5; y < frame.rows - 4; y += 6) for (let x = 5; x < frame.columns - 4; x += 6) {
        const label = frame.labels[y * frame.columns + x];
        const ground = camera.ground((x + .5) / frame.columns, (y + .5) / frame.rows);
        if (isFloor(label)) {
          floors++;
          if (ground) correctFloor++;
        } else if (isWall(label)) {
          walls++;
          if (!ground) correctWall++;
        }
      }
      if (floors >= 8 && walls >= 8) score += correctFloor / floors + correctWall / walls;
    }
    return score;
  });
  const best = scores.indexOf(Math.max(...scores));
  return (scores[best] > 0 ? angles[best] : -6) * degrees;
}

export function paintSurface(face: Surface, frames: SegmentedFrame[], size: ScanSize, cameraHeight: number,
  pitch: number, lens: ScanLens): { image: ImageData; coverage: number } | null {
  const columns = 256, rows = 192;
  const pixels = new ImageData(columns, rows);
  const sums = [0, 0, 0];
  const views = frames.map(frame => {
    const { width, height } = frame.image;
    return { frame, camera: wallProjector(size, cameraHeight, frame.yaw, pitch,
      focalLength(width, height, lens), width, height) };
  });
  const matchesSurface = face === "floor" ? isFloor : isWall;
  let filled = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const point = surfacePoint(face, (x + .5) / columns, (y + .5) / rows, size);
    let best = 0;
    const target = 4 * (y * columns + x);
    for (const { frame, camera } of views) {
      const projection = camera.project(point);
      if (!projection) continue;
      const [u, v, depth] = projection;
      const score = (1 - Math.hypot(u - .5, v - .5)) / depth;
      if (score <= best || !matchesSurface(sampleLabel(frame, u, v))) continue;
      const { width, height, data } = frame.image;
      const source = 4 * (Math.floor(v * height) * width + Math.floor(u * width));
      pixels.data[target] = data[source];
      pixels.data[target + 1] = data[source + 1];
      pixels.data[target + 2] = data[source + 2];
      best = score;
    }
    if (best > 0) {
      filled++;
      pixels.data[target + 3] = 255;
      for (let c = 0; c < 3; c++) sums[c] += pixels.data[target + c];
    }
  }
  const coverage = filled / (columns * rows);
  if (coverage < .08) return null;
  // A solid color covers unobserved regions without copying image details across them.
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (pixels.data[i + 3]) continue;
    for (let c = 0; c < 3; c++) pixels.data[i + c] = sums[c] / filled;
    pixels.data[i + 3] = 255;
  }
  return { image: pixels, coverage };
}
