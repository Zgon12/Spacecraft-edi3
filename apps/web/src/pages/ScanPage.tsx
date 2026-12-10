import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getRoom, saveRoomCapture } from "../api";
import type { RoomCapture, Surface } from "../api";
import { extractSurface } from "../components/projectSurface";
import type { FramePoint } from "../components/projectSurface";
import { useRoomRecorder } from "../hooks/useRoomRecorder";

const surfaces: Record<Surface, string> = {
  floor: "Floor", north: "North wall", east: "East wall", south: "South wall", west: "West wall",
};
const cornerNames = ["top left", "top right", "bottom right", "bottom left"] as const;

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
  const { state, error, camera, previewUrl, elapsedSec, maxDurationSec, attachLivePreview } = recording;
  const [startedCamera, setStartedCamera] = useState(false);
  const [selected, setSelected] = useState<Surface>("floor");
  const [still, setStill] = useState("");
  const [points, setPoints] = useState<FramePoint[]>([]);
  const [images, setImages] = useState<RoomCapture["surfaces"]>({});
  const [roomName, setRoomName] = useState(params.get("name") || "");
  const [height, setHeight] = useState(2.6);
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
      }
    }).catch(reason => { if (active) setMessage(reason.message); });
    return () => { active = false; };
  }, [roomId]);

  function chooseVideo(file?: File) {
    if (!file) return;
    setMessage("");
    setStill("");
    setPoints([]);
    frame.current = null;
    recording.setPreviewFromFile(file);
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

  async function buildModel() {
    if (!Object.keys(images).length || pending) return;
    if (roomId && (!Number.isFinite(height) || height < 1.5 || height > 8)) {
      setMessage("Enter a ceiling height between 1.5 and 8 metres.");
      return;
    }
    const capture = { height_m: height, surfaces: images };
    if (!roomId) {
      navigate("/room/new" + (params.size ? "?" + params.toString() : ""), { state: { capture } });
      return;
    }
    setPending(true);
    setMessage("");
    try {
      await saveRoomCapture(roomId, capture);
      navigate("/room/" + roomId + "/3d");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Could not save the surfaces.");
    } finally {
      setPending(false);
    }
  }

  const cameraOn = startedCamera && !previewUrl && state !== "error";
  const wideUnavailable = camera && !camera.views[0.5];
  const savedCount = Object.keys(images).length;
  return <div className="page">
    <Link to={roomId ? "/room/" + roomId + "/3d" : homeId ? "/home/" + homeId : "/"} className="back-link">
      {roomId ? "Back to model" : homeId ? "Back to home project" : "All projects"}
    </Link>
    <header className="title-block"><h1>{roomName ? "Capture " + roomName : "Capture a room"}</h1>
      <p>Record or upload a video, then mark the floor or walls you want to use in your 3D model.</p></header>
    {(message || error) && <p className="error" role="alert">{message || error}</p>}
    <div className="scan-layout">
      <section className="panel drawing-panel">
        <header className="panel-heading">
          <h2>{still ? "Mark the " + surfaces[selected].toLowerCase() : previewUrl ? "Choose a frame" : "Room video"}</h2>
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
            <button className="btn btn-primary" onClick={freezeFrame}>Use current frame</button>
            <button className="btn btn-secondary" onClick={() => gallery.current?.click()}>Change video</button>
          </> : state === "recording" ? <button className="btn btn-danger" onClick={recording.stopRecording}>Stop recording</button> : <>
            {cameraOn && camera && <div className="segments camera-zoom" role="group" aria-label="Camera zoom">
              {([0.5, 1] as const).map(zoom => <button type="button" key={zoom}
                aria-pressed={camera.active === zoom} disabled={state === "requesting" || !camera.views[zoom]}
                onClick={() => void recording.changeCamera(zoom)}>{zoom}×</button>)}
            </div>}
            {!cameraOn ? <button className="btn btn-primary" onClick={() => {
              if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
                nativeCamera.current?.click();
                return;
              }
              setStartedCamera(true);
              void recording.changeCamera();
            }}>Use phone camera</button> :
              <button className="btn btn-primary" disabled={state === "requesting"} onClick={recording.startRecording}>Start recording</button>}
            <button className="btn btn-secondary" onClick={() => gallery.current?.click()}>Upload video</button>
            {(error || (cameraOn && wideUnavailable)) && <button className="btn btn-ghost" onClick={() => nativeCamera.current?.click()}>Open device camera</button>}
          </>}
          <input ref={gallery} aria-label="Upload a room video" type="file" accept="video/*" hidden
            onChange={e => { chooseVideo(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={nativeCamera} aria-label="Record with the device camera" type="file" accept="video/*" capture="environment" hidden
            onChange={e => { chooseVideo(e.target.files?.[0]); e.target.value = ""; }} />
        </footer>
        {cameraOn && state === "idle" && wideUnavailable &&
          <p className="panel-note">0.5× is unavailable here. Try the ultra-wide lens in your device camera.</p>}
      </section>

      <aside className="panel panel-padded form-stack">
        <h2>Model surfaces</h2>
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
        <button className="btn btn-primary" disabled={pending || savedCount === 0 || Boolean(still)} onClick={() => void buildModel()}>
          {pending ? "Saving model…" : roomId ? "Update 3D model" : "Continue to room measurements"}
        </button>
        <small className="panel-note-inline">The video stays on this device. SpaceCraft saves only the surfaces you select.</small>
      </aside>
    </div>
  </div>;
}
