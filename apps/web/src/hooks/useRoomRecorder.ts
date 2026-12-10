import { useCallback, useEffect, useRef, useState } from "react";
import { cropCameraStream } from "./cropCameraStream";
import { applyCameraZoom, discoverCameraViews, openRoomCamera, WIDE_CAMERA_ZOOM } from "./roomCamera";
import type { CameraSelection, CameraView, CameraZoom } from "./roomCamera";

export type RecorderState = "idle" | "requesting" | "recording" | "stopped" | "error";

const MAX_DURATION_SEC = 90;

function pickMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  for (const t of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) {
      return t;
    }
  }
  return "";
}

export function useRoomRecorder() {
  const [state, setState] = useState<RecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedDuration, setRecordedDuration] = useState<number>();
  const [camera, setCamera] = useState<CameraSelection | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const cropRef = useRef<Awaited<ReturnType<typeof cropCameraStream>> | undefined>(undefined);
  const cameraRequest = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const stopTracks = useCallback(() => {
    cropRef.current?.stop();
    cropRef.current = undefined;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, []);

  const cancelCameraRequest = useCallback(() => {
    cameraRequest.current?.abort();
    cameraRequest.current = null;
    stopTracks();
  }, [stopTracks]);

  const closeCamera = useCallback(() => {
    cancelCameraRequest();
    setCamera(null);
    setError(null);
    setState("idle");
  }, [cancelCameraRequest]);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setRecordedBlob(null);
    setRecordedDuration(undefined);
    setElapsedSec(0);
  }, []);

  const attachLivePreview = useCallback((video: HTMLVideoElement | null) => {
    liveVideoRef.current = video;
    const stream = cropRef.current?.stream ?? streamRef.current;
    if (video && video.srcObject !== stream) {
      video.srcObject = stream;
    }
  }, []);

  const switchStream = useCallback(async (view: CameraView, signal: AbortSignal) => {
    // Mobile browsers may require releasing the old lens before opening another.
    stopTracks();
    const stream = await openRoomCamera(view.deviceId);
    if (signal.aborted) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    streamRef.current = stream;
    return stream.getVideoTracks()[0];
  }, [stopTracks]);

  const showCamera = useCallback(async (view: CameraView, signal: AbortSignal) => {
    const raw = streamRef.current;
    if (!raw || signal.aborted) return;
    const crop = view.crop ? await cropCameraStream(raw, view.crop, signal) : undefined;
    if (signal.aborted) {
      crop?.stop();
      return;
    }
    cropRef.current?.stop();
    cropRef.current = crop;
    const video = liveVideoRef.current;
    if (video) {
      video.srcObject = crop?.stream ?? raw;
      void video.play().catch(() => undefined);
    }
  }, []);

  const changeCamera = useCallback(async (selection?: CameraZoom | string) => {
    if (cameraRequest.current || recorderRef.current?.state === "recording") return;
    const zoom = typeof selection === "number" ? selection : undefined;
    const deviceId = typeof selection === "string" ? selection : undefined;
    if ((zoom !== undefined && zoom === camera?.active) || (deviceId && deviceId === camera?.sourceId)) return;
    const target = zoom === undefined ? { deviceId } : camera?.views[zoom];
    if (!target || !navigator.mediaDevices?.getUserMedia) return;

    const previous = camera?.views[camera.active];
    const previousTrack = streamRef.current?.getVideoTracks()[0];
    const request = new AbortController();
    cameraRequest.current = request;
    const { signal } = request;
    setError(null);
    setState("requesting");

    try {
      const useCurrentTrack = previousTrack?.readyState === "live" &&
        target.zoom !== undefined && target.deviceId === previous?.deviceId;
      let track = useCurrentTrack ? previousTrack : await switchStream(target, signal);
      if (signal.aborted) return;
      if (!track) throw new Error("No camera video track was available.");
      const next = camera && zoom !== undefined ? { ...camera, active: zoom } : await discoverCameraViews(track);
      if (signal.aborted) return;
      const view = next.views[next.active] ?? target;
      if (zoom === undefined && view.deviceId && view.deviceId !== track.getSettings().deviceId) {
        track = await switchStream(view, signal);
        if (signal.aborted) return;
        if (!track) throw new Error("No camera video track was available.");
      }
      if (view.zoom !== undefined && (zoom !== undefined || next.active === WIDE_CAMERA_ZOOM)) {
        await applyCameraZoom(track, view.zoom);
      }
      if (signal.aborted) return;
      await showCamera(view, signal);
      if (signal.aborted) return;
      setCamera({ ...next, sourceId: track.getSettings().deviceId || view.deviceId || next.sourceId });
      setState("idle");
    } catch (error) {
      if (signal.aborted) return;
      if (selection !== undefined && previous) {
        try {
          const track = previousTrack?.readyState === "live" ? previousTrack : await switchStream(previous, signal);
          if (signal.aborted) return;
          if (!track) throw new Error("No camera video track was available.");
          if (previous.zoom !== undefined) await applyCameraZoom(track, previous.zoom);
          if (signal.aborted) return;
          await showCamera(previous, signal);
          if (signal.aborted) return;
          setError(zoom !== undefined
            ? `Could not switch to ${zoom}×. Use the current view or open your device camera.`
            : "Could not open that camera. The previous camera is active.");
          setState("idle");
          return;
        } catch {
          if (signal.aborted) return;
        }
      }
      stopTracks();
      setCamera(null);
      setState("error");
      setError(error instanceof Error ? error.message : "Could not open the camera.");
    } finally {
      if (cameraRequest.current === request) cameraRequest.current = null;
    }
  }, [camera, showCamera, stopTracks, switchStream]);

  const stopRecordingInternal = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
  }, []);

  const startRecording = useCallback(() => {
    if (cameraRequest.current) return;
    const stream = cropRef.current?.stream ?? streamRef.current;
    if (!stream) {
      setError("Start the camera first.");
      return;
    }
    clearPreview();
    chunksRef.current = [];
    const mime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    const startedAt = performance.now();
    recorder.onstop = () => {
      if (recorderRef.current !== recorder) return;
      recorderRef.current = null;
      const type = recorder.mimeType || mime || "video/webm";
      const blob = new Blob(chunksRef.current, { type });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setRecordedBlob(blob);
      setRecordedDuration(Math.min(MAX_DURATION_SEC, (performance.now() - startedAt) / 1000));
      setState("stopped");
      stopTracks();
    };
    recorder.start(1000);
    setState("recording");
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((s) => {
        if (s + 1 >= MAX_DURATION_SEC) {
          stopRecordingInternal();
          return MAX_DURATION_SEC;
        }
        return s + 1;
      });
    }, 1000);
  }, [clearPreview, stopRecordingInternal, stopTracks]);

  const stopRecording = useCallback(() => {
    stopRecordingInternal();
  }, [stopRecordingInternal]);

  const resetRecording = useCallback(() => {
    stopRecordingInternal();
    clearPreview();
    setState(streamRef.current ? "idle" : "idle");
    chunksRef.current = [];
    recorderRef.current = null;
  }, [clearPreview, stopRecordingInternal]);

  useEffect(() => {
    return () => {
      stopRecordingInternal();
      recorderRef.current = null;
      cancelCameraRequest();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [stopRecordingInternal, cancelCameraRequest]);

  return {
    state,
    error,
    previewUrl,
    recordedBlob,
    elapsedSec,
    recordedDuration,
    maxDurationSec: MAX_DURATION_SEC,
    camera,
    changeCamera,
    closeCamera,
    startRecording,
    stopRecording,
    resetRecording,
    attachLivePreview,
    setVideoPreview: (input: File | string) => {
      cancelCameraRequest();
      setCamera(null);
      setError(null);
      clearPreview();
      const url = typeof input === "string" ? input : URL.createObjectURL(input);
      if (typeof input !== "string") {
        previewUrlRef.current = url;
        setRecordedBlob(input);
      }
      setPreviewUrl(url);
      setState("stopped");
    },
  };
}
