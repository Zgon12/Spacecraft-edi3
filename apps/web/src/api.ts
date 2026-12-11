export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:8000";

export async function fetchJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const raw = await res.text();
    let message = "";
    try {
      const detail: unknown = JSON.parse(raw).detail;
      if (typeof detail === "string") message = detail;
      else if (Array.isArray(detail)) message = detail.map(item => item?.msg).filter(Boolean).join(" · ");
    } catch {
      if (raw && !raw.trimStart().startsWith("<")) message = raw;
    }
    throw new Error(message || `Request failed (${res.status}).`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

// ── Room ─────────────────────────────────────────────────────────────

export interface Door {
  id: string;
  wall: string;
  center: [number, number];
  width: number;
}

export interface Window {
  id: string;
  wall: string;
  center: [number, number];
  width: number;
}

export type Surface = "floor" | "north" | "south" | "east" | "west";

export interface CapturedFurniture {
  type: "bed" | "wardrobe" | "desk" | "table" | "chair" | "shelf" | "drawer" | "sofa";
  name: string;
  width_m: number;
  depth_m: number;
  height_m: number;
  x_m: number | null;
  y_m: number | null;
  rotation_deg: 0 | 90;
}

export interface RoomCapture {
  height_m: number;
  surfaces: Partial<Record<Surface, string>>;
  furniture?: CapturedFurniture[];
}

export interface HomeSlot {
  id: string;
  name: string;
  room_id: string | null;
  length_m: number | null;
  width_m: number | null;
  captured: boolean;
}

export interface HomeProject {
  id: string;
  name: string;
  bhk: 1 | 2 | 3;
  rooms: HomeSlot[];
}

export const listHomes = () => fetchJSON<HomeProject[]>("/homes");
export const getHome = (id: string) => fetchJSON<HomeProject>(`/homes/${id}`);
export const createHome = (name: string, bhk: HomeProject["bhk"]) =>
  fetchJSON<HomeProject>("/homes", { method: "POST", body: JSON.stringify({ name, bhk }) });
export const addHomeRoom = (id: string, name: string) =>
  fetchJSON<HomeProject>(`/homes/${id}/rooms`, { method: "POST", body: JSON.stringify({ name }) });

export interface Room {
  id: string;
  name: string;
  unit: string;
  length_m: number;
  width_m: number;
  floor: number[][];
  doors: Door[];
  windows: Window[];
  obstacles: unknown[];
  home_id?: string | null;
  height_m?: number;
  captured_surfaces?: Surface[];
}

export interface RoomCreate {
  home_id?: string;
  slot_id?: string;
  capture?: RoomCapture;
  name?: string;
  length_m: number;
  width_m: number;
  doors?: { wall: string; center_x: number; center_y: number; width: number }[];
  windows?: { wall: string; center_x: number; center_y: number; width: number }[];
}

export const createRoom = (body: RoomCreate) =>
  fetchJSON<Room>("/rooms", { method: "POST", body: JSON.stringify(body) });

export const createDemoRoom = () =>
  fetchJSON<Room>("/rooms/demo", { method: "POST" });

export const listRooms = () => fetchJSON<Room[]>("/rooms");
export const getRoom = (id: string) => fetchJSON<Room>(`/rooms/${id}`);
export const saveRoomCapture = (id: string, capture: RoomCapture) =>
  fetchJSON<Room>(`/rooms/${id}/capture`, { method: "PUT", body: JSON.stringify(capture) });

export const getSurfaceUrl = (roomId: string, face: Surface) =>
  `${API_BASE}/rooms/${roomId}/capture/${face}`;

export const deleteRoom = (id: string) =>
  fetchJSON<void>(`/rooms/${id}`, { method: "DELETE" });

// ── Furniture ────────────────────────────────────────────────────────

export interface Furniture {
  id: string;
  room_id: string;
  name: string;
  type: string;
  width_m: number;
  depth_m: number;
  height_m: number;
  rotations: number[];
  x_m: number | null;
  y_m: number | null;
  rotation_deg: number;
}

export interface FurnitureCreate {
  name: string;
  type: string;
  width_m: number;
  depth_m: number;
  height_m: number;
  rotations?: number[];
}

export interface FurnitureUpdate {
  x_m?: number;
  y_m?: number;
  rotation_deg?: number;
  name?: string;
  type?: string;
  width_m?: number;
  depth_m?: number;
  height_m?: number;
}

export const addFurniture = (roomId: string, body: FurnitureCreate) =>
  fetchJSON<Furniture>(`/rooms/${roomId}/furniture`, {
    method: "POST",
    body: JSON.stringify(body),
  });

export const listFurniture = (roomId: string) =>
  fetchJSON<Furniture[]>(`/rooms/${roomId}/furniture`);

export const updateFurniture = (roomId: string, fid: string, body: FurnitureUpdate) =>
  fetchJSON<Furniture>(`/rooms/${roomId}/furniture/${fid}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });

export const deleteFurniture = (roomId: string, fid: string) =>
  fetchJSON<void>(`/rooms/${roomId}/furniture/${fid}`, { method: "DELETE" });

// ── Optimizer ────────────────────────────────────────────────────────

export interface Placement {
  furniture_id: string;
  x_m: number;
  y_m: number;
  rotation_deg: number;
}

export interface Layout {
  id: string;
  score: number;
  placements: Placement[];
  checklist: Record<string, unknown>;
  analysis?: Analysis;
  search?: SearchStats;
}

export interface Preferences {
  wardrobe_corner?: string | null;
  bed_not_door?: boolean;
  desk_near_window?: boolean;
  keep_walkway?: boolean;
}

export type Algorithm = "baseline" | "multi_grid" | "genetic";
export type Profile = "student" | "accessibility" | "work_from_home" | "maximum_space" | "custom";
export type Objective = "accessibility" | "movement" | "open_space" | "ergonomics" | "preferences";
export type Weights = Record<Objective, number>;
export type Bounds = [number, number, number, number];

export interface Analysis {
  score: number;
  objectives: Weights;
  weights: Weights;
  profile: Profile;
  clearance_m: number;
  usable_area_m2: number;
  average_distance_m: number | null;
  unreachable_penalty_m: number;
  blocked_exits: string[];
  entrance_count: number;
  destinations: {
    furniture_id: string;
    reachable: boolean;
    clearance_limited: boolean;
    distance_m: number | null;
    usable: boolean;
    conflicts: string[];
    zone: Bounds;
    path: [number, number][];
  }[];
  heatmap: { cols: number; rows: number; cell_m: number; runs: [number, number][] };
  obstacles: Bounds[];
  door_zones: Bounds[];
}

export interface SearchStats {
  algorithm: Algorithm;
  seed: number;
  budget: number;
  evaluations: number;
  valid_evaluations: number;
  runtime_ms: number;
  convergence: [number, number][];
  termination: string;
}

export interface OptimizeOptions {
  preferences: Preferences;
  algorithm: Algorithm;
  profile: Profile;
  clearance_m: number;
  seed: number;
  budget: number;
  fixed_furniture_ids: string[];
  custom_weights?: Weights;
  zone_depths?: Record<string, number>;
}

export const optimizeRoom = (roomId: string, body: OptimizeOptions) =>
  fetchJSON<Layout[]>(`/rooms/${roomId}/optimize`, { method: "POST", body: JSON.stringify(body) });

export const compareRoom = (roomId: string, body: OptimizeOptions) =>
  fetchJSON<Record<Algorithm, SearchStats & { layouts: Layout[] }>>(
    `/rooms/${roomId}/optimize/compare`, { method: "POST", body: JSON.stringify(body) },
  );

export const applyLayout = (roomId: string, layoutId: string) =>
  fetchJSON<{ applied: string; count: number }>(
    `/rooms/${roomId}/layouts/${layoutId}/apply`,
    { method: "POST" },
  );

export const arrangeRoom = (roomId: string) =>
  fetchJSON<{ placed: number; unplaced: number }>(`/rooms/${roomId}/arrange`, { method: "POST" });

// ── Scan jobs (Step 1: video upload) ───────────────────────────────

export interface Job {
  id: string;
  status: string;
  known_length_m: number | null;
  known_length_note: string | null;
  created_at: string;
  video_filename: string | null;
  size_bytes: number | null;
  log_tail: string;
}

export async function createJob(
  file: File | Blob,
  known_length_m: number,
  known_length_note?: string,
): Promise<Job> {
  const form = new FormData();
  const name =
    file instanceof File ? file.name : `room-scan.${file.type.includes("mp4") ? "mp4" : "webm"}`;
  form.append("file", file, name);
  form.append("known_length_m", String(known_length_m));
  if (known_length_note) {
    form.append("known_length_note", known_length_note);
  }
  const res = await fetch(`${API_BASE}/jobs`, { method: "POST", body: form });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status}: ${text}`);
  }
  return res.json();
}

export const getJob = (id: string) => fetchJSON<Job>(`/jobs/${id}`);

export function getJobVideoUrl(jobId: string): string {
  return `${API_BASE}/jobs/${jobId}/video`;
}

// ── 3D Demo & Digital Twin ──────────────────────────────────────────

export interface GoldenRoomSpec {
  id: string;
  name: string;
  dimensions: {
    length_m: number;
    width_m: number;
    height_m: number;
    area_sqm: number;
    volume_cbm: number;
  };
  reconstruction: {
    method: string;
    cameras_registered: number;
    sparse_points: number;
    dense_points: number;
    reprojection_error_px: number;
    scale_correction_factor: number;
    reference_measurement: string;
  };
  doors: Door[];
  windows: Window[];
  layouts: Record<
    string,
    {
      name: string;
      score: number;
      walkway_clearance_m: number;
      furniture: {
        name: string;
        type: string;
        x: number;
        y: number;
        w: number;
        d: number;
        h: number;
        rot: number;
      }[];
      rationale: string;
    }
  >;
}

export const getGoldenRoomSpec = () =>
  fetchJSON<GoldenRoomSpec>("/demo-3d/golden-room");

export function getGoldenRoomMeshUrl(): string {
  return `${API_BASE}/demo-3d/golden-room/mesh`;
}

export function getGoldenRoomPointsUrl(): string {
  return `${API_BASE}/demo-3d/golden-room/points`;
}

export function getRoomObjUrl(roomId: string): string {
  return `${API_BASE}/demo-3d/rooms/${roomId}/obj`;
}
