import { degrees, estimateTurn, trackingFrame } from "./scanGeometry";
import type { ScanLens, ScanFrame, TrackingFrame } from "./scanGeometry";

const MAX_SCAN_SECONDS = 90;
const MAX_FRAMES = 24;

function waitForVideo(video: HTMLVideoElement, event: string, signal: AbortSignal, action: () => void) {
  return new Promise<void>((resolve, reject) => {
    let timeout: number;
    function clean() {
      window.clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
    }
    function ready() { clean(); resolve(); }
    function failed() { clean(); reject(new Error("Could not read the room video. Try a playable MP4 or WebM.")); }
    function aborted() { clean(); reject(signal.reason); }
    video.addEventListener(event, ready);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", aborted);
    timeout = window.setTimeout(failed, 9000);
    if (signal.aborted) {
      aborted();
      return;
    }
    try { action(); } catch { failed(); }
  });
}

export async function sampleRoomVideo(url: string, lens: ScanLens, durationHint: number | undefined,
  signal: AbortSignal, setProgress: (message: string) => void) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await waitForVideo(video, "loadeddata", signal, () => { video.src = url; });
    let duration = Number.isFinite(video.duration) ? video.duration : durationHint;
    if (!(duration && duration > 0)) {
      await waitForVideo(video, "seeked", signal, () => { video.currentTime = MAX_SCAN_SECONDS; });
      duration = video.currentTime;
    }
    duration = Math.min(duration, MAX_SCAN_SECONDS);
    if (duration < .4 || !video.videoWidth) throw new Error("Choose a room video that is at least one second long.");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 520 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser could not open the scan canvas.");

    const frames: ScanFrame[] = [];
    let previous: TrackingFrame | undefined, first: TrackingFrame | undefined;
    let trusted: TrackingFrame | undefined;
    const rates: number[] = [];
    let yaw = 0, missed = 0, minYaw = 0, maxYaw = 0;
    const lastTime = Math.max(0, duration - .18);
    const intervals = Math.max(1, Math.min(210, Math.ceil(lastTime / .32)));
    let lastYaw = 0;
    for (let i = 0; i <= intervals; i++) {
      const time = lastTime * i / intervals;
      if (Math.abs(video.currentTime - time) > .012) {
        await waitForVideo(video, "seeked", signal, () => { video.currentTime = time; });
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const tracking = trackingFrame(image, lens);
      if (previous && trusted) {
        const direct = estimateTurn(trusted, tracking);
        const adjacent = missed ? estimateTurn(previous, tracking) : direct;
        const sorted = [...rates].sort((a, b) => a - b);
        const velocity = sorted[Math.floor(sorted.length / 2)] ?? 0;
        const predicted = velocity * (missed + 1);
        const steadyTurn = rates.length >= 3 && Math.abs(velocity) > 1.5 * degrees;
        const plausible = (turn: number, reference: number) =>
          Math.abs(turn - reference) <= Math.max(4 * degrees, Math.abs(reference) * .6);
        let change = direct;
        if (missed && steadyTurn && (direct === null || !plausible(direct, predicted))) {
          // A plain wall can interrupt tracking briefly. Bridge a short gap
          // only when reliable motion resumes in the same direction and pace.
          change = adjacent !== null && plausible(adjacent, velocity) ? adjacent + missed * velocity : null;
        }
        previous = tracking;
        if (change === null) {
          if (++missed > 4) break;
          continue;
        }
        rates.push(change / (missed + 1));
        if (rates.length > 5) rates.shift();
        yaw += change;
      } else {
        first = tracking;
      }
      missed = 0;
      previous = tracking;
      trusted = tracking;
      minYaw = Math.min(minYaw, yaw);
      maxYaw = Math.max(maxYaw, yaw);
      const nearby = frames.some(frame => {
        const delta = (frame.yaw - yaw) % (2 * Math.PI);
        return Math.min(Math.abs(delta), 2 * Math.PI - Math.abs(delta)) <= 14 * degrees;
      });
      if (!nearby && frames.length < MAX_FRAMES) frames.push({ image, yaw });
      lastYaw = yaw;
      if (maxYaw - minYaw >= 380 * degrees) break;
      if (i % 5 === 0) setProgress("Tracking camera movement · " + Math.round(100 * i / intervals) + "%");
    }

    if (first && trusted && Math.abs(lastYaw) >= 300 * degrees && Math.abs(lastYaw) <= 400 * degrees) {
      const closure = estimateTurn(first, trusted);
      if (closure !== null && Math.abs(closure) < 24 * degrees) {
        const correction = (Math.sign(lastYaw) * 2 * Math.PI + closure) / lastYaw;
        frames.forEach(frame => { frame.yaw *= correction; });
        minYaw *= correction;
        maxYaw *= correction;
      }
    }
    if (!frames.length) throw new Error("No frames could be read from the video.");
    return { frames, turnDegrees: Math.round((maxYaw - minYaw) / degrees) };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
