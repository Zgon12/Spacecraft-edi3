import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createDemoRoom, deleteRoom, listHomes, listRooms } from "../api";
import type { HomeProject, Room } from "../api";
import DraftPlan, { PlanFurniture, sampleFurniture, sampleRoom } from "../components/DraftPlan";

export default function HomePage() {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [homes, setHomes] = useState<HomeProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [remove, setRemove] = useState<Room | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([listRooms(), listHomes()])
      .then(([items, projects]) => { if (active) { setRooms(items.filter(item => !item.home_id)); setHomes(projects); } })
      .catch(reason => { if (active) setError(reason.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function startDemo() {
    setCreatingDemo(true);
    setError("");
    try {
      const room = await createDemoRoom();
      navigate("/room/" + room.id + "/optimize");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not open the demo.");
    } finally {
      setCreatingDemo(false);
    }
  }

  async function confirmDelete() {
    if (!remove) return;
    setDeleting(true);
    setError("");
    try {
      await deleteRoom(remove.id);
      setRooms(current => current.filter(room => room.id !== remove.id));
      setRemove(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the room.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="shell home">
      <section className="home-hero">
        <div className="home-hero__copy">
          <h1>Plan your room.<br /><em>See what fits.</em></h1>
          <p>Draw a floor plan, place your furniture, and compare layouts by how much room they leave to move.</p>
          <div className="actions">
            <Link className="btn btn-primary" to="/home/new">Plan a home</Link>
            <Link className="btn btn-secondary" to="/scan">Capture a room</Link>
            <button className="btn btn-secondary" onClick={startDemo} disabled={creatingDemo}>
              {creatingDemo ? "Opening bedroom…" : "Load demo bedroom"}
            </button>
          </div>
          <Link to="/room/new" className="text-link stand-alone-room">Draw a single room manually</Link>
        </div>
        <figure className="home-drawing">
          <DraftPlan room={sampleRoom} label="Example bedroom plan with a bed, desk, wardrobe, window and door" maxHeight={382} grid>
            {projection => sampleFurniture.map(piece => <PlanFurniture key={piece.id} projection={projection} piece={piece} />)}
          </DraftPlan>
          <figcaption><span>Demo bedroom</span><Link to="/demo-3d">Explore the 3D sample</Link></figcaption>
        </figure>
      </section>

      <section className="room-library" aria-labelledby="homes-heading">
        <div className="section-heading"><h2 id="homes-heading">Your homes</h2><Link className="text-link" to="/home/new">New home</Link></div>
        {homes.length ? <div className="room-list">{homes.map(home => <article key={home.id} className="room-row">
          <span className="room-glyph" aria-hidden="true" />
          <div><Link className="room-row__title" to={"/home/" + home.id}>{home.name}</Link>
            <p className="measure">{home.bhk} BHK · {home.rooms.length} rooms</p></div>
          <Link className="btn btn-secondary btn-sm" to={"/home/" + home.id}>Open home</Link>
        </article>)}</div> : !loading && <p className="library-empty">Create a 1, 2, or 3 BHK project to organize multiple rooms.</p>}
      </section>

      <section className="room-library" aria-labelledby="rooms-heading">
        <div className="section-heading">
          <h2 id="rooms-heading">Standalone rooms</h2>
          {!loading && <span className="measure">{rooms.length} {rooms.length === 1 ? "room" : "rooms"}</span>}
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {loading ? <p role="status" className="library-empty">Loading rooms…</p> : rooms.length ? (
          <div className="room-list">
            {rooms.map(room => <article key={room.id} className="room-row">
              <span className="room-glyph" aria-hidden="true" />
              <div>
                <Link className="room-row__title" to={"/room/" + room.id + "/plan"}>{room.name}</Link>
                <p className="measure">{room.length_m} × {room.width_m} m · {(room.length_m * room.width_m).toFixed(1)} m²</p>
              </div>
              {remove?.id === room.id ? <div className="actions" role="group" aria-label={"Delete " + room.name}>
                <span>Delete room?</span><button className="btn btn-danger btn-sm" disabled={deleting} onClick={confirmDelete}>Delete</button>
                <button className="btn btn-ghost btn-sm" disabled={deleting} onClick={() => setRemove(null)}>Cancel</button>
              </div> : <div className="actions">
                <Link className="btn btn-secondary btn-sm" to={"/room/" + room.id + "/plan"}>Open plan</Link>
                <button className="btn btn-ghost btn-sm" aria-label={"Delete " + room.name} onClick={() => setRemove(room)}>Delete</button>
              </div>}
            </article>)}
          </div>
        ) : <p className="library-empty">Rooms you create will appear here.</p>}
      </section>
    </div>
  );
}
