import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { arrangeRoom, getGoldenRoomSpec, getRoom, getSurfaceUrl, listFurniture } from "../api";
import type { Furniture, GoldenRoomSpec, Room, Surface } from "../api";
import { Room3DCanvas } from "../components/Room3DCanvas";
import type { CameraPreset, Furniture3DItem, LightMode, RenderMode, Room3DCanvasRef } from "../components/Room3DCanvas";
import { describeOpenings } from "../components/openingClearance";
import RoomHeader from "../components/RoomHeader";

const SAMPLE_LAYOUTS = [
  ["balanced", "Balanced"], ["open_space", "Open space"], ["work_focused", "Study focus"], ["cluttered", "Cluttered"],
] as const;

export default function Room3DPage() {
  const { roomId } = useParams<{ roomId?: string }>();
  const canvas = useRef<Room3DCanvasRef>(null);
  const sample = !roomId || roomId === "demo" || roomId === "golden";
  const [spec, setSpec] = useState<GoldenRoomSpec | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [furniture, setFurniture] = useState<Furniture[]>([]);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState<CameraPreset>("dollhouse");
  const [mode, setMode] = useState<RenderMode>("twin");
  const [light, setLight] = useState<LightMode>("day");
  const [cutaway, setCutaway] = useState(true);
  const [showOpenings, setShowOpenings] = useState(true);
  const [viewSurface, setViewSurface] = useState<Surface>();
  const [layout, setLayout] = useState("balanced");
  const [selected, setSelected] = useState<Furniture3DItem | null>(null);
  const [exported, setExported] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [arrangeMessage, setArrangeMessage] = useState("");

  useEffect(() => {
    let active = true;
    setRoom(null);
    setSpec(null);
    setSelected(null);
    setError("");
    const failed = (reason: Error) => { if (active) setError(reason.message); };
    if (sample) getGoldenRoomSpec().then(data => { if (active) setSpec(data); }).catch(failed);
    else if (roomId) Promise.all([getRoom(roomId), listFurniture(roomId)])
      .then(([data, items]) => {
        if (active) {
          setRoom(data);
          setFurniture(items);
          const capturedWalls = data.captured_surfaces?.filter(face => face !== "floor") ?? [];
          const focus = capturedWalls.length === 1 ? capturedWalls[0] : undefined;
          setViewSurface(focus);
          setCutaway(!focus);
        }
      }).catch(failed);
    return () => { active = false; };
  }, [roomId, sample]);

  const roomName = sample ? spec?.name ?? "Sample bedroom" : room?.name ?? "Room";
  const length = sample ? spec?.dimensions.length_m : room?.length_m;
  const width = sample ? spec?.dimensions.width_m : room?.width_m;
  const height = sample ? spec?.dimensions.height_m ?? 2.6 : room?.height_m ?? 2.6;
  const envelope = useMemo(() => room ? {
    doors: room.doors,
    windows: room.windows,
    surfaces: Object.fromEntries((room.captured_surfaces ?? []).map(face => [face, getSurfaceUrl(room.id, face)])),
  } : undefined, [room]);
  const arrangement = spec?.layouts[layout];
  const activeItems: Furniture3DItem[] = !sample
    ? furniture.filter(item => item.x_m !== null && item.y_m !== null).map(item => ({
      id: item.id, name: item.name, type: item.type, x: item.x_m ?? 0, y: item.y_m ?? 0,
      w: item.width_m, d: item.depth_m, h: item.height_m, rot: item.rotation_deg,
    }))
    : layout === "cluttered" ? [
      { id: "bed", name: "Bed", type: "bed", x: .8, y: .2, w: 1.6, d: 2, h: .55, rot: 90 },
      { id: "wardrobe", name: "Wardrobe", type: "wardrobe", x: 2.2, y: 1.8, w: 1.2, d: .6, h: 2.1, rot: 0 },
      { id: "desk", name: "Desk", type: "desk", x: .2, y: 2.6, w: 1.2, d: .6, h: .75, rot: 0 },
    ] : (arrangement?.furniture ?? []).map((item, index) => ({ ...item, id: item.type + "-" + index }));

  const openings = length && width && showOpenings
    ? describeOpenings({ length_m: length, width_m: width, doors: (sample ? spec?.doors : room?.doors) ?? [],
        obstacles: room?.obstacles }, activeItems)
    : [];
  const blockedOpenings = openings.filter(o => o.blockers.length);
  const unplaced = !sample ? furniture.filter(item => item.x_m === null || item.y_m === null) : [];

  function snapshot() {
    const image = canvas.current?.takeSnapshot();
    if (!image) return;
    const link = document.createElement("a");
    link.href = image;
    link.download = "spacecraft-room.png";
    link.click();
    setExported(true);
  }

  async function arrange() {
    if (!roomId || arranging) return;
    setArranging(true);
    setError("");
    setArrangeMessage("");
    try {
      const result = await arrangeRoom(roomId);
      setFurniture(await listFurniture(roomId));
      setSelected(null);
      setArrangeMessage(result.unplaced ? "Some pieces still need a position." : "Furniture rearranged.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not arrange the furniture.");
    } finally {
      setArranging(false);
    }
  }

  return <div className="page">
    {sample ? <header className="title-block"><Link className="back-link" to="/">All rooms</Link>
      <h1>Sample bedroom</h1><p>Explore different furniture arrangements and see the room from different angles.</p>
    </header> : <RoomHeader room={room} />}
    {error && <p role="alert" className="error">{error}</p>}
    {length && width ? <div className="studio-grid studio-grid--canvas">
      <section className="panel drawing-panel">
        <header className="panel-heading"><h2>3D viewer</h2><span className="measure">{length} × {width} × {height} m</span></header>
        <div className="viewer-toolbar">
          {sample && <>
            <label>Arrangement<select value={layout} onChange={e => { setLayout(e.target.value); setSelected(null); }}>
              {SAMPLE_LAYOUTS.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select></label>
            <label>Display<select value={mode} onChange={e => setMode(e.target.value as RenderMode)}>
              <option value="twin">Room model</option><option value="points">Sample points</option>
              <option value="mesh">Wireframe</option><option value="heatmap">Illustrative clearance</option>
            </select></label>
          </>}
          <label>Camera<select value={viewSurface ?? camera} onChange={e => {
            const face = room?.captured_surfaces?.find(value => value === e.target.value);
            setViewSurface(face);
            if (face) setCutaway(false);
            else setCamera(e.target.value as CameraPreset);
          }}>
            <option value="dollhouse">Dollhouse</option><option value="walkthrough">Eye level</option>
            <option value="topdown">Top down</option><option value="free">Free orbit</option>
            {room?.captured_surfaces?.map(face => <option key={face} value={face}>View {face === "floor" ? "captured floor" : face + " wall"}</option>)}
          </select></label>
          <label>Lighting<select value={light} onChange={e => setLight(e.target.value as LightMode)}>
            <option value="day">Daylight</option><option value="night">Night</option>
          </select></label>
          <label className="check-row"><input type="checkbox" checked={cutaway} onChange={e => setCutaway(e.target.checked)} />Cutaway</label>
          <label className="check-row"><input type="checkbox" checked={showOpenings} onChange={e => setShowOpenings(e.target.checked)} />Opening clearance</label>
        </div>
        <div className="viewer-canvas">
          <Room3DCanvas ref={canvas} length_m={length} width_m={width} height_m={height}
            doors={sample ? spec?.doors : room?.doors} windows={sample ? spec?.windows : room?.windows}
            furniture={activeItems} openings={openings} envelope={envelope} viewSurface={sample ? undefined : viewSurface}
            renderMode={sample ? mode : "twin"} cameraPreset={camera}
            lightMode={light} cutaway={cutaway} selectedId={selected?.id ?? null} onSelectFurniture={setSelected} />
          <p className="viewer-instructions">Drag to orbit · Scroll or pinch to zoom · Select a piece to inspect it</p>
        </div>
        <footer className="panel-footer actions">
          <button className="btn btn-secondary btn-sm" onClick={snapshot}>{exported ? "Save another image" : "Save image"}</button>
          <button className="btn btn-secondary btn-sm" onClick={() => canvas.current?.exportOBJ()}>Download OBJ</button>
          {room && <Link className="btn btn-secondary btn-sm" to={"/scan?room=" + room.id}>
            {room.captured_surfaces?.length ? "Add or replace video surfaces" : "Add room footage"}
          </Link>}
        </footer>
      </section>
      <aside className="panel">
        <header className="panel-heading"><h2>Furniture</h2><span className="measure">{activeItems.length} placed</span></header>
        {activeItems.length > 0 ? <ul className="selection-list">
          {activeItems.map(item => <li key={item.id}><button className="selection-button" aria-pressed={selected?.id === item.id}
            onClick={() => setSelected(item)}><strong>{item.name}</strong><span>{item.w} × {item.d} m</span></button></li>)}
        </ul> : <p className="panel-note">Place furniture on the floor plan or apply an optimized layout to see it here.</p>}
        {unplaced.length > 0 && room && <p className="panel-note">
          Needs placement: {unplaced.map(item => item.name).join(", ")}. <Link to={"/room/" + room.id + "/plan"}>Open floor plan</Link>
        </p>}
        {room && furniture.length > 0 && <div className="panel-padded">
          <button className="btn btn-secondary btn-sm" disabled={arranging} onClick={arrange}>
            {arranging ? "Arranging…" : "Arrange furniture"}
          </button>
          {arrangeMessage && <p role="status">{arrangeMessage}</p>}
        </div>}
        {openings.length > 0 && <div className="panel-padded inspector-detail">
          <h3>Opening clearance</h3>
          <p>Outlines include the swing or pull distance and space to stand. Red shows an obstruction.</p>
          {blockedOpenings.length ? <ul>{blockedOpenings.map(o => <li key={o.id}>{o.label}: {o.blockers.join(", ")}</li>)}</ul>
            : <p role="status">Opening space is clear.</p>}
        </div>}
        {selected && <div className="panel-padded inspector-detail">
          <h3>{selected.name}</h3>
          <dl className="viewer-values">
            <div><dt>Height</dt><dd>{selected.h} m</dd></div><div><dt>Rotation</dt><dd>{selected.rot}°</dd></div>
            <div><dt>Floor X</dt><dd>{selected.x} m</dd></div><div><dt>Floor Y</dt><dd>{selected.y} m</dd></div>
          </dl>
        </div>}
        {room && !!room.captured_surfaces?.length && <p className="panel-note">
          {room.captured_surfaces.length} of 5 surfaces use frames from your video. Room geometry follows your measurements.
        </p>}
        {sample && <p className="panel-note">{arrangement?.rationale ?? "The bed overlaps the door swing in this example."}</p>}
      </aside>
    </div> : !error && <p role="status">Loading {roomName}…</p>}
  </div>;
}
