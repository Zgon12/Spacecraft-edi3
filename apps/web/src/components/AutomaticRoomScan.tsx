import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { CapturedFurniture, RoomCapture, Surface } from "../api";
import { WIDE_CAMERA_ZOOM } from "../hooks/roomCamera";
import { scanSurfaces } from "./scanGeometry";
import type { ScanLens, ScanSize, SegmentedFrame } from "./scanGeometry";
import { sampleRoomVideo } from "./scanVideo";
import type { ScanWorkerRequest, ScanWorkerResponse } from "./roomScan.worker";

const faceName = (face: Surface) => face === "floor" ? "Floor" : face[0].toUpperCase() + face.slice(1) + " wall";
type Result = {
  surfaces: Partial<Record<Surface, { jpeg: string; coverage: number }>>;
  furniture: CapturedFurniture[];
  turnDegrees: number;
  size: ScanSize;
  estimatedSize: boolean;
};

type Props = {
  videoUrl: string;
  existingSize?: ScanSize;
  durationHint?: number;
  defaultLens: ScanLens;
  sampleSize?: ScanSize;
  saving: boolean;
  onUse: (capture: RoomCapture, size: ScanSize) => void;
};

function toJpeg(image: ImageData): string {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas.toDataURL("image/jpeg", .85).split(",")[1];
}

export default function AutomaticRoomScan({ videoUrl, existingSize, durationHint, defaultLens, sampleSize, saving, onUse }: Props) {
  const [size, setSize] = useState<ScanSize>(existingSize ?? sampleSize ?? { length: 0, width: 0, height: 2.6 });
  const [measured, setMeasured] = useState(Boolean(sampleSize));
  const [lens, setLens] = useState(defaultLens);
  const [progress, setProgress] = useState("");
  const [needsDimensions, setNeedsDimensions] = useState(false);
  const [result, setResult] = useState<Result>();
  const [excluded, setExcluded] = useState<number[]>([]);
  const [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  const cachedScan = useRef<{ interpreted: SegmentedFrame[]; turnDegrees: number } | null>(null);
  const suppliedSize = existingSize ?? (measured ? size : undefined);

  useEffect(() => () => task.current?.abort(), []);

  function clearScanResult() {
    cachedScan.current = null;
    setNeedsDimensions(false);
    setResult(undefined);
  }

  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (task.current) return;
    const scanSize = suppliedSize;
    const cached = scanSize ? cachedScan.current : null;
    setError("");
    setResult(undefined);
    setExcluded([]);
    const current = new AbortController();
    task.current = current;
    const { signal } = current;
    let worker: Worker | undefined;
    setProgress(cached ? "Applying room dimensions…" : "Opening the room video…");
    try {
      if (typeof OffscreenCanvas === "undefined" || typeof Worker === "undefined") {
        throw new Error("This browser cannot run automatic detection. Open the app in a current browser or use manual capture.");
      }
      let request: ScanWorkerRequest;
      let turnDegrees: number;
      if (cached && scanSize) {
        request = { interpreted: cached.interpreted, size: scanSize, lens };
        turnDegrees = cached.turnDegrees;
      } else {
        const sampled = await sampleRoomVideo(videoUrl, lens, durationHint, signal, setProgress);
        request = { frames: sampled.frames, size: scanSize, lens };
        turnDegrees = sampled.turnDegrees;
      }
      signal.throwIfAborted();
      worker = new Worker(new URL("./roomScan.worker.ts", import.meta.url), { type: "module" });
      const detector = worker;
      const output = await new Promise<Extract<ScanWorkerResponse, { surfaces: unknown } | { needsDimensions: unknown }>>(
        (resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          detector.onerror = () => reject(new Error("Automatic detection could not start in this browser."));
          detector.onmessage = ({ data }: MessageEvent<ScanWorkerResponse>) => {
            if ("error" in data) reject(new Error(data.error));
            else if ("progress" in data) setProgress(data.progress);
            else resolve(data);
          };
          detector.postMessage(request, "frames" in request
            ? request.frames.map(frame => frame.image.data.buffer as ArrayBuffer) : []);
        });
      signal.throwIfAborted();
      if ("needsDimensions" in output) {
        cachedScan.current = { interpreted: output.needsDimensions, turnDegrees };
        setMeasured(true);
        setNeedsDimensions(true);
        return;
      }
      cachedScan.current = null;
      setNeedsDimensions(false);
      const surfaces: Result["surfaces"] = {};
      for (const face of scanSurfaces) {
        const found = output.surfaces[face];
        if (found) surfaces[face] = { jpeg: toJpeg(found.image), coverage: found.coverage };
      }
      setExcluded([]);
      setResult({ surfaces, furniture: output.furniture, turnDegrees,
        size: output.size, estimatedSize: !scanSize });
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Could not analyze the room video.");
    } finally {
      worker?.terminate();
      if (task.current === current) task.current = null;
      setProgress("");
    }
  }

  const count = Object.keys(result?.surfaces ?? {}).length;
  const furniture = result?.furniture.filter((_, i) => !excluded.includes(i)) ?? [];
  const canBuild = Boolean(result && (count || furniture.length));
  return <section className="panel panel-padded form-stack automatic-scan">
    <h2>Automatic room scan</h2>
    <p className="panel-note-inline">The first wall you face is North in the model. The other walls follow the camera’s turn.</p>
    {needsDimensions && <p role="status" className="panel-note-inline">
      {sampleSize
        ? "Detection finished. Use the sample dimensions below to build with the surfaces found."
        : "Detection finished. Enter the room length, width, and ceiling height to use the surfaces found."}
    </p>}
    <form className="form-stack" onSubmit={analyze}>
      {sampleSize && measured && <p className="panel-note-inline">Bedroom sample dimensions are preset estimates.</p>}
      <fieldset className="form-section" disabled={Boolean(progress) || saving}>
        {!existingSize && <label className="check-row"><input type="checkbox" checked={measured}
          onChange={event => { setMeasured(event.target.checked); clearScanResult(); }} />Use measured dimensions</label>}
        {!existingSize && measured && <div className="field-grid field-grid--three">
          {([["length", "Length (m)"], ["width", "Width (m)"], ["height", "Ceiling height (m)"]] as const).map(([key, label]) =>
            <label key={key}>{label}<input type="number" min={key === "height" ? 1.5 : 1}
              max={key === "height" ? 8 : 20} step="any" required value={size[key] || ""}
              onChange={event => { setSize({ ...size, [key]: Number(event.target.value) }); setResult(undefined); }} /></label>)}
        </div>}
        <label>Lens used<select value={lens}
          onChange={event => { setLens(Number(event.target.value) as ScanLens); clearScanResult(); }}>
          <option value={1}>1× standard</option>
          <option value={WIDE_CAMERA_ZOOM}>{WIDE_CAMERA_ZOOM}× wide</option>
          <option value={0.5}>0.5× ultra-wide video</option>
        </select></label>
      </fieldset>
      <div className="actions">
        <button className={"btn " + (canBuild ? "btn-secondary" : "btn-primary")} disabled={Boolean(progress) || saving}>
          {needsDimensions ? "Continue with dimensions" : result ? "Scan again" : "Detect walls and furniture"}
        </button>
        {progress && <button type="button" className="btn btn-ghost" onClick={() => task.current?.abort()}>Cancel</button>}
      </div>
    </form>
    {progress && <p role="status" className="panel-note-inline">{progress}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {result && <div className="form-stack">
      <p className="measure">{count} of 5 surfaces · {result.furniture.length} furniture {result.furniture.length === 1 ? "suggestion" : "suggestions"}</p>
      {result.estimatedSize && <p className="panel-note-inline">Estimated room size {result.size.length} × {result.size.width} × {result.size.height} m. Check the scale before saving.</p>}
      {(count < 5 || result.turnDegrees < 305) && <p className="panel-note-inline">
        For more coverage, turn slowly all the way around from the middle of the room, keeping the floor in view.
        {canBuild && " You can also build with the surfaces and furniture found so far."}
      </p>}
      <div className="surface-gallery">
        {scanSurfaces.map(face => {
          const found = result.surfaces[face];
          return found && <figure key={face}>
            <img src={"data:image/jpeg;base64," + found.jpeg} alt={faceName(face) + " detected from your video"} />
            <figcaption>{faceName(face)} · {Math.round(found.coverage * 100)}% seen</figcaption>
          </figure>;
        })}
      </div>
      {result.furniture.length > 0 && <fieldset className="form-section">
        <legend>Review furniture</legend>
        <p className="panel-note-inline">Selected pieces get a 3D model. Review the estimated sizes and placements in the floor plan.</p>
        {result.furniture.map((item, i) => <label className="check-row" key={item.name}>
          <input type="checkbox" checked={!excluded.includes(i)} disabled={saving}
            onChange={event => setExcluded(current => event.target.checked ? current.filter(index => index !== i) : [...current, i])} />
          {item.name}{item.x_m === null ? " · estimated placement" : ""}
        </label>)}
      </fieldset>}
      <button className="btn btn-primary" disabled={!canBuild || saving} onClick={() => onUse({
        height_m: result.size.height,
        surfaces: Object.fromEntries(Object.entries(result.surfaces).map(([face, found]) => [face, found.jpeg])),
        furniture,
      }, result.size)}>
        {saving ? "Saving room…" : existingSize ? "Update 3D room" : "Review and build 3D room"}
      </button>
    </div>}
    <small className="panel-note-inline">Detection runs on this device. The video stays here.</small>
  </section>;
}
