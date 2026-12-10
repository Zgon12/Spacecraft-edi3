export const WIDE_CAMERA_ZOOM = 0.6;
const ZOOM_TOLERANCE = 0.02;
export type CameraZoom = typeof WIDE_CAMERA_ZOOM | 1;
export type CameraView = { deviceId?: string; zoom?: CameraZoom; crop?: number };
export type CameraSelection = {
  active: CameraZoom;
  sourceId?: string;
  sources: { id: string; label: string }[];
  views: Partial<Record<CameraZoom, CameraView>>;
};

const ultraWideLabel = /(?:ultra[\s-]*(?:wide|grand[\s-]*angle|gran[\s-]*angular|weitwinkel)|超[広广廣]角|\b0[.,][56]\s*[x×])/i;
const frontLabel = /\b(?:front|selfie)\b/i;
const standardRearLabel = /^(?:(?:back|rear)(?: facing)? camera|(?:back |rear )?(?:main|standard|wide(?: angle)?) camera)$/i;

export async function openRoomCamera(deviceId?: string) {
  const media = navigator.mediaDevices;
  const video: MediaTrackConstraints = {
    width: { ideal: 1280 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
  };
  const supported = media.getSupportedConstraints() as MediaTrackSupportedConstraints & { zoom?: boolean };
  // Request camera zoom permission along with access, preserving the default zoom.
  const withZoom = { ...video, zoom: true };
  if (supported.zoom) {
    try {
      return await media.getUserMedia({ video: withZoom, audio: false });
    } catch (error) {
      // A browser can reject camera controls and still allow ordinary recording.
      if (!(error instanceof DOMException) || !["NotAllowedError", "OverconstrainedError"].includes(error.name)) {
        throw error;
      }
    }
  }
  return media.getUserMedia({ video, audio: false });
}

function ultraWideView(deviceId: string | undefined, label: string): CameraView | undefined {
  if (/\b0[.,]6\s*[x×]/i.test(label)) return { deviceId };
  if (typeof HTMLCanvasElement.prototype.captureStream !== "function") return;
  return { deviceId, crop: 0.5 / WIDE_CAMERA_ZOOM };
}

function isFrontCamera(device: MediaDeviceInfo) {
  if (frontLabel.test(device.label)) return true;
  const facing = (device as InputDeviceInfo).getCapabilities?.()?.facingMode;
  return Boolean(facing?.includes("user") && !facing.includes("environment"));
}

export async function discoverCameraViews(track: MediaStreamTrack): Promise<CameraSelection> {
  const devices = (await navigator.mediaDevices.enumerateDevices?.().catch(() => []) ?? [])
    .filter(device => device.kind === "videoinput" && Boolean(device.deviceId));
  const settings = track.getSettings() as MediaTrackSettings & { zoom?: number };
  const deviceId = settings.deviceId || devices.find(device => device.label === track.label)?.deviceId;
  const label = devices.find(device => device.deviceId === deviceId)?.label || track.label;
  const choices = devices.filter(device => device.deviceId === deviceId || !isFrontCamera(device));
  const sources = choices.map((device, index) => ({
    id: device.deviceId, label: device.label || `Camera ${index + 1}`,
  }));
  if (deviceId && !sources.some(source => source.id === deviceId)) {
    sources.unshift({ id: deviceId, label: label || "Current camera" });
  }
  const inputs = { sourceId: deviceId, sources };
  if (ultraWideLabel.test(label) && !frontLabel.test(label)) {
    const standard = choices.find(device => device.deviceId !== deviceId && standardRearLabel.test(device.label));
    const wide = ultraWideView(deviceId, label);
    if (wide) {
      return { ...inputs, active: WIDE_CAMERA_ZOOM,
        views: { [WIDE_CAMERA_ZOOM]: wide, ...(standard && { 1: { deviceId: standard.deviceId } }) } };
    }
    if (standard) return { ...inputs, active: 1, views: { 1: { deviceId: standard.deviceId } } };
    throw new Error("0.6× recording is unavailable here. Try your device camera.");
  }

  const capabilities = track.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: MediaSettingsRange }) | undefined;
  const range = capabilities?.zoom;
  if (range?.min !== undefined && range.min < WIDE_CAMERA_ZOOM + ZOOM_TOLERANCE
    && range.max !== undefined && range.max > 1 - ZOOM_TOLERANCE) {
    const active = settings.zoom !== undefined && settings.zoom < WIDE_CAMERA_ZOOM + ZOOM_TOLERANCE ? WIDE_CAMERA_ZOOM : 1;
    return { ...inputs, active, views: { [WIDE_CAMERA_ZOOM]: { deviceId, zoom: WIDE_CAMERA_ZOOM }, 1: { deviceId, zoom: 1 } } };
  }

  const wideDevice = choices.find(device => device.deviceId !== deviceId && ultraWideLabel.test(device.label));
  const wide = wideDevice && ultraWideView(wideDevice.deviceId, wideDevice.label);
  return { ...inputs, active: 1, views: { 1: { deviceId }, ...(wide && { [WIDE_CAMERA_ZOOM]: wide }) } };
}

export async function applyCameraZoom(track: MediaStreamTrack, zoom: CameraZoom) {
  const current = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom;
  if (current !== undefined && Math.abs(current - zoom) < ZOOM_TOLERANCE) return;
  const range = (track.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: MediaSettingsRange }) | undefined)?.zoom;
  const constrained = Math.max(range?.min ?? zoom, Math.min(range?.max ?? zoom, zoom));
  const setting: MediaTrackConstraintSet & { zoom: number } = { zoom: constrained };
  await track.applyConstraints({ ...track.getConstraints(), advanced: [setting] });
  const applied = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom;
  if (applied === undefined || Math.abs(applied - zoom) >= ZOOM_TOLERANCE) {
    throw new Error("The camera did not apply this zoom level.");
  }
}
