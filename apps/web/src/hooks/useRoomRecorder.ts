import { useCallback, useEffect, useRef, useState } from "react";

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

  const streamRef = useRef<MediaStream | null>(null);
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
    if (video && streamRef.current) {
      video.srcObject = streamRef.current;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("error");
      setError(
        window.isSecureContext
          ? "Camera API not available in this browser."
          : "Camera requires HTTPS (or localhost). Use a secure URL to scan on your phone.",
      );
      return;
    }
    setState("requesting");
    try {
      stopTracks();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => undefined);
      }
      setState("idle");
    } catch (e) {
      setState("error");
      const msg = e instanceof Error ? e.message : "Camera permission denied";
      setError(msg);
      stopTracks();
    }
  }, [stopTracks]);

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
      stopTracks();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [stopRecordingInternal, stopTracks]);

  return {
    state,
    error,
    previewUrl,
    recordedBlob,
    elapsedSec,
    maxDurationSec: MAX_DURATION_SEC,
    startCamera,
    startRecording,
    stopRecording,
    resetRecording,
    attachLivePreview,
    setPreviewFromFile: (file: File) => {
      stopTracks();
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
