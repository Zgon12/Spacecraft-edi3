import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Group, Layer, Line, Rect, Shape, Stage, Text } from "react-konva";
import type { KonvaEventObject } from "konva/lib/Node";
import type { Furniture, Room } from "../api";

export type PlanRoom = Pick<Room, "length_m" | "width_m" | "doors" | "windows">;
export type PlanPiece = Pick<Furniture, "id" | "name" | "type" | "width_m" | "depth_m" | "x_m" | "y_m" | "rotation_deg">;
export type Projection = { scale: number; x: (m: number) => number; y: (m: number) => number };

export function footprint(piece: PlanPiece) {
  const sideways = Math.abs(piece.rotation_deg % 180) === 90;
  return { w: sideways ? piece.depth_m : piece.width_m, d: sideways ? piece.width_m : piece.depth_m };
}

export const sampleRoom: PlanRoom = {
  length_m: 4.2,
  width_m: 3.5,
  doors: [{ id: "door", wall: "south", center: [1, 0], width: .9 }],
  windows: [{ id: "window", wall: "north", center: [2.1, 3.5], width: 1.2 }],
};

export const sampleFurniture: PlanPiece[] = [
  { id: "bed", name: "Bed", type: "bed", width_m: 2, depth_m: 1.6, x_m: 2.3, y_m: 1.25, rotation_deg: 90 },
  { id: "desk", name: "Desk", type: "desk", width_m: 1.2, depth_m: .6, x_m: .55, y_m: 2.68, rotation_deg: 0 },
  { id: "wardrobe", name: "Wardrobe", type: "wardrobe", width_m: 1.2, depth_m: .6, x_m: 2.55, y_m: .12, rotation_deg: 0 },
];

export function PlanFurniture({ piece, projection: p, active, issue, onSelect, onMove }: {
  piece: PlanPiece; projection: Projection; active?: boolean; issue?: boolean;
  onSelect?: () => void; onMove?: (x: number, y: number, event: KonvaEventObject<DragEvent>) => void;
}) {
  if (piece.x_m === null || piece.y_m === null) return null;
  const { w, d } = footprint(piece);
  const width = w * p.scale;
  const height = d * p.scale;
  const stroke = issue ? "#a73e26" : active ? "#1d543d" : "#506d5e";
  const fill = issue ? "#f3d8cb" : active ? "#b9d3bd" : piece.type === "bed" ? "#dce7d9" : "#e5e7d7";
  const pad = Math.min(8, width * .09, height * .16);
  const bed = piece.type === "bed";
  const rotated = Math.abs(piece.rotation_deg % 180) === 90;

  return <Group x={p.x(piece.x_m)} y={p.y(piece.y_m + d)} listening={Boolean(onSelect || onMove)}
    onClick={onSelect} onTap={onSelect} onDragStart={onSelect} draggable={Boolean(onMove)}
    onDragEnd={onMove ? event => onMove((event.target.x() - p.x(0)) / p.scale,
      (p.y(0) - event.target.y()) / p.scale - d, event) : undefined}>
    <Rect width={width} height={height} fill={fill} stroke={stroke} strokeWidth={active ? 2 : 1.25} />
    {bed && width > 24 && height > 24 && <>
      <Rect x={pad} y={pad} width={width - pad * 2} height={height - pad * 2} stroke={stroke} opacity={.55} cornerRadius={2} />
      {[0, 1].map(i => rotated ?
        <Rect key={i} x={width * .72} y={height * (.16 + i * .38)} width={width * .17} height={height * .29} cornerRadius={2} stroke={stroke} fill="#f4f3e9" /> :
        <Rect key={i} x={width * (.13 + i * .41)} y={height * .11} width={width * .33} height={height * .19} cornerRadius={2} stroke={stroke} fill="#f4f3e9" />)}
    </>}
    {piece.type === "wardrobe" && <Line points={[width / 2, 3, width / 2, height - 3]} stroke={stroke} opacity={.5} />}
    {piece.type === "desk" && width > 40 && height > 17 && <Rect x={width - pad - width * .25} y={pad}
      width={width * .25} height={height * .19} stroke={stroke} fill="#f4f3e9" />}
    {width > 24 && height > 13 && <Text x={pad} width={width - pad * 2} height={height}
      text={piece.name} fontSize={Math.min(12, height * .47)}
      fill="#173729" align="center" verticalAlign="middle" ellipsis wrap="none" listening={false} />}
  </Group>;
}

export default function DraftPlan({ room, label, grid = false, className = "", maxHeight = 450, children }: {
  room: PlanRoom; label: string; grid?: boolean; className?: string; maxHeight?: number;
  children?: (p: Projection) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const l = room.length_m;
  const w = room.width_m;
  const pad = available < 460 ? 34 : 49;
  const scale = l > 0 && w > 0 ? Math.min((available - pad * 2) / l, (maxHeight - pad * 2) / w) : 0;
  const width = l * scale;
  const height = w * scale;
  const left = (available - width) / 2;
  const top = Math.max(pad, (maxHeight - height) / 2);
  const p = { scale, x: (m: number) => left + m * scale, y: (m: number) => top + (w - m) * scale };
  const ink = "#29493a";
  const tick = "#587367";
  const paper = "#fbfaf3";
  const mono = "IBM Plex Mono, monospace";
  const size = grid && scale > 12 ? .25 : 1;
  const draftLine = (points: number[]) => <Line points={points} stroke={tick} strokeWidth={.8} />;
  const openings = [...room.doors.map(open => ({ ...open, door: true })), ...room.windows.map(open => ({ ...open, door: false }))];

  return <div className={"draft-plan " + className} ref={ref}>
    {scale > 0 && <Stage width={available} height={2 * top + height} aria-label={label}>
      <Layer listening={false}>
        <Rect x={left} y={top} width={width} height={height} fill={paper} />
        {grid && Array.from({ length: Math.min(160, Math.floor(l / size)) }, (_, i) => i + 1)
          .map(i => <Line key={"x" + i} points={[p.x(i * size), top, p.x(i * size), top + height]} stroke="#d9e1d4" strokeWidth={.6} />)}
        {grid && Array.from({ length: Math.min(160, Math.floor(w / size)) }, (_, i) => i + 1)
          .map(i => <Line key={"y" + i} points={[left, p.y(i * size), left + width, p.y(i * size)]} stroke="#d9e1d4" strokeWidth={.6} />)}
        <Rect x={left} y={top} width={width} height={height} stroke={ink} strokeWidth={3} />
        {openings.map((open, index) => {
          const horizontal = open.wall === "north" || open.wall === "south";
          const opposite = open.wall === "north" || open.wall === "east";
          const span = horizontal ? l : w;
          const center = open.center[horizontal ? 0 : 1];
          const from = Math.max(0, center - open.width / 2);
          const to = Math.min(span, center + open.width / 2);
          if (!(to > from)) return null;
          const edge = horizontal ? p.y(opposite ? w : 0) : p.x(opposite ? l : 0);
          const a = horizontal ? p.x(from) : p.y(from);
          const b = horizontal ? p.x(to) : p.y(to);
          const length = (to - from) * scale;
          const flip = opposite ? 1 : -1;
          return <Group key={index} x={horizontal ? a : edge} y={horizontal ? edge : a}
            rotation={horizontal ? 0 : -90} scaleY={horizontal ? flip : -flip}>
            <Line points={[0, 0, length, 0]} stroke={paper} strokeWidth={5} />
            {open.door ? <>
              <Line points={[0, 0, 0, length]} stroke={ink} strokeWidth={1.15} />
              <Shape stroke={tick} strokeWidth={.9} dash={[3, 3]} sceneFunc={(ctx, shape) => {
                ctx.beginPath(); ctx.arc(0, 0, length, 0, Math.PI / 2); ctx.strokeShape(shape);
              }} />
            </> : <>
              <Line points={[0, -2, length, -2]} stroke="#6a8c84" strokeWidth={1} />
              <Line points={[0, 2, length, 2]} stroke="#6a8c84" strokeWidth={1} />
            </>}
            <Line points={[0, -4, 0, 4]} stroke={ink} />
            <Line points={[Math.abs(a - b), -4, Math.abs(a - b), 4]} stroke={ink} />
          </Group>;
        })}
        {draftLine([left, top - 10, left, top - 28])}
        {draftLine([left + width, top - 10, left + width, top - 28])}
        {draftLine([left, top - 17, left + width, top - 17])}
        <Text x={left} y={top - 34} width={width} align="center" fontFamily={mono} fontSize={11} fill={ink} text={l + " m"} />
        {draftLine([left - 26, top, left - 9, top])}
        {draftLine([left - 26, top + height, left - 9, top + height])}
        {draftLine([left - 17, top, left - 17, top + height])}
        <Text x={left - 31} y={top + height} width={height} rotation={-90} align="center" fontFamily={mono} fontSize={11} fill={ink} text={w + " m"} />
      </Layer>
      <Layer>{children?.(p)}</Layer>
    </Stage>}
    {l <= 0 || w <= 0 ? <p className="empty-state">Enter both dimensions to see the plan.</p> : null}
  </div>;
}
