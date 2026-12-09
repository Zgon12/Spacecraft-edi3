import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { addFurniture, deleteFurniture, getRoom, listFurniture } from "../api";
import type { Furniture, Room } from "../api";
import RoomHeader from "../components/RoomHeader";

const TYPES = {
  bed: [200, 160, 50], wardrobe: [120, 60, 205], desk: [120, 60, 75],
  table: [100, 60, 75], chair: [50, 50, 85], shelf: [80, 35, 160],
  drawer: [80, 45, 90], sofa: [180, 85, 80],
};
type Kind = keyof typeof TYPES;
const displayName = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);

export default function FurniturePage() {
  const { roomId } = useParams<{ roomId: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [items, setItems] = useState<Furniture[]>([]);
  const [name, setName] = useState("");
  const [type, setType] = useState<Kind>("bed");
  const [dimensions, setDimensions] = useState(TYPES.bed);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!roomId) return;
    let active = true;
    setRoom(null);
    setError("");
    Promise.all([getRoom(roomId), listFurniture(roomId)])
      .then(([data, furniture]) => { if (active) { setRoom(data); setItems(furniture); } })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [roomId]);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!roomId || busy) return;
    setBusy(true);
    setError("");
    const [width_m, depth_m, height_m] = dimensions.map(cm => cm / 100);
    try {
      const item = await addFurniture(roomId, { name: name.trim() || displayName(type), type, width_m, depth_m, height_m });
      setItems(current => [...current, item]);
      setName("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add furniture.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!roomId || busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteFurniture(roomId, id);
      setItems(current => current.filter(item => item.id !== id));
      setRemoving(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove furniture.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="page">
    <RoomHeader room={room} />
    {error && <p role="alert" className="error">{error}</p>}
    {room && <div className="studio-grid">
      <form className="panel panel-padded form-stack" onSubmit={add}>
        <h2>Add furniture</h2>
        <label>Type<select value={type} onChange={event => {
          const next = event.target.value as Kind;
          setType(next);
          setDimensions(TYPES[next]);
        }}>{Object.keys(TYPES).map(kind => <option key={kind} value={kind}>{displayName(kind)}</option>)}</select></label>
        <label>Name<input value={name} onChange={event => setName(event.target.value)} placeholder={displayName(type)} maxLength={80} /></label>
        <div className="field-grid field-grid--three">
          {["Width", "Depth", "Height"].map((label, index) => <label key={label}>{label} (cm)
            <input type="number" min="1" step="any" required value={dimensions[index]}
              onChange={event => setDimensions(current => current.map((n, i) => i === index ? Number(event.target.value) : n))} />
          </label>)}
        </div>
        <button className="btn btn-primary" disabled={busy}>Add furniture</button>
      </form>
      <section className="panel inventory">
        <header className="panel-heading"><h2>Room inventory</h2><span className="measure">{items.length} {items.length === 1 ? "item" : "items"}</span></header>
        {items.length ? <ul className="inventory-list">
          {items.map(item => <li key={item.id}>
            <span className="room-glyph" aria-hidden="true" />
            <div><strong>{item.name}</strong><span>{displayName(item.type)} · {item.x_m === null || item.y_m === null ? "Unplaced" : "Placed"}</span></div>
            <span className="measure">{[item.width_m, item.depth_m, item.height_m].map(n => Math.round(n * 100)).join(" × ")} cm</span>
            {removing === item.id ? <span className="actions">
              <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => remove(item.id)}>Remove</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRemoving(null)} disabled={busy}>Cancel</button>
            </span> : <button type="button" className="btn btn-ghost btn-sm" aria-label={"Remove " + item.name} onClick={() => setRemoving(item.id)}>Remove</button>}
          </li>)}
        </ul> : <div className="empty-state"><h3>No furniture added</h3><p>Choose a type and enter the piece’s dimensions to add it to the room.</p></div>}
        {!!items.length && <footer className="panel-footer actions">
          <Link className="btn btn-secondary" to={"/room/" + room.id + "/plan"}>Arrange on plan</Link>
          <Link className="btn btn-primary" to={"/room/" + room.id + "/optimize"}>Optimize layout</Link>
        </footer>}
      </section>
    </div>}
    {!room && !error && <p role="status">Loading room…</p>}
  </div>;
}
