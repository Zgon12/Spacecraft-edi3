import { Fragment, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Line, Rect } from "react-konva";
import { getRoom, listFurniture, updateFurniture } from "../api";
import type { Furniture, FurnitureUpdate, Room } from "../api";
import DraftPlan, { footprint, PlanFurniture } from "../components/DraftPlan";
import { describeOpenings, overlaps } from "../components/openingClearance";
import RoomHeader from "../components/RoomHeader";

type Box = { x: number; y: number; w: number; d: number };
const placed = (item: Furniture) => item.x_m !== null && item.y_m !== null;
const round = (n: number) => Math.round(n * 100) / 100;
const box = (item: Furniture): Box => ({ x: item.x_m ?? 0, y: item.y_m ?? 0, ...footprint(item) });
const openingPieces = (items: Furniture[]) => items.filter(placed).map(item => ({
  id: item.id, name: item.name, type: item.type, x: item.x_m!, y: item.y_m!,
  w: item.width_m, d: item.depth_m, rot: item.rotation_deg,
}));

function issue(item: Furniture, items: Furniture[], room: Room) {
  const bounds = box(item);
  if (bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.w > room.length_m + 1e-7 ||
    bounds.y + bounds.d > room.width_m + 1e-7) return "Extends outside the room";
  if (items.some(other => item.id !== other.id && placed(other) && overlaps(bounds, box(other)))) return "Overlaps another piece";
  const openings = describeOpenings(room, openingPieces([...items.filter(p => p.id !== item.id), item]));
  const opened = openings.find(o => o.id === item.id && o.blockers.length);
  if (opened) return "Opening blocked by " + opened.blockers.join(", ");
  const blocked = openings.find(o => o.blockingIds.includes(item.id));
  if (blocked) return "Blocks " + blocked.label + " opening";
  return "";
}

export default function PlanEditorPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [items, setItems] = useState<Furniture[]>([]);
  const [selected, setSelected] = useState("");
  const [coordinates, setCoordinates] = useState({ x: "", y: "" });
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [showOpenings, setShowOpenings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!roomId) return;
    let active = true;
    setRoom(null);
    setSelected("");
    setError("");
    Promise.all([getRoom(roomId), listFurniture(roomId)])
      .then(([data, furniture]) => { if (active) { setRoom(data); setItems(furniture); } })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [roomId]);

  function select(item: Furniture) {
    setSelected(item.id);
    setCoordinates({ x: item.x_m?.toString() ?? "", y: item.y_m?.toString() ?? "" });
  }

  async function save(item: Furniture, patch: FurnitureUpdate) {
    if (!roomId || saving) return;
    setSaving(true);
    setError("");
    const draft = { ...item, ...patch };
    setItems(current => current.map(old => old.id === item.id ? draft : old));
    select(draft);
    try {
      const updated = await updateFurniture(roomId, item.id, patch);
      setItems(current => current.map(old => old.id === updated.id ? updated : old));
    } catch (reason) {
      setItems(current => current.map(old => old.id === item.id ? item : old));
      select(item);
      setError(reason instanceof Error ? reason.message : "Could not save the position.");
    } finally {
      setSaving(false);
    }
  }

  function position(item: Furniture, x: number, y: number, angle = item.rotation_deg) {
    if (!room) return;
    const { w, d } = footprint({ ...item, rotation_deg: angle });
    const clamp = (value: number, max: number) => Math.max(0, Math.min(value, Math.floor(max * 100 + 1e-7) / 100));
    const x_m = clamp(round(x), room.length_m - w);
    const y_m = clamp(round(y), room.width_m - d);
    void save(item, { x_m, y_m, rotation_deg: angle });
  }

  function place(item: Furniture) {
    if (!room) return;
    const next = item.rotations.length ? item.rotations : [item.rotation_deg];
    for (const angle of next) {
      const { w, d } = footprint({ ...item, rotation_deg: angle });
      for (let y = 0; y <= room.width_m - d + 1e-8; y += .2) {
        for (let x = 0; x <= room.length_m - w + 1e-8; x += .2) {
          if (!issue({ ...item, x_m: round(x), y_m: round(y), rotation_deg: angle }, items, room)) {
            position(item, x, y, angle);
            return;
          }
        }
      }
    }
    setError("No free starting position for " + item.name + ". Move a piece or use the optimizer.");
  }

  function rotate(item: Furniture) {
    const rotations = item.rotations;
    if (rotations.length < 2) return;
    const index = rotations.indexOf(item.rotation_deg);
    position(item, item.x_m ?? 0, item.y_m ?? 0, rotations[(index + 1) % rotations.length]);
  }

  function applyPosition(event: FormEvent) {
    event.preventDefault();
    if (current) position(current, Number(coordinates.x), Number(coordinates.y));
  }

  const openings = room && showOpenings ? describeOpenings(room, openingPieces(items)) : [];
  const current = items.find(item => item.id === selected);
  const conflicts = room ? items.filter(item => placed(item) && issue(item, items, room)).length : 0;

  return <div className="page">
    <RoomHeader room={room} />
    {error && <p className="error" role="alert">{error}</p>}
    {room && <div className="studio-grid studio-grid--canvas">
      <section className="panel drawing-panel">
        <header className="panel-heading"><h2>Floor plan</h2><div className="actions">
          <label className="check-row"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} />Grid</label>
          <label className="check-row"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} />Snap</label>
          <label className="check-row"><input type="checkbox" checked={showOpenings} onChange={e => setShowOpenings(e.target.checked)} />Opening clearance</label>
        </div></header>
        <DraftPlan room={room} grid={grid} label="Editable floor plan" maxHeight={495}>
          {projection => <>
            {openings.map(({id, bounds, front, motion, blockers}) => {
              const color = blockers.length ? "#cf493a" : "#198574";
              const screen = (points: [number, number][]) => points.flatMap(([x,y]) => [projection.x(x), projection.y(y)]);
              return <Fragment key={id}>
                <Rect x={projection.x(bounds.x)} y={projection.y(bounds.y + bounds.d)}
                  width={bounds.w * projection.scale} height={bounds.d * projection.scale}
                  fill={color} opacity={.18} listening={false} />
                <Line points={screen(front)} stroke={color} strokeWidth={3} listening={false} />
                {motion?.map((path, index) => <Line key={index} points={screen(path)} stroke={color} strokeWidth={2}
                  dash={[4, 3]} listening={false} />)}
              </Fragment>;
            })}
            {items.map(item => <PlanFurniture key={item.id} piece={item} projection={projection}
              active={item.id === selected} issue={placed(item) && Boolean(issue(item, items, room))} onSelect={() => { if (!saving) select(item); }}
              onMove={saving ? undefined : (x, y, event) => {
                const original = box(item);
                event.target.position({ x: projection.x(original.x), y: projection.y(original.y + original.d) });
                position(item, snap ? Math.round(x * 10) / 10 : x, snap ? Math.round(y * 10) / 10 : y);
              }} />)}
          </>}
        </DraftPlan>
        <footer className="panel-footer plan-footer"><span>Drag a piece or enter its coordinates in the inspector.</span>
          <span className={conflicts ? "status-negative" : "measure"}>{saving ? "Saving…" : conflicts ? conflicts + (conflicts === 1 ? " conflict" : " conflicts") : "No placement conflicts"}</span></footer>
      </section>
      <aside className="panel inspector">
        <header className="panel-heading"><h2>Furniture</h2><Link className="text-link" to={"/room/" + room.id + "/furniture"}>Manage</Link></header>
        {items.length ? <ul className="selection-list">
          {items.map(item => <li key={item.id}>
            <button className="selection-button" aria-pressed={item.id === selected} disabled={saving} onClick={() => select(item)}>
              <strong>{item.name}</strong><span>{placed(item) ? issue(item, items, room) || "Placed" : "Unplaced"}</span>
            </button>
          </li>)}
        </ul> : <p className="panel-note">Add furniture to begin arranging the room.</p>}
        {current && <div className="panel-padded inspector-detail">
          <h3>{current.name}</h3>
          <p className="measure">{footprint(current).w} × {footprint(current).d} m · {current.rotation_deg}°</p>
          {placed(current) ? <form onSubmit={applyPosition} className="form-stack">
            <div className="field-grid">
              <label>X (m)<input type="number" min="0" step="any" required value={coordinates.x} onChange={e => setCoordinates({ ...coordinates, x: e.target.value })} /></label>
              <label>Y (m)<input type="number" min="0" step="any" required value={coordinates.y} onChange={e => setCoordinates({ ...coordinates, y: e.target.value })} /></label>
            </div>
            <div className="actions"><button className="btn btn-primary btn-sm" disabled={saving}>Save position</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={saving || current.rotations.length < 2} onClick={() => rotate(current)}>Rotate</button>
            </div>
          </form> : <button className="btn btn-primary btn-sm" disabled={saving} onClick={() => place(current)}>Place on plan</button>}
        </div>}
      </aside>
    </div>}
    {!room && !error && <p role="status">Loading room…</p>}
  </div>;
}
