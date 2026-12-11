import type { Room } from "../api";

export type OpeningPiece = { id: string; name: string; type: string; x: number; y: number; w: number; d: number; rot: number };
type Point = [number, number];
export type PlanBounds = { x: number; y: number; w: number; d: number };
export type OpeningOutline = {
  id: string; label: string; bounds: PlanBounds; front: [Point, Point]; motion?: Point[][];
  blockers: string[]; blockingIds: string[];
};
type OpeningRoom = Pick<Room, "length_m" | "width_m" | "doors"> & Partial<Pick<Room, "obstacles">>;

export const overlaps = (a: PlanBounds, b: PlanBounds) => a.x < b.x + b.w - 1e-7 && a.x + a.w > b.x + 1e-7 &&
  a.y < b.y + b.d - 1e-7 && a.y + a.d > b.y + 1e-7;

export function pieceBounds(p: OpeningPiece): PlanBounds {
  return p.rot % 180 === 90 ? { x:p.x, y:p.y, w:p.d, d:p.w } : { x:p.x, y:p.y, w:p.w, d:p.d };
}

function summarize(id: string, label: string, points: Point[], front: [Point, Point], pieces: OpeningPiece[],
  room: OpeningRoom, motion?: Point[][]): OpeningOutline {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const bounds = {x, y, w:Math.max(...xs)-x, d:Math.max(...ys)-y};
  const blocking = pieces.filter(p => p.id !== id && overlaps(bounds, pieceBounds(p)));
  const blockers = blocking.map(p => p.name);
  const obstacles = (room.obstacles ?? []) as { x_m: number; y_m: number; width_m: number; depth_m: number }[];
  if (obstacles.some(o => overlaps(bounds, {x:o.x_m,y:o.y_m,w:o.width_m,d:o.depth_m}))) blockers.push("Fixed obstacle");
  if (x < -1e-7 || y < -1e-7 || x+bounds.w > room.length_m+1e-7 || y+bounds.d > room.width_m+1e-7) {
    blockers.push("Room boundary");
  }
  return {id,label,bounds,front,motion,blockers,blockingIds:blocking.map(p=>p.id)};
}

export function describeOpenings(room: OpeningRoom, pieces: OpeningPiece[]): OpeningOutline[] {
  const result: OpeningOutline[] = [];
  for (const door of room.doors) {
    const horizontal = door.wall === "south" || door.wall === "north";
    const span = horizontal ? room.length_m : room.width_m;
    const axis = door.center[horizontal ? 0 : 1];
    const start = Math.max(0, axis-door.width/2), end = Math.min(span, axis+door.width/2);
    if (end <= start) continue;
    const width = end-start;
    const depth = Math.min(width, horizontal ? room.width_m : room.length_m);
    const point = (along:number, inward:number): Point => {
      switch (door.wall) {
        case "north": return [along,room.width_m-inward];
        case "east": return [room.length_m-inward,along];
        case "west": return [inward,along];
        default: return [along,inward];
      }
    };
    const front: [Point, Point] = [point(start,0),point(end,0)];
    const arc = Array.from({length:17}, (_,i) => {
      const angle = i*Math.PI/32;
      return point(start+width*Math.cos(angle),Math.min(depth,width*Math.sin(angle)));
    });
    result.push(summarize("door-"+door.id,"Room door", [...front,point(start,depth),point(end,depth)],front,pieces,room,
      [[...arc,front[0]]]));
  }
  const doors = [...result];
  for (const p of pieces) {
    const depth = p.type === "wardrobe" ? Math.max(.35,p.w/2)
      : ["drawer","dresser"].includes(p.type) ? Math.max(.30,p.d) : 0;
    if (!depth) continue;
    const point = (x:number,y:number): Point => {
      switch (p.rot) {
        case 90: return [p.x+p.d-y,p.y+x];
        case 180: return [p.x+p.w-x,p.y+p.d-y];
        case 270: return [p.x+y,p.y+p.w-x];
        default: return [p.x+x,p.y+y];
      }
    };
    const front: [Point, Point] = [point(0,p.d),point(p.w,p.d)];
    const motion = p.type === "wardrobe" ? [0,p.w].map(hinge => {
      const sign = hinge === 0 ? 1 : -1;
      return Array.from({length:17}, (_,i) => {
        const angle = i*Math.PI/32;
        return point(hinge+sign*p.w/2*Math.cos(angle),p.d+p.w/2*Math.sin(angle));
      });
    }) : [[point(p.w/2,p.d),point(p.w/2,p.d+depth)],
          [point(p.w*.4,p.d+depth*.82),point(p.w/2,p.d+depth),point(p.w*.6,p.d+depth*.82)]];
    const workingDepth = depth + .45;
    const outline = summarize(p.id,p.name,[...front,point(p.w,p.d+workingDepth),point(0,p.d+workingDepth)],
      front,pieces,room,motion);
    if (doors.some(d => overlaps(d.bounds,outline.bounds))) outline.blockers.push("Room door swing");
    result.push(outline);
  }
  return result;
}
