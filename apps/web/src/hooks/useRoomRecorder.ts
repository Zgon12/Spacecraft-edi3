import { useCallback, useEffect, useRef, useState } from "react";
import { applyCameraZoom, discoverCameraViews, openRoomCamera } from "./roomCamera";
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
  const [camera, setCamera] = useState<CameraSelection | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequest = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const stopTracks = useCallback(() => {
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

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setRecordedBlob(null);
    setElapsedSec(0);
  }, []);

  const attachLivePreview = useCallback((video: HTMLVideoElement | null) => {
    liveVideoRef.current = video;
    if (video && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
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
    const video = liveVideoRef.current;
    if (video) {
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    }
    return stream.getVideoTracks()[0];
  }, [stopTracks]);

  const changeCamera = useCallback(async (zoom?: CameraZoom) => {
    if (cameraRequest.current || recorderRef.current?.state === "recording") return;
    if (zoom !== undefined && zoom === camera?.active) return;
    const target = zoom === undefined ? {} : camera?.views[zoom];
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
      const track = useCurrentTrack ? previousTrack : await switchStream(target, signal);
      if (signal.aborted) return;
      if (!track) throw new Error("No camera video track was available.");
      if (target.zoom !== undefined) await applyCameraZoom(track, target.zoom);
      const selection = camera && zoom !== undefined ? { ...camera, active: zoom } : await discoverCameraViews(track);
      if (signal.aborted) return;
      setCamera(selection);
      setState("idle");
    } catch (error) {
      if (signal.aborted) return;
      if (zoom !== undefined && previous) {
        try {
          const track = previousTrack?.readyState === "live" ? previousTrack : await switchStream(previous, signal);
          if (signal.aborted) return;
          if (!track) throw new Error("No camera video track was available.");
          if (previous.zoom !== undefined) await applyCameraZoom(track, previous.zoom);
          if (signal.aborted) return;
          setError(`Could not switch to ${zoom}×. Use the current view or open your device camera.`);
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
  }, [camera, stopTracks, switchStream]);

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
    if (!streamRef.current) {
      setError("Start the camera first.");
      return;
    }
    clearPreview();
    chunksRef.current = [];
    const mime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(streamRef.current, { mimeType: mime })
        : new MediaRecorder(streamRef.current);
    } catch {
      recorder = new MediaRecorder(streamRef.current);
    }
    recorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      if (recorderRef.current !== recorder) return;
      recorderRef.current = null;
      const type = recorder.mimeType || mime || "video/webm";
      const blob = new Blob(chunksRef.current, { type });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setRecordedBlob(blob);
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
    maxDurationSec: MAX_DURATION_SEC,
    camera,
    changeCamera,
    startRecording,
    stopRecording,
    resetRecording,
    attachLivePreview,
    setPreviewFromFile: (file: File) => {
      cancelCameraRequest();
      setCamera(null);
      setError(null);
      clearPreview();
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setRecordedBlob(file);
      setState("stopped");
    },
  };
}
