import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { addHomeRoom, createHome, getHome } from "../api";
import type { HomeProject } from "../api";

const options = [1, 2, 3] as const;

export default function HomeProjectPage() {
  const { homeId } = useParams<{ homeId: string }>();
  const navigate = useNavigate();
  const [home, setHome] = useState<HomeProject | null>(null);
  const [name, setName] = useState("");
  const [bhk, setBhk] = useState<HomeProject["bhk"]>(2);
  const [extraRoom, setExtraRoom] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!homeId) return;
    let active = true;
    setHome(null);
    setError("");
    getHome(homeId).then(data => { if (active) setHome(data); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [homeId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      if (homeId) {
        setHome(await addHomeRoom(homeId, extraRoom.trim()));
        setExtraRoom("");
      } else {
        const created = await createHome(name.trim() || "My home", bhk);
        navigate("/home/" + created.id);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the home.");
    } finally {
      setPending(false);
    }
  }

  return <div className="page">
    <Link className="back-link" to="/">All projects</Link>
    <header className="title-block">
      <h1>{home?.name ?? (homeId ? "Home project" : "Plan a home")}</h1>
      <p>{home ? home.bhk + " BHK · " + home.rooms.filter(slot => slot.room_id).length + " of " + home.rooms.length + " rooms set up" :
        homeId ? "" : "Start with bedrooms, a living room, and a kitchen. Add other rooms as needed."}</p>
    </header>
    {error && <p role="alert" className="error">{error}</p>}
    {!homeId ? <form className="panel panel-padded form-stack project-form" onSubmit={submit}>
      <label>Home name<input value={name} maxLength={80} placeholder="My home" onChange={e => setName(e.target.value)} /></label>
      <fieldset className="form-section">
        <legend>Choose a floor plan type</legend>
        <div className="bhk-options">
          {options.map(option => <label key={option}>
            <input type="radio" name="bhk" value={option} checked={bhk === option} onChange={() => setBhk(option)} />
            <span><strong>{option} BHK</strong><small>{option} {option === 1 ? "bedroom" : "bedrooms"}, living room, kitchen</small></span>
          </label>)}
        </div>
      </fieldset>
      <button className="btn btn-primary" disabled={pending}>{pending ? "Creating home…" : "Create home"}</button>
    </form> : home ? <div className="studio-grid studio-grid--canvas">
      <section className="panel">
        <header className="panel-heading"><h2>Rooms</h2><span className="measure">{home.rooms.length} rooms</span></header>
        <ul className="home-slot-list">
          {home.rooms.map(slot => {
            const params = new URLSearchParams({ home: home.id, slot: slot.id, name: slot.name }).toString();
            return <li key={slot.id}>
              <div><strong>{slot.name}</strong><p>{slot.room_id ? (slot.length_m + " × " + slot.width_m + " m" + (slot.captured ? " · Model has video textures" : "")) : "Ready to set up"}</p></div>
              {slot.room_id ? <div className="actions">
                <Link className="btn btn-secondary btn-sm" to={"/room/" + slot.room_id + "/plan"}>Floor plan</Link>
                <Link className="btn btn-primary btn-sm" to={"/room/" + slot.room_id + "/3d"}>Open 3D</Link>
              </div> : <div className="actions">
                <Link className="btn btn-primary btn-sm" to={"/scan?" + params}>Capture room</Link>
                <Link className="btn btn-secondary btn-sm" to={"/room/new?" + params}>Draw manually</Link>
              </div>}
            </li>;
          })}
        </ul>
      </section>
      <form className="panel panel-padded form-stack" onSubmit={submit}>
        <h2>Add a room</h2>
        <label>Room name<input required maxLength={80} placeholder="e.g. Bathroom" value={extraRoom} onChange={e => setExtraRoom(e.target.value)} /></label>
        <button className="btn btn-secondary" disabled={pending || !extraRoom.trim()}>Add room</button>
      </form>
    </div> : !error && <p role="status">Loading home…</p>}
  </div>;
}
