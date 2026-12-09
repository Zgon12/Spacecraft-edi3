import { useEffect, useState, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Group, Layer, Line, Rect, Stage, Text } from "react-konva";
import DraftPlan, { PlanFurniture } from "../components/DraftPlan";
import type { Projection } from "../components/DraftPlan";
import RoomHeader from "../components/RoomHeader";
import { applyLayout, compareRoom, getRoom, listFurniture, optimizeRoom } from "../api";
import type {
  Algorithm, Analysis, Bounds, Furniture, Layout, Objective, Preferences, Profile,
  Room, SearchStats, Weights,
} from "../api";

const algorithms: Record<Algorithm, string> = {
  baseline: "Original grid", multi_grid: "Multi-objective grid", genetic: "Genetic algorithm",
};
const names: Record<Objective, string> = {
  accessibility: "Accessibility", movement: "Movement efficiency",
  open_space: "Connected open space", ergonomics: "Ergonomic usability", preferences: "Preferences",
};
const profiles: Record<Profile, string> = {
  student: "Student", accessibility: "Accessibility", work_from_home: "Work from home",
  maximum_space: "Maximum usable space", custom: "Custom",
};
const initialWeights: Weights = {
  accessibility: 20, movement: 20, open_space: 15, ergonomics: 20, preferences: 25,
};
const zoneDefaults: Record<string, number> = {
  wardrobe: .75, desk: .85, chair: .65, bed: .65, drawer: .75, dresser: .75,
  sofa: .65, table: .65, shelf: .55,
};
const objectives = Object.keys(names) as Objective[];
const heatColors = ["#d9856d", "#8fb995", "#d7af5a", "#929a8f"];
const legend = ["Disconnected", "Reachable", "Insufficient clearance", "Furniture or obstacle"];
const format = (n: number) => Number(n.toFixed(1)).toString();
type Comparison = Awaited<ReturnType<typeof compareRoom>>;
type Overlays = { heatmap: boolean; paths: boolean; zones: boolean };

function Heatmap({ grid, room, p }: { grid: Analysis["heatmap"]; room: Room; p: Projection }) {
  let index = 0;
  const rectangles = [];
  for (const [state, size] of grid.runs) {
    let remaining = size;
    while (remaining > 0) {
      const col = index % grid.cols;
      const row = Math.floor(index / grid.cols);
      const count = Math.min(grid.cols - col, remaining);
      const x = col * grid.cell_m;
      const y = row * grid.cell_m;
      const height = Math.min(grid.cell_m, room.width_m - y);
      rectangles.push(<Rect key={index} x={p.x(x)} y={p.y(y + height)}
        width={Math.max(0, Math.min(count * grid.cell_m, room.length_m - x)) * p.scale}
        height={Math.max(0, height) * p.scale} fill={heatColors[state]} opacity={.54} />);
      index += count;
      remaining -= count;
    }
  }
  return <Group listening={false}>{rectangles}</Group>;
}

function ResearchPlan({ room, items, layout, overlays, focus, onFocus }: {
  room: Room; items: Furniture[]; layout?: Layout; overlays: Overlays;
  focus: string | null; onFocus: (id: string) => void;
}) {
  const analysis = layout?.analysis;
  const placements = new Map(layout?.placements.map(pose => [pose.furniture_id, pose]));
  const targets = analysis?.destinations.filter(d => !focus || focus === d.furniture_id);
  return <DraftPlan room={room} grid={!analysis || !overlays.heatmap} maxHeight={420}
    label={analysis ? "Floor plan with computed accessibility overlays" : "Current room plan"}>
    {p => {
      const zone = (box: Bounds, fill: string, ink?: string) =>
        <Rect x={p.x(box[0])} y={p.y(box[3])} width={(box[2] - box[0]) * p.scale}
          height={(box[3] - box[1]) * p.scale} fill={fill} stroke={ink} dash={[5, 3]} listening={false} />;
      return <>
        {analysis && overlays.heatmap && <Heatmap grid={analysis.heatmap} room={room} p={p} />}
        {analysis?.obstacles.map((box, index) => <Group key={index}>{zone(box, "#858f83")}</Group>)}
        {overlays.zones && analysis?.door_zones.map((box, index) =>
          <Group key={index}>{zone(box, "#e4bc7647", "#875b30")}</Group>)}
        {overlays.zones && targets?.map(d => <Group key={d.furniture_id}>
          {zone(d.zone, "#8aa9b238", d.usable ? "#356779" : "#a83a2c")}
        </Group>)}
        {items.map(item => {
          const pose = placements.get(item.id);
          if (layout && !pose && !analysis?.destinations.some(d => d.furniture_id === item.id)) return null;
          return <PlanFurniture key={item.id} piece={pose ? { ...item, ...pose } : item}
            projection={p} active={focus === item.id} onSelect={layout ? () => onFocus(item.id) : undefined} />;
        })}
        {overlays.paths && targets?.map(d => <Line key={d.furniture_id}
          points={d.path.flatMap(([x, y]) => [p.x(x), p.y(y)])} stroke="#245b63"
          strokeWidth={focus ? 3 : 1.8} dash={[5, 3]} listening={false} />)}
      </>;
    }}
  </DraftPlan>;
}

function Convergence({ search }: { search: SearchStats }) {
  const { convergence, evaluations } = search;
  if (!convergence.length) return null;
  const last = convergence[convergence.length - 1][1];
  const maxY = Math.max(100, last);
  const x = (n: number) => 30 + n / Math.max(1, evaluations) * 252;
  const y = (score: number) => 81 - score / maxY * 68;
  const points = convergence.flatMap(([n, score], i) => i ? [x(n), y(convergence[i - 1][1]), x(n), y(score)] : [x(n), y(score)]);
  points.push(x(evaluations), y(last));
  return (
    <div className="convergence">
      <p>Best score by evaluation</p>
      <Stage width={296} height={104} aria-label={"Best search score " + format(last) + " after " + evaluations + " evaluations"}>
        <Layer listening={false}>
          <Line points={[30, 12, 30, 81, 282, 81]} stroke="#788a7d" />
          <Line points={points} stroke="#24674b" strokeWidth={2} />
          <Text x={2} y={8} text={format(maxY)} fill="#53655b" fontSize={10} />
          <Text x={28} y={88} text="0" fill="#53655b" fontSize={10} />
          <Text x={250} y={88} width={34} align="right" text={String(evaluations)} fill="#53655b" fontSize={10} />
        </Layer>
      </Stage>
    </div>
  );
}

function ComparisonTable({ results, selected, onSelect }: {
  results: Comparison; selected: Algorithm; onSelect: (id: Algorithm) => void;
}) {
  return (
    <section className="panel research-scroll">
      <header className="panel-heading"><h2>Algorithm comparison</h2><span>Best layout from each search</span></header>
      <table className="research-table">
        <thead><tr><th scope="col">Algorithm</th><th scope="col">Overall / 100</th>
          <th scope="col">Access</th><th scope="col">Usable area</th><th scope="col">Ergonomics</th>
          <th scope="col">Travel</th><th scope="col">Search</th><th scope="col">Evaluations</th></tr></thead>
        <tbody>{(Object.keys(results) as Algorithm[]).map(id => {
          const run = results[id];
          const m = run.layouts[0]?.analysis;
          return <tr key={id}>
            <th scope="row"><button type="button" className="table-select"
              aria-pressed={id === selected} onClick={() => onSelect(id)}>{algorithms[id]}</button></th>
            <td>{m ? format(m.score) : "No layout"}</td>
            <td>{m ? format(m.objectives.accessibility) + "%" : "–"}</td>
            <td>{m ? format(m.usable_area_m2) + " m²" : "–"}</td>
            <td>{m ? format(m.objectives.ergonomics) + "%" : "–"}</td>
            <td>{m?.average_distance_m != null ? format(m.average_distance_m) + " m" : "–"}</td>
            <td>{Math.round(run.runtime_ms)} ms</td>
            <td>{run.evaluations} / {run.budget}</td>
          </tr>;
        })}</tbody>
      </table>
    </section>
  );
}

export default function OptimizePage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const [room, setRoom] = useState<Room | null>(null);
  const [items, setItems] = useState<Furniture[]>([]);
  const [layouts, setLayouts] = useState<Layout[]>([]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [selected, setSelected] = useState<Algorithm>("multi_grid");
  const [algorithm, setAlgorithm] = useState<Algorithm>("multi_grid");
  const [profile, setProfile] = useState<Profile>("student");
  const [weights, setWeights] = useState<Weights>(initialWeights);
  const [zoneDepths, setZoneDepths] = useState<Record<string, number>>({});
  const [clearance, setClearance] = useState(.60);
  const [budget, setBudget] = useState(150);
  const [seed, setSeed] = useState(42);
  const [fixed, setFixed] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<Preferences>({ keep_walkway: true });
  const [overlays, setOverlays] = useState<Overlays>({ heatmap: true, paths: true, zones: false });
  const [focus, setFocus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [activeLayout, setActiveLayout] = useState(0);
  const outcome = useRef<HTMLElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!roomId) return;
    let active = true;
    setRoom(null);
    setItems([]);
    setLayouts([]);
    setComparison(null);
    setFixed([]);
    setError("");
    Promise.all([getRoom(roomId), listFurniture(roomId)]).then(([data, furniture]) => {
      if (active) { setRoom(data); setItems(furniture); }
    }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [roomId]);

  async function run(compare: boolean) {
    if (!roomId || pending) return;
    setPending(true);
    setError("");
    try {
      const options = { algorithm, profile, clearance_m: clearance, fixed_furniture_ids: fixed, budget, seed,
        preferences: prefs, zone_depths: zoneDepths, custom_weights: profile === "custom" ? weights : undefined };
      if (compare) {
        setComparison(await compareRoom(roomId, options));
        setSelected(algorithm);
        setLayouts([]);
      } else {
        setLayouts(await optimizeRoom(roomId, options));
        setComparison(null);
      }
      setFocus(null);
      setActiveLayout(0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Optimization failed");
    } finally {
      setPending(false);
    }
  }

  async function use(layout: Layout, view: "plan" | "3d") {
    if (!roomId || pending) return;
    setPending(true);
    setError("");
    try {
      await applyLayout(roomId, layout.id);
      navigate("/room/" + roomId + "/" + view);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply layout");
    } finally {
      setPending(false);
    }
  }

  const results = comparison ? comparison[selected].layouts : layouts;
  const stats = comparison ? comparison[selected] : results[0]?.search;
  const toggleFocus = (id: string) => setFocus(current => current === id ? null : id);
  const customTotal = objectives.reduce((sum, name) => sum + weights[name], 0);
  const canRun = !!room && items.length > fixed.length && clearance >= .25 && clearance <= 1.8 &&
    (profile !== "custom" || customTotal > 0) &&
    Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 &&
    Number.isInteger(budget) && budget >= 1 && budget <= 2000 &&
    Object.values(zoneDepths).every(depth => depth >= .1 && depth <= 2.5);


  const layout = results[activeLayout];
  const metrics = layout?.analysis;
  const hasPlaced = items.some(item => item.x_m !== null && item.y_m !== null);

  function selectLayout(index: number) {
    setActiveLayout(index);
    setFocus(null);
  }

  return <div className="page">
    <RoomHeader room={room} />
    {error && <p role="alert" className="error">{error}</p>}
    {room && <div className="studio-grid studio-grid--results">
      <aside className="panel settings">
        <header className="panel-heading"><h2>Search settings</h2></header>
        <fieldset className="settings-fields form-stack" disabled={pending}>
          <label>Profile<select value={profile} onChange={e => setProfile(e.target.value as Profile)}>
            {(Object.keys(profiles) as Profile[]).map(id => <option key={id} value={id}>{profiles[id]}</option>)}
          </select></label>
          {profile === "custom" && <div className="weight-fields">
            {objectives.map(name => <label key={name}><span>{names[name]}<strong>{customTotal ? format(100 * weights[name] / customTotal) : 0}%</strong></span>
              <input type="range" min="0" max="100" value={weights[name]} onChange={e => setWeights({ ...weights, [name]: Number(e.target.value) })} />
            </label>)}
          </div>}
          <label>Movement clearance (m)<input type="number" min=".25" max="1.8" step=".05"
            value={clearance} onChange={e => setClearance(Number(e.target.value))} /></label>
          <label>Algorithm<select value={algorithm} onChange={e => setAlgorithm(e.target.value as Algorithm)}>
            {(Object.keys(algorithms) as Algorithm[]).map(id => <option key={id} value={id}>{algorithms[id]}</option>)}
          </select></label>
          {items.length === 0 && <Link className="text-link" to={"/room/" + room.id + "/furniture"}>Add furniture to begin</Link>}
          <button className="btn btn-primary" disabled={!canRun} onClick={() => void run(false)}>Optimize layout</button>
          <button className="btn btn-secondary" disabled={!canRun} onClick={() => void run(true)}>Compare all searches</button>
          <details className="settings-detail">
            <summary>Placement preferences</summary>
            <div className="form-stack">
              <label>Wardrobe placement<select value={prefs.wardrobe_corner || ""}
                onChange={e => setPrefs({ ...prefs, wardrobe_corner: e.target.value || null })}>
                <option value="">Any position</option><option value="any_wall">Any wall</option>
                {["ne", "nw", "se", "sw"].map(value => <option key={value} value={value}>{value.toUpperCase()} corner</option>)}
              </select></label>
              {([["bed_not_door", "Bed away from entrance"], ["desk_near_window", "Desk near window"],
                ["keep_walkway", "Prioritize usable exits"]] as const).map(([key, label]) => <label className="check-row" key={key}>
                <input type="checkbox" checked={!!prefs[key]} onChange={e => setPrefs({ ...prefs, [key]: e.target.checked })} />{label}
              </label>)}
            </div>
          </details>
          <details className="settings-detail">
            <summary>Advanced settings</summary>
            <div className="form-stack">
              <label>Maximum evaluations<input type="number" min="1" max="2000" step="1" value={budget} onChange={e => setBudget(Number(e.target.value))} /></label>
              <label>Random seed<input type="number" min="0" max="4294967295" step="1" value={seed} onChange={e => setSeed(Number(e.target.value))} /></label>
              {[...new Set(items.map(item => item.type))].map(type => <label key={type} className="type-label">
                {type} access depth (m)<input type="number" min=".1" max="2.5" step=".05"
                  value={zoneDepths[type] ?? zoneDefaults[type] ?? .65}
                  onChange={e => setZoneDepths({ ...zoneDepths, [type]: Number(e.target.value) })} />
              </label>)}
              {hasPlaced ? items.filter(item => item.x_m !== null && item.y_m !== null).map(item => <label key={item.id} className="check-row">
                <input type="checkbox" checked={fixed.includes(item.id)}
                  onChange={e => setFixed(e.target.checked ? [...fixed, item.id] : fixed.filter(id => id !== item.id))} />Keep {item.name} fixed
              </label>) : <p>Place furniture on the floor plan to lock its position during a search.</p>}
            </div>
          </details>
        </fieldset>
        {pending && <p className="panel-note" role="status">Calculating layouts…</p>}
      </aside>
      <section className="results-workspace" ref={outcome} aria-label="Optimization results">
        <section className="panel drawing-panel">
          <header className="panel-heading">
            <div><h2>{layout ? "Layout " + (activeLayout + 1) : stats ? "No feasible layout" : "Room plan"}</h2>
              {stats && <p>{algorithms[stats.algorithm]}{metrics ? " · " + profiles[metrics.profile] : ""}</p>}</div>
            <div className="actions">
            {metrics && <div className="score-mark" aria-label={"Layout score " + format(metrics.score) + " out of 100"}>
              {format(metrics.score)}<span> / 100</span>
            </div>}
            {results.length > 1 && <div className="segments" role="group" aria-label="Candidate layout">
              {results.map((candidate, index) => <button key={candidate.id} type="button" aria-pressed={activeLayout === index}
                onClick={() => selectLayout(index)} aria-label={"Layout " + (index + 1)}>{index + 1}</button>)}
            </div>}
            </div>
          </header>
          {metrics && <div className="overlay-controls" aria-label="Floor plan overlays">
            {([["heatmap", "Heatmap"], ["paths", "Routes"], ["zones", "Access zones"]] as const)
              .map(([key, label]) => <label key={key} className="check-row"><input type="checkbox" checked={overlays[key]}
                onChange={e => setOverlays({ ...overlays, [key]: e.target.checked })} />{label}</label>)}
          </div>}
          <ResearchPlan room={room} items={items} layout={layout} overlays={overlays} focus={focus} onFocus={toggleFocus} />
          {metrics && overlays.heatmap && <div className="plan-legend">{legend.map((label, index) =>
            <span key={label}><i style={{ backgroundColor: heatColors[index] }} />{label}</span>)}</div>}
          {layout ? <footer className="panel-footer actions">
            <button className="btn btn-primary" disabled={pending} onClick={() => void use(layout, "plan")}>Apply to plan</button>
            <button className="btn btn-secondary" disabled={pending} onClick={() => void use(layout, "3d")}>Apply & open 3D</button>
          </footer> : <p className="panel-note">{stats ? "Try another algorithm, adjust the placement preferences, or increase the evaluation budget." :
            "Run an optimization to place the furniture and inspect walking routes."}</p>}
        </section>
        {metrics && <section className="panel layout-metrics">
          <header className="panel-heading">
            <div><h2>Layout score</h2><p>Weighted by the {profiles[metrics.profile].toLowerCase()} profile</p></div>

          </header>
          <dl className="score-breakdown">
            {objectives.map(key => <div key={key}>
              <dt>{names[key]}</dt><dd className="measure">{format(metrics.objectives[key])} <span>/ 100</span></dd>
              <meter min={0} max={100} value={metrics.objectives[key]} aria-label={names[key]} />
            </div>)}
          </dl>
          <dl className="measure-strip">
            <div><dt>Reachable area</dt><dd>{format(metrics.usable_area_m2)} m²</dd></div>
            <div><dt>Mean travel</dt><dd>{metrics.average_distance_m === null ? "Unavailable" : format(metrics.average_distance_m) + " m"}</dd></div>
            <div><dt>Exit clearance</dt><dd>{metrics.entrance_count ? metrics.blocked_exits.length + " blocked / " + metrics.entrance_count : "No entrance"}</dd></div>
          </dl>
          <details className="result-detail">
            <summary>Furniture access and routes</summary>
            <ul className="selection-list">
              {metrics.destinations.map(d => <li key={d.furniture_id}><button className="selection-button"
                aria-pressed={focus === d.furniture_id} onClick={() => toggleFocus(d.furniture_id)}>
                <strong>{items.find(item => item.id === d.furniture_id)?.name || d.furniture_id}</strong>
                <span>{d.distance_m === null ? (d.clearance_limited ? "Route too narrow" : "Unreachable") : format(d.distance_m) + " m route"}
                  {" · "}{d.usable ? "Zone clear" : "Conflict with " + d.conflicts.join(", ")}</span>
              </button></li>)}
            </ul>
          </details>
        </section>}
        {stats && <details className="panel result-detail search-trace">
          <summary>Search trace <span className="measure">{Math.round(stats.runtime_ms)} ms · {stats.evaluations} evaluations</span></summary>
          <div className="panel-padded">
            <p>Seed {stats.seed} · {stats.evaluations} / {stats.budget} evaluations · {stats.termination}</p>
            {stats.algorithm === "baseline" && layout && <p>Original ranking score {layout.score} pts</p>}
            <Convergence search={stats} />
          </div>
        </details>}
        {comparison && <ComparisonTable results={comparison} selected={selected} onSelect={id => {
          setSelected(id);
          selectLayout(0);
          outcome.current?.scrollIntoView({ block: "start" });
        }} />}
      </section>
    </div>}
    {!room && !error && <p role="status">Loading room…</p>}
  </div>;
}
