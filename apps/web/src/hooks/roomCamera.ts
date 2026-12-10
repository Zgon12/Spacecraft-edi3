export type CameraZoom = 0.5 | 1;
export type CameraView = { deviceId?: string; zoom?: CameraZoom };
export type CameraSelection = {
  active: CameraZoom;
  views: Partial<Record<CameraZoom, CameraView>>;
};

const ultraWideLabel = /(?:ultra[\s-]*wide|\b0[.,]5\s*[x×])/i;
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

export async function discoverCameraViews(track: MediaStreamTrack): Promise<CameraSelection> {
  const devices = (await navigator.mediaDevices.enumerateDevices?.().catch(() => []) ?? [])
    .filter(device => device.kind === "videoinput" && Boolean(device.deviceId));
  const settings = track.getSettings() as MediaTrackSettings & { zoom?: number };
  const deviceId = settings.deviceId || devices.find(device => device.label === track.label)?.deviceId;
  const label = devices.find(device => device.deviceId === deviceId)?.label || track.label;
  const physicalUltraWide = ultraWideLabel.test(label) && !frontLabel.test(label);
  if (physicalUltraWide) {
    const standard = devices.find(device => device.deviceId !== deviceId && standardRearLabel.test(device.label));
    return { active: 0.5, views: { 0.5: { deviceId }, ...(standard && { 1: { deviceId: standard.deviceId } }) } };
  }

  const wide = devices.find(device =>
    device.deviceId !== deviceId && ultraWideLabel.test(device.label) && !frontLabel.test(device.label));
  const capabilities = track.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: MediaSettingsRange }) | undefined;
  const range = capabilities?.zoom;
  if (range?.min !== undefined && range.min <= 0.5 && range.max !== undefined && range.max >= 1) {
    const active = settings.zoom !== undefined && Math.abs(settings.zoom - 0.5) < 0.02 ? 0.5 : 1;
    return { active, views: { 0.5: { deviceId, zoom: 0.5 }, 1: { deviceId, zoom: 1 } } };
  }

  return { active: 1, views: { 1: { deviceId }, ...(wide && { 0.5: { deviceId: wide.deviceId } }) } };
}

export async function applyCameraZoom(track: MediaStreamTrack, zoom: CameraZoom) {
  const setting: MediaTrackConstraintSet & { zoom: number } = { zoom };
  await track.applyConstraints({ ...track.getConstraints(), advanced: [setting] });
  const applied = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom;
  if (applied === undefined || Math.abs(applied - zoom) >= 0.02) {
    throw new Error("The camera did not apply this zoom level.");
  }
}
