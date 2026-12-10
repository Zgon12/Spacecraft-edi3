import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { createRoom } from "../api";
import type { RoomCapture } from "../api";
import DraftPlan, { sampleRoom } from "../components/DraftPlan";
import type { ScanSize } from "../components/scanGeometry";

type Opening = { enabled: boolean; wall: string; center: number; span: number };
const walls = ["south", "north", "west", "east"];
const horizontal = (wall: string) => wall === "south" || wall === "north";
const openingAlong = (opening: Opening, length: number, width: number) => horizontal(opening.wall) ? length : width;

function OpeningFields({ name, value, length, width, onChange }: {
  name: string; value: Opening; length: number; width: number; onChange: (value: Opening) => void;
}) {
  const wallLength = openingAlong(value, length, width);
  const clampCenter = (center: number, span: number, available: number) =>
    Math.max(span / 2, Math.min(center, available - span / 2));
  return <fieldset className="form-section">
    <legend>{name}</legend>
    <label className="check-row"><input type="checkbox" checked={value.enabled}
      onChange={event => onChange({ ...value, enabled: event.target.checked })} />Include {name.toLowerCase()}</label>
    {value.enabled && <div className="field-grid field-grid--three">
      <label>Wall<select value={value.wall} onChange={event => {
        const wall = event.target.value;
        const available = horizontal(wall) ? length : width;
        onChange({ ...value, wall, center: clampCenter(value.center, value.span, available) });
      }}>{walls.map(wall => <option key={wall} value={wall}>{wall[0].toUpperCase() + wall.slice(1)}</option>)}</select></label>
      <label>Center (m)<input type="number" min="0" max={wallLength} step="any" required value={value.center}
        onChange={event => onChange({ ...value, center: Number(event.target.value) })} /></label>
      <label>Width (m)<input type="number" min=".1" max={wallLength} step="any" required value={value.span}
        onChange={event => onChange({ ...value, span: Number(event.target.value) })} /></label>
    </div>}
  </fieldset>;
}

export default function RoomSetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const homeId = params.get("home");
  const slotId = params.get("slot");
  const { capture, dimensions } = (location.state as { capture?: RoomCapture; dimensions?: ScanSize } | null) ?? {};
  const [name, setName] = useState(params.get("name") || "");
  const [height, setHeight] = useState(dimensions?.height ?? (capture ? 0 : 2.6));
  const [length, setLength] = useState(dimensions?.length ?? (capture ? 0 : sampleRoom.length_m));
  const [width, setWidth] = useState(dimensions?.width ?? (capture ? 0 : sampleRoom.width_m));
  const [door, setDoor] = useState<Opening>({ enabled: !capture, wall: "south", center: 1, span: .9 });
  const [window, setWindow] = useState<Opening>({ enabled: !capture, wall: "north", center: 2.1, span: 1.2 });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function position(opening: Opening): [number, number] {
    return horizontal(opening.wall) ? [opening.center, opening.wall === "north" ? width : 0]
      : [opening.wall === "east" ? length : 0, opening.center];
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    for (const [label, opening] of [["door", door], ["window", window]] as const) {
      if (opening.enabled && (opening.center - opening.span / 2 < -1e-8 ||
          opening.center + opening.span / 2 > openingAlong(opening, length, width) + 1e-8)) {
        setError("Move the " + label + " so both edges fit on its wall.");
        return;
      }
    }
    const payload = (opening: Opening) => {
      const [center_x, center_y] = position(opening);
      return opening.enabled ? [{ wall: opening.wall, center_x, center_y, width: opening.span }] : [];
    };
    const furniture = capture?.furniture?.map(item => {
      if (!dimensions || item.x_m === null || item.y_m === null) return item;
      const [w, d] = item.rotation_deg === 90 ? [item.depth_m, item.width_m] : [item.width_m, item.depth_m];
      if (w > length || d > width) return { ...item, x_m: null, y_m: null };
      const x = (item.x_m + w / 2) * length / dimensions.length - w / 2;
      const y = (item.y_m + d / 2) * width / dimensions.width - d / 2;
      return { ...item, x_m: Math.max(0, Math.min(length - w, x)), y_m: Math.max(0, Math.min(width - d, y)) };
    });
    setSubmitting(true);
    try {
      const room = await createRoom({ name: name.trim() || "My room", length_m: length, width_m: width,
        doors: payload(door), windows: payload(window),
        home_id: homeId ?? undefined, slot_id: slotId ?? undefined,
        capture: capture ? { ...capture, height_m: height, furniture } : undefined });
      navigate("/room/" + room.id + (capture ? "/3d" : "/furniture"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the room.");
    } finally {
      setSubmitting(false);
    }
  }

  const previewOpening = (id: string, opening: Opening) => opening.enabled
    ? [{ id, wall: opening.wall, center: position(opening), width: opening.span }] : [];

  return <div className="page">
    <Link to={homeId ? "/home/" + homeId : "/"} className="back-link">{homeId ? "Back to home project" : "All rooms"}</Link>
    <div className="title-block"><h1>{capture ? "Measure your captured room" : "Draw your room"}</h1>
      <p>{dimensions ? "Review the room dimensions and add any door or window openings." : capture ? "Enter the real dimensions and mark any openings to scale your video surfaces." :
        "Enter the wall lengths and mark the openings before adding furniture."}</p>
      {!capture && <Link className="text-link" to={"/scan" + location.search}>Start from a room video instead</Link>}
    </div>
    <div className="studio-grid studio-grid--setup">
      <form className="panel panel-padded" onSubmit={create}>
        <section className="form-section">
          <h2>Room dimensions</h2>
          <label>Room name<input placeholder="e.g. Main bedroom" value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
          <div className="field-grid">
            <label>Length (m)<input type="number" min="1" max="20" step="any" required value={length || ""} placeholder="e.g. 4.2" onChange={event => setLength(Number(event.target.value))} /></label>
            <label>Width (m)<input type="number" min="1" max="20" step="any" required value={width || ""} placeholder="e.g. 3.5" onChange={event => setWidth(Number(event.target.value))} /></label>
          </div>
          {capture && <label className="capture-height">Ceiling height (m)<input type="number" min="1.5" max="8" step="any"
            required value={height || ""} placeholder="e.g. 2.6" onChange={event => setHeight(Number(event.target.value))} /></label>}
        </section>
        <OpeningFields name="Door" value={door} length={length} width={width} onChange={setDoor} />
        <OpeningFields name="Window" value={window} length={length} width={width} onChange={setWindow} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={submitting}>{submitting ? "Creating room…" : capture ? "Build my 3D room" : "Create room & add furniture"}</button>
      </form>
      <section className="panel drawing-panel" aria-label="Live room preview">
        <header className="panel-heading"><h2>Room preview</h2><span className="measure">{(length * width).toFixed(1)} m²</span></header>
        <DraftPlan grid room={{ length_m: length, width_m: width, doors: previewOpening("door", door), windows: previewOpening("window", window) }}
          label="Live floor plan preview" />
        <p className="panel-note">Measure door and window centers from the left corner on horizontal walls or the bottom corner on vertical walls.</p>
      </section>
    </div>
  </div>;
}
