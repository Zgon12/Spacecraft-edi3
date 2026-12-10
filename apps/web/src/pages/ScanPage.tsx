import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getRoom, saveRoomCapture } from "../api";
import type { RoomCapture, Surface } from "../api";
import { extractSurface } from "../components/projectSurface";
import AutomaticRoomScan from "../components/AutomaticRoomScan";
import type { ScanSize } from "../components/scanGeometry";
import type { FramePoint } from "../components/projectSurface";
import { WIDE_CAMERA_ZOOM } from "../hooks/roomCamera";
import { useRoomRecorder } from "../hooks/useRoomRecorder";

const surfaces: Record<Surface, string> = {
  floor: "Floor", north: "North wall", east: "East wall", south: "South wall", west: "West wall",
};
const cornerNames = ["top left", "top right", "bottom right", "bottom left"] as const;
const sampleVideo = {
  url: import.meta.env.BASE_URL + "assets/spacecraft-bedroom-sample.mp4",
  size: { length: 4.5, width: 4, height: 2.6 },
  bytes: 5_852_648,
  name: /^spacecraft-bedroom-sample(?: \(\d+\))?\.mp4$/i,
};

export default function ScanPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const roomId = params.get("room");
  const homeId = params.get("home");
  const live = useRef<HTMLVideoElement>(null);
  const footage = useRef<HTMLVideoElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const nativeCamera = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLCanvasElement | null>(null);
  const recording = useRoomRecorder();
  const { state, error, camera, previewUrl, elapsedSec, recordedDuration, maxDurationSec, attachLivePreview } = recording;
  const [usingSample, setUsingSample] = useState(false);
  const [legacySample, setLegacySample] = useState(false);
  const [startedCamera, setStartedCamera] = useState(false);
  const [selected, setSelected] = useState<Surface>("floor");
  const [still, setStill] = useState("");
  const [points, setPoints] = useState<FramePoint[]>([]);
  const [images, setImages] = useState<RoomCapture["surfaces"]>({});
  const [roomName, setRoomName] = useState(params.get("name") || "");
  const [height, setHeight] = useState(2.6);
  const [existingSize, setExistingSize] = useState<ScanSize>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => { attachLivePreview(live.current); }, [attachLivePreview, state, startedCamera]);
  useEffect(() => {
    if (!roomId) return;
    let active = true;
    getRoom(roomId).then(room => {
      if (active) {
        setRoomName(room.name);
        setHeight(room.height_m || 2.6);
        setExistingSize({ length: room.length_m, width: room.width_m, height: room.height_m || 2.6 });
      }
    }).catch(reason => { if (active) setMessage(reason.message); });
    return () => { active = false; };
  }, [roomId]);

  function openDeviceCamera() {
    recording.closeCamera();
    setStartedCamera(false);
    nativeCamera.current?.click();
  }

  function chooseVideo(input?: File | string) {
    if (!input) return;
    setUsingSample(typeof input === "string" || (input.size === sampleVideo.bytes && sampleVideo.name.test(input.name)));
    setLegacySample(typeof input !== "string" && input.size === 4_823_564 &&
      /^(?:spacecraft-furnished-room-sample|furnished-turn)(?: \(\d+\))?\.mp4$/i.test(input.name));
    setMessage("");
    setStill("");
    setPoints([]);
    frame.current = null;
    recording.setVideoPreview(input);
  }

  function freezeFrame() {
    const video = footage.current;
    if (!video || video.readyState < 2 || !video.videoWidth) {
      setMessage("Wait for the video to load or choose a video your browser can play.");
      return;
    }
    video.pause();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(video, 0, 0, canvas.width, canvas.height);
    frame.current = canvas;
    setStill(canvas.toDataURL("image/jpeg", .87));
    setPoints([]);
    setMessage("");
  }

  function useSurface() {
    if (!frame.current) return;
    try {
      const jpeg = extractSurface(frame.current, points);
      setImages(current => ({ ...current, [selected]: jpeg }));
      setStill("");
      setPoints([]);
      setMessage("");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Could not extract that surface.");
    }
  }

  async function saveModel(capture: RoomCapture, dimensions?: ScanSize) {
    if (pending) return;
    const draft = { ...capture, surfaces: { ...capture.surfaces, ...images } };
    if (roomId && (!Number.isFinite(draft.height_m) || draft.height_m < 1.5 || draft.height_m > 8)) {
      setMessage("Enter a ceiling height between 1.5 and 8 metres.");
      return;
    }
    if (!roomId) {
      navigate("/room/new" + (params.size ? "?" + params.toString() : ""), { state: { capture: draft, dimensions } });
      return;
    }
    setPending(true);
    setMessage("");
    try {
      await saveRoomCapture(roomId, draft);
      navigate("/room/" + roomId + "/3d");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Could not save the room scan.");
    } finally {
      setPending(false);
    }
  }

  const cameraOn = startedCamera && !previewUrl && state !== "error";
  const wideUnavailable = camera && !camera.views[WIDE_CAMERA_ZOOM];
  const savedCount = Object.keys(images).length;
  return <div className="page">
    <Link to={roomId ? "/room/" + roomId + "/3d" : homeId ? "/home/" + homeId : "/"} className="back-link">
      {roomId ? "Back to model" : homeId ? "Back to home project" : "All projects"}
    </Link>
    <header className="title-block"><h1>{roomName ? "Capture " + roomName : "Capture a room"}</h1>
      <p>Start near the middle of the room, facing one wall. Hold the phone at chest height and make one slow turn
        all the way around with the floor and walls in view.</p></header>
    {(message || error) && <p className="error" role="alert">{message || error}</p>}
    <div className="scan-layout">
      <section className="panel drawing-panel">
        <header className="panel-heading">
          <h2>{still ? "Mark the " + surfaces[selected].toLowerCase() : previewUrl ? "Room video preview" : "Room video"}</h2>
          {state === "recording" && <span className="measure">{elapsedSec}s / {maxDurationSec}s</span>}
        </header>
        <div className="scan-video-wrap">
          {cameraOn && <video className="scan-video" ref={live} playsInline autoPlay muted />}
          {previewUrl && <video hidden={Boolean(still)} className="scan-video" ref={footage} src={previewUrl} controls playsInline preload="metadata"
            onError={() => setMessage("This video cannot play in your browser. Try MP4 (H.264) or WebM.")} />}
          {still && <div className="surface-frame">
            <img src={still} alt="Frame from your room video" draggable={false} onClick={event => {
              if (points.length >= 4) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              setPoints(current => [...current, [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height]]);
            }} />
            {points.map(([x, y], index) => <span key={index} style={{ left: x * 100 + "%", top: y * 100 + "%" }}>{index + 1}</span>)}
          </div>}
          {!cameraOn && !previewUrl && <p className="scan-empty">Choose a video file or use the rear camera on your phone.</p>}
          {state === "requesting" && <p className="scan-video-overlay" role="status">{camera ? "Switching camera…" : "Waiting for camera access…"}</p>}
          {state === "recording" && <p className="scan-video-overlay scan-video-overlay--rec">Recording</p>}
        </div>
        {still && <p className="panel-note" role="status">{points.length < 4 ? "Tap the " + cornerNames[points.length] + " corner." : "Four corners marked."}</p>}
        <footer className="panel-footer actions">
          {still ? <>
            <button className="btn btn-primary" disabled={points.length !== 4} onClick={useSurface}>Save surface</button>
            <button className="btn btn-secondary" disabled={!points.length} onClick={() => setPoints(current => current.slice(0, -1))}>Undo corner</button>
            <button className="btn btn-ghost" onClick={() => { setStill(""); setPoints([]); setMessage(""); }}>Choose a different frame</button>
          </> : previewUrl ? <>
            <button className="btn btn-secondary" onClick={freezeFrame}>Use current frame</button>
            <button className="btn btn-secondary" onClick={() => gallery.current?.click()}>Change video</button>
          </> : state === "recording" ? <button className="btn btn-danger" onClick={recording.stopRecording}>Stop recording</button> : <>
            {cameraOn && camera && camera.sources.length > 1 && <label className="form-group camera-source">
              Camera<select value={camera.sourceId ?? ""} disabled={state === "requesting"}
                onChange={event => void recording.changeCamera(event.target.value)}>
                {!camera.sourceId && <option value="" disabled>Current camera</option>}
                {camera.sources.map(source => <option key={source.id} value={source.id}>{source.label}</option>)}
              </select>
            </label>}
            {cameraOn && camera?.views[WIDE_CAMERA_ZOOM] && <div className="segments camera-zoom" role="group" aria-label="Camera zoom">
              {([WIDE_CAMERA_ZOOM, 1] as const).map(zoom => <button type="button" key={zoom}
                aria-pressed={camera.active === zoom} disabled={state === "requesting" || !camera.views[zoom]}
                onClick={() => void recording.changeCamera(zoom)}>{zoom}×</button>)}
            </div>}
            {!cameraOn ? <button className="btn btn-primary" onClick={() => {
              if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
                openDeviceCamera();
                return;
              }
              setUsingSample(false);
              setLegacySample(false);
              setStartedCamera(true);
              void recording.changeCamera();
            }}>Use phone camera</button> :
              <button className="btn btn-primary" disabled={state === "requesting"} onClick={recording.startRecording}>Start recording</button>}
            <button className="btn btn-secondary" onClick={() => gallery.current?.click()}>Upload video</button>
            {(error || (cameraOn && wideUnavailable)) && <button className="btn btn-ghost" onClick={openDeviceCamera}>Open device camera</button>}
          </>}
          {!roomId && !cameraOn && !still && !usingSample && savedCount === 0 &&
            <button className="btn btn-secondary" onClick={() => chooseVideo(sampleVideo.url)}>Try sample video</button>}
          <input ref={gallery} aria-label="Upload a room video" type="file" accept="video/*" hidden
            onChange={e => { chooseVideo(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={nativeCamera} aria-label="Record with the device camera" type="file" accept="video/*" capture="environment" hidden
            onChange={e => { chooseVideo(e.target.files?.[0]); e.target.value = ""; }} />
        </footer>
        {cameraOn && state === "idle" && wideUnavailable &&
          <p className="panel-note">
            {camera.sources.length > 1
              ? "The browser doesn’t identify a wide zoom for this camera. Try another camera from the list and check the preview."
              : "For a wider view, record with the ultra-wide lens in your phone’s Camera app, then use Upload video here."}
          </p>}
      </section>

      <aside className="scan-sidebar">
        {previewUrl && (!roomId || existingSize) && <div hidden={Boolean(still)}>
          <AutomaticRoomScan key={previewUrl} videoUrl={previewUrl} existingSize={existingSize} durationHint={recordedDuration}
            defaultLens={usingSample || legacySample ? 0.5 : recordedDuration ? camera?.active ?? 1 : 1}
            sampleSize={usingSample ? sampleVideo.size : undefined} saving={pending}
            onUse={(capture, dimensions) => void saveModel(capture, dimensions)} />
        </div>}
        <section className="panel panel-padded form-stack">
        <h2>Manual surface capture</h2>
        <p className="measure">{savedCount} of {Object.keys(surfaces).length} surfaces saved</p>
        <label>Surface<select disabled={Boolean(still)} value={selected} onChange={e => setSelected(e.target.value as Surface)}>
          {(Object.keys(surfaces) as Surface[]).map(face => <option key={face} value={face}>{surfaces[face]}{images[face] ? " · saved" : ""}</option>)}
        </select></label>
        <p className="panel-note-inline">Find a frame where all four corners of that surface are visible. Mark each surface from a separate frame if needed.</p>
        {savedCount > 0 && <div className="surface-gallery">
          {(Object.keys(surfaces) as Surface[]).map(face => images[face] ? <figure key={face}>
            <img src={"data:image/jpeg;base64," + images[face]} alt={surfaces[face] + " from your video"} />
            <figcaption>{surfaces[face]}</figcaption>
          </figure> : null)}
        </div>}
        {roomId && <label>Ceiling height (m)<input type="number" min="1.5" max="8" step="any" value={height}
          onChange={e => setHeight(Number(e.target.value))} /></label>}
        <button className="btn btn-primary" disabled={pending || savedCount === 0 || Boolean(still)} onClick={() => void saveModel({ height_m: height, surfaces: images })}>
          {pending ? "Saving model…" : roomId ? "Update 3D model" : "Continue to room measurements"}
        </button>
        </section>
      </aside>
    </div>
  </div>;
}
