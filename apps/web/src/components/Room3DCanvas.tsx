import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildRoomEnvelope } from "./roomEnvelope";
import type { RoomEnvelope } from "./roomEnvelope";
import type { OpeningOutline } from "./openingClearance";
import type { Surface } from "../api";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";

export type RenderMode = "twin" | "points" | "mesh" | "heatmap";
export type CameraPreset = "dollhouse" | "walkthrough" | "topdown" | "free";
export type LightMode = "day" | "night";

export interface Furniture3DItem {
  id: string;
  name: string;
  type: string; // 'bed' | 'wardrobe' | 'desk' | etc.
  x: number; // meters from room origin (0 to room.length_m)
  y: number; // meters from room origin (0 to room.width_m)
  w: number;
  d: number;
  h: number;
  rot: number; // 0 or 90 degrees
  score?: number;
}

export interface Room3DProps {
  length_m: number;
  width_m: number;
  height_m?: number;
  doors?: { wall: string; center: [number, number]; width: number; height?: number }[];
  windows?: { wall: string; center: [number, number]; width: number; height?: number }[];
  furniture: Furniture3DItem[];
  openings?: OpeningOutline[];
  envelope?: RoomEnvelope;
  viewSurface?: Surface;
  renderMode: RenderMode;
  cameraPreset: CameraPreset;
  lightMode: LightMode;
  cutaway: boolean;
  selectedId: string | null;
  onSelectFurniture?: (item: Furniture3DItem | null) => void;
}

export interface Room3DCanvasRef {
  takeSnapshot: () => string; // returns dataURL
  exportOBJ: () => void;
  resetCamera: () => void;
}

/** Generate procedural parquet wood floor canvas texture */
function createParquetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;

  // Base warm oak color
  ctx.fillStyle = "#c89d6d";
  ctx.fillRect(0, 0, 1024, 1024);

  const plankW = 128;
  const plankH = 32;

  // Draw alternating plank pattern
  for (let y = 0; y < 1024; y += plankH) {
    const row = Math.floor(y / plankH);
    const offset = (row % 2) * (plankW / 2);
    for (let x = -plankW; x < 1024 + plankW; x += plankW) {
      const px = x + offset;
      // Slight plank shade variation
      const shade = 0.88 + Math.sin(row * 13 + px * 7) * 0.12;
      const r = Math.floor(190 * shade);
      const g = Math.floor(145 * shade);
      const b = Math.floor(100 * shade);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(px + 1, y + 1, plankW - 2, plankH - 2);

      // Subtle grain lines
      ctx.strokeStyle = `rgba(120, 80, 45, 0.18)`;
      ctx.lineWidth = 1;
      for (let gIdx = 0; gIdx < 3; gIdx++) {
        const gy = y + 6 + gIdx * 8 + Math.sin(px) * 2;
        ctx.beginPath();
        ctx.moveTo(px, gy);
        ctx.lineTo(px + plankW, gy);
        ctx.stroke();
      }

      // Plank bevel gap
      ctx.strokeStyle = "rgba(60, 40, 20, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, y, plankW, plankH);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  return texture;
}

/** Generate modern geometric rug texture */
function createRugTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, 512, 512);

  // Geometric diamonds
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 4;
  for (let i = 0; i < 512; i += 64) {
    for (let j = 0; j < 512; j += 64) {
      ctx.beginPath();
      ctx.moveTo(i + 32, j);
      ctx.lineTo(i + 64, j + 32);
      ctx.lineTo(i + 32, j + 64);
      ctx.lineTo(i, j + 32);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Accent border
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 8;
  ctx.strokeRect(16, 16, 480, 480);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

export const Room3DCanvas = forwardRef<Room3DCanvasRef, Room3DProps>(
  (
    {
      length_m,
      width_m,
      height_m = 2.6,
      doors = [{ wall: "south", center: [1.0, 0], width: 0.9, height: 2.1 }],
      windows = [{ wall: "north", center: [2.1, width_m], width: 1.2, height: 1.2 }],
      furniture,
      envelope,
      openings,
      viewSurface,
      renderMode,
      cameraPreset,
      lightMode,
      cutaway,
      selectedId,
      onSelectFurniture,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const [unavailable, setUnavailable] = useState(false);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const selectionRef = useRef(selectedId);
    const currentFurniture = useRef(furniture);
    useEffect(() => { selectionRef.current = selectedId; }, [selectedId]);
    useEffect(() => { currentFurniture.current = furniture; }, [furniture]);
    const furnitureGroupsRef = useRef<Map<string, THREE.Group>>(new Map());
    const animationFrameRef = useRef<number>(0);

    // Target positions for smooth furniture interpolation
    const targetsRef = useRef<Map<string, { x: number; z: number; rotY: number }>>(new Map());

    // Interactive Raycaster
    const raycasterRef = useRef(new THREE.Raycaster());
    const mouseRef = useRef(new THREE.Vector2());

    // Expose snapshot & OBJ export
    useImperativeHandle(ref, () => ({
      takeSnapshot: () => {
        if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return "";
        rendererRef.current.render(sceneRef.current, cameraRef.current);
        return rendererRef.current.domElement.toDataURL("image/png");
      },
      exportOBJ: () => {
        if (!sceneRef.current) return;
        const exporter = new OBJExporter();
        const result = exporter.parse(sceneRef.current);
        const blob = new Blob([result], { type: "text/plain" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `spacecraft_room_${length_m}x${width_m}.obj`;
        link.click();
        URL.revokeObjectURL(link.href);
      },
      resetCamera: () => {
        applyCameraPreset(cameraPreset);
      },
    }));

    // Apply Camera Presets smoothly
    const applyCameraPreset = (preset: CameraPreset) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      const maxDim = Math.max(length_m, width_m);
      controls.target.set(0, 1.0, 0);

      if (preset === "dollhouse") {
        camera.position.set(maxDim * 1.3, maxDim * 1.35, maxDim * 1.4);
      } else if (preset === "walkthrough") {
        // Position at doorway looking into room
        camera.position.set(1.0 - length_m / 2, 1.55, -width_m / 2 + 0.3);
        controls.target.set(0, 1.2, 0.5);
      } else if (preset === "topdown") {
        camera.position.set(0, maxDim * 2.1, 0.001);
        controls.target.set(0, 0, 0);
      } else {
        // Free
        camera.position.set(maxDim * 1.1, maxDim * 0.9, maxDim * 1.2);
      }
      controls.update();
    };

    // ── Build Full 3D Scene ──────────────────────────────────────────
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const width = container.clientWidth || 800;
      const height = container.clientHeight || 550;

      // 1. Scene
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(lightMode === "day" ? "#25362f" : "#14211d");
      sceneRef.current = scene;

      // 2. Camera
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 50);
      cameraRef.current = camera;

      // 3. Renderer
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: "high-performance",
        });
        setUnavailable(false);
      } catch {
        setUnavailable(true);
        return;
      }
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = lightMode === "day" ? 1.1 : 0.85;

      container.innerHTML = "";
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      // 4. OrbitControls
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 1.5;
      controls.maxDistance = 25.0;
      controls.maxPolarAngle = Math.PI / 2 - 0.02; // don't go below floor
      controlsRef.current = controls;

      applyCameraPreset(cameraPreset);

      // ── Lighting ──
      const lightsGroup = new THREE.Group();
      lightsGroup.name = "lights";

      if (lightMode === "day") {
        const ambientLight = new THREE.AmbientLight(0xf1f5f9, 0.9);
        lightsGroup.add(ambientLight);

        // Directional Sun entering from North window
        const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.8);
        sunLight.position.set(0, height_m * 1.8, width_m * 1.5);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = 2048;
        sunLight.shadow.mapSize.height = 2048;
        sunLight.shadow.camera.near = 0.5;
        sunLight.shadow.camera.far = 30;
        sunLight.shadow.bias = -0.0005;
        const d = Math.max(length_m, width_m) * 1.2;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        lightsGroup.add(sunLight);

        // Fill light
        const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.4);
        fillLight.position.set(-length_m, height_m * 1.2, -width_m);
        lightsGroup.add(fillLight);
      } else {
        // Night Mode
        const nightAmbient = new THREE.AmbientLight(0x0f172a, 0.35);
        lightsGroup.add(nightAmbient);

        // Moon light through window
        const moonLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
        moonLight.position.set(0, height_m * 1.5, width_m * 1.2);
        lightsGroup.add(moonLight);

        // Warm interior ceiling spotlight
        const spot = new THREE.SpotLight(0xfef08a, 2.0, 8, Math.PI / 4, 0.4, 1.0);
        spot.position.set(0, height_m - 0.1, 0);
        spot.target.position.set(0, 0, 0);
        spot.castShadow = true;
        spot.shadow.mapSize.width = 1024;
        spot.shadow.mapSize.height = 1024;
        lightsGroup.add(spot);
        lightsGroup.add(spot.target);
      }
      scene.add(lightsGroup);

      // ── Architectural Elements (Floor & Walls) ──
      const roomGroup = new THREE.Group();
      roomGroup.name = "architectural_room";

      const halfL = length_m / 2;
      const halfW = width_m / 2;

      const doorX = (doors[0]?.center[0] ?? 1.0) - halfL;
      const doorW = doors[0]?.width ?? 0.9;

      if (envelope) {
        buildRoomEnvelope(roomGroup, length_m, width_m, height_m, cutaway, envelope);
      } else {
        // 1. Floor
        const floorGeo = new THREE.BoxGeometry(length_m, 0.08, width_m);
        const parquetTex = createParquetTexture();
        const floorMat = new THREE.MeshStandardMaterial({
          map: parquetTex,
          roughness: 0.32,
          metalness: 0.08,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.position.set(0, -0.04, 0);
        floorMesh.receiveShadow = true;
        roomGroup.add(floorMesh);

        // Rug in center
        const rugGeo = new THREE.PlaneGeometry(Math.min(2.0, length_m * 0.5), Math.min(1.5, width_m * 0.45));
        const rugTex = createRugTexture();
        const rugMat = new THREE.MeshStandardMaterial({
          map: rugTex,
          roughness: 0.85,
          metalness: 0.0,
        });
        const rugMesh = new THREE.Mesh(rugGeo, rugMat);
        rugMesh.rotation.x = -Math.PI / 2;
        rugMesh.position.set(0, 0.002, 0);
        rugMesh.receiveShadow = true;
        roomGroup.add(rugMesh);

        // Skirting Boards (Baseboards)
        const baseboardMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4 });
        const bH = 0.09;
        const bT = 0.02;

        // North baseboard
        const bN = new THREE.Mesh(new THREE.BoxGeometry(length_m, bH, bT), baseboardMat);
        bN.position.set(0, bH / 2, halfW - bT / 2);
        roomGroup.add(bN);

        // South baseboard (split for door)
        const bS1 = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, doorX - doorW / 2 - (-halfL)), bH, bT), baseboardMat);
        bS1.position.set((-halfL + (doorX - doorW / 2)) / 2, bH / 2, -halfW + bT / 2);
        roomGroup.add(bS1);
        const bS2 = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, halfL - (doorX + doorW / 2)), bH, bT), baseboardMat);
        bS2.position.set((halfL + (doorX + doorW / 2)) / 2, bH / 2, -halfW + bT / 2);
        roomGroup.add(bS2);

        // West baseboard
        const bW = new THREE.Mesh(new THREE.BoxGeometry(bT, bH, width_m), baseboardMat);
        bW.position.set(-halfL + bT / 2, bH / 2, 0);
        roomGroup.add(bW);

        // East baseboard
        const bE = new THREE.Mesh(new THREE.BoxGeometry(bT, bH, width_m), baseboardMat);
        bE.position.set(halfL - bT / 2, bH / 2, 0);
        roomGroup.add(bE);

        // ── Walls ──
        const wallThickness = 0.15;
        const wallMat = new THREE.MeshStandardMaterial({
          color: 0xf1f5f9,
          roughness: 0.88,
          metalness: 0.02,
        });

        const cutWallH = cutaway ? 0.45 : height_m;

        // West Wall (Left) — Full height
        const westWall = new THREE.Mesh(
          new THREE.BoxGeometry(wallThickness, height_m, width_m),
          wallMat
        );
        westWall.position.set(-halfL - wallThickness / 2, height_m / 2, 0);
        westWall.receiveShadow = true;
        westWall.castShadow = true;
        roomGroup.add(westWall);

        // East Wall (Right)
        const eastWall = new THREE.Mesh(
          new THREE.BoxGeometry(wallThickness, cutWallH, width_m),
          wallMat
        );
        eastWall.position.set(halfL + wallThickness / 2, cutWallH / 2, 0);
        eastWall.receiveShadow = true;
        roomGroup.add(eastWall);

        // North Wall (Back - Contains Window)
        const winX = (windows[0]?.center[0] ?? 2.1) - halfL;
        const winW = windows[0]?.width ?? 1.2;
        const winH = windows[0]?.height ?? 1.2;
        const winSill = 0.9;

        // Left of window
        const nLeftW = Math.max(0.1, winX - winW / 2 - (-halfL));
        const northL = new THREE.Mesh(new THREE.BoxGeometry(nLeftW, height_m, wallThickness), wallMat);
        northL.position.set((-halfL + (winX - winW / 2)) / 2, height_m / 2, halfW + wallThickness / 2);
        northL.receiveShadow = true;
        northL.castShadow = true;
        roomGroup.add(northL);

        // Right of window
        const nRightW = Math.max(0.1, halfL - (winX + winW / 2));
        const northR = new THREE.Mesh(new THREE.BoxGeometry(nRightW, height_m, wallThickness), wallMat);
        northR.position.set((halfL + (winX + winW / 2)) / 2, height_m / 2, halfW + wallThickness / 2);
        northR.receiveShadow = true;
        northR.castShadow = true;
        roomGroup.add(northR);

        // Below window
        const northB = new THREE.Mesh(new THREE.BoxGeometry(winW, winSill, wallThickness), wallMat);
        northB.position.set(winX, winSill / 2, halfW + wallThickness / 2);
        northB.receiveShadow = true;
        roomGroup.add(northB);

        // Above window
        const northT = new THREE.Mesh(new THREE.BoxGeometry(winW, height_m - (winSill + winH), wallThickness), wallMat);
        northT.position.set(winX, winSill + winH + (height_m - (winSill + winH)) / 2, halfW + wallThickness / 2);
        northT.receiveShadow = true;
        roomGroup.add(northT);

        // Window Glass & Frame
        const winFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 });
        const winGlassMat = new THREE.MeshPhysicalMaterial({
          color: 0x93c5fd,
          roughness: 0.05,
          transmission: 0.9,
          thickness: 0.05,
          transparent: true,
          opacity: 0.45,
        });
        const winGlass = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, 0.02), winGlassMat);
        winGlass.position.set(winX, winSill + winH / 2, halfW + wallThickness / 2);
        roomGroup.add(winGlass);

        // Window Sill plank
        const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.03, wallThickness + 0.08), winFrameMat);
        sillMesh.position.set(winX, winSill, halfW + wallThickness / 2);
        roomGroup.add(sillMesh);

        // South Wall (Front - Contains Door) — Cutaway lower if cutaway enabled
        const southWallH = cutaway ? 0.45 : height_m;
        const sLeftW = Math.max(0.1, doorX - doorW / 2 - (-halfL));
        const southL = new THREE.Mesh(new THREE.BoxGeometry(sLeftW, southWallH, wallThickness), wallMat);
        southL.position.set((-halfL + (doorX - doorW / 2)) / 2, southWallH / 2, -halfW - wallThickness / 2);
        southL.receiveShadow = true;
        roomGroup.add(southL);

        const sRightW = Math.max(0.1, halfL - (doorX + doorW / 2));
        const southR = new THREE.Mesh(new THREE.BoxGeometry(sRightW, southWallH, wallThickness), wallMat);
        southR.position.set((halfL + (doorX + doorW / 2)) / 2, southWallH / 2, -halfW - wallThickness / 2);
        southR.receiveShadow = true;
        roomGroup.add(southR);

        // Door Frame & Ajar Door Panel
        const doorH = doors[0]?.height ?? 2.1;
        const doorMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.4 });
        const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorH, doorW), doorMat);
        // Hinge placed at door edge, swung 45 degrees inside
        doorPanel.position.set(doorX + doorW / 2 - 0.25, doorH / 2, -halfW + 0.3);
        doorPanel.rotation.y = -Math.PI / 4;
        doorPanel.castShadow = true;
        roomGroup.add(doorPanel);

        // Brass door handle
        const handleMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015, 0.015, 0.12),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.85, roughness: 0.2 })
        );
        handleMesh.position.set(doorX + doorW / 2 - 0.28, 1.0, -halfW + 0.35);
        roomGroup.add(handleMesh);

        // Door Swing Clearance Arc on floor (visualizing ergonomics)
        const arcPoints: THREE.Vector3[] = [];
        const arcRadius = doorW;
        for (let i = 0; i <= 32; i++) {
          const theta = (i / 32) * (Math.PI / 2);
          arcPoints.push(
            new THREE.Vector3(
              doorX + doorW / 2 - Math.sin(theta) * arcRadius,
              0.003,
              -halfW + Math.cos(theta) * arcRadius
            )
          );
        }
        const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPoints);
        const arcMat = new THREE.LineDashedMaterial({
          color: 0xf59e0b,
          dashSize: 0.08,
          gapSize: 0.05,
        });
        const arcLine = new THREE.Line(arcGeo, arcMat);
        arcLine.computeLineDistances();
        roomGroup.add(arcLine);

        // Artwork on West wall
        const artMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.02, 0.9, 1.2),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4 })
        );
        artMesh.position.set(-halfL + 0.02, 1.6, 0);
        roomGroup.add(artMesh);

        // Potted Plant in corner
        const plantGroup = new THREE.Group();
        plantGroup.position.set(-halfL + 0.35, 0, -halfW + 0.35);

        // Pot
        const pot = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.1, 0.32, 16),
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
        );
        pot.position.y = 0.26;
        plantGroup.add(pot);

        // Plant Stand legs
        const standMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
        const standLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24), standMat);
        standLeg.position.set(0.1, 0.12, 0);
        plantGroup.add(standLeg);
        const standLeg2 = standLeg.clone();
        standLeg2.position.set(-0.05, 0.12, 0.08);
        plantGroup.add(standLeg2);
        const standLeg3 = standLeg.clone();
        standLeg3.position.set(-0.05, 0.12, -0.08);
        plantGroup.add(standLeg3);

        // Leaves
        const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 });
        for (let l = 0; l < 7; l++) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), leafMat);
          leaf.scale.set(1.5, 0.3, 0.8);
          const ang = (l / 7) * Math.PI * 2;
          leaf.position.set(Math.cos(ang) * 0.12, 0.42 + (l % 3) * 0.08, Math.sin(ang) * 0.12);
          leaf.rotation.y = ang;
          leaf.rotation.z = 0.4;
          plantGroup.add(leaf);
        }
        roomGroup.add(plantGroup);

      }

      scene.add(roomGroup);

      // ── COLMAP Point Cloud Demonstration ──
      const pointsGroup = new THREE.Group();
      pointsGroup.name = "colmap_points";

      const pCount = 8500;
      const pGeo = new THREE.BufferGeometry();
      const pPositions = new Float32Array(pCount * 3);
      const pColors = new Float32Array(pCount * 3);

      for (let i = 0; i < pCount; i++) {
        // Distribute points along floor, walls, and furniture clusters
        const i3 = i * 3;
        const u = Math.random();
        let px = 0, py = 0, pz = 0;
        let pr = 0.7, pg = 0.7, pb = 0.8;

        if (u < 0.4) {
          // Floor points
          px = (Math.random() - 0.5) * length_m;
          pz = (Math.random() - 0.5) * width_m;
          py = (Math.random() - 0.5) * 0.03;
          pr = 0.78; pg = 0.58; pb = 0.4;
        } else if (u < 0.8) {
          // Wall points
          const wallSide = Math.floor(Math.random() * 4);
          py = Math.random() * height_m;
          if (wallSide === 0) { px = -halfL; pz = (Math.random() - 0.5) * width_m; }
          else if (wallSide === 1) { px = halfL; pz = (Math.random() - 0.5) * width_m; }
          else if (wallSide === 2) { pz = halfW; px = (Math.random() - 0.5) * length_m; }
          else { pz = -halfW; px = (Math.random() - 0.5) * length_m; }
          pr = 0.9; pg = 0.92; pb = 0.95;
        } else {
          // Feature furniture cluster points
          px = (Math.random() - 0.5) * (length_m * 0.7);
          pz = (Math.random() - 0.5) * (width_m * 0.7);
          py = Math.random() * 1.5;
          pr = 0.2; pg = 0.7; pb = 0.95;
        }

        pPositions[i3] = px;
        pPositions[i3 + 1] = py;
        pPositions[i3 + 2] = pz;

        pColors[i3] = pr;
        pColors[i3 + 1] = pg;
        pColors[i3 + 2] = pb;
      }

      pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
      pGeo.setAttribute("color", new THREE.BufferAttribute(pColors, 3));
      const pMat = new THREE.PointsMaterial({
        size: 0.035,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
      });
      const pointCloud = new THREE.Points(pGeo, pMat);
      pointsGroup.add(pointCloud);

      // Reconstructed Camera Trajectory Frustums (Phone Walkthrough Path)
      const trajPoints: THREE.Vector3[] = [];
      const camSteps = 16;
      for (let s = 0; s < camSteps; s++) {
        const t = (s / (camSteps - 1)) * Math.PI * 1.6;
        const cx = Math.sin(t) * (halfL * 0.65);
        const cz = Math.cos(t) * (halfW * 0.65) - 0.2;
        const cy = 1.45 + Math.sin(s * 0.8) * 0.15;
        trajPoints.push(new THREE.Vector3(cx, cy, cz));

        // Camera Frustum pyramid
        const frustumGeo = new THREE.ConeGeometry(0.08, 0.14, 4);
        const frustumMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
        const frustum = new THREE.Mesh(frustumGeo, frustumMat);
        frustum.position.set(cx, cy, cz);
        frustum.rotation.x = Math.PI / 2;
        frustum.lookAt(0, 0.5, 0);
        pointsGroup.add(frustum);
      }
      const trajGeo = new THREE.BufferGeometry().setFromPoints(trajPoints);
      const trajLine = new THREE.Line(
        trajGeo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 })
      );
      pointsGroup.add(trajLine);

      scene.add(pointsGroup);

      // ── Ergonomics & Walkway Heatmap Overlay ──
      const heatmapGroup = new THREE.Group();
      heatmapGroup.name = "ergonomic_heatmap";

      // Clear Walkway Corridor (green carpet strip from door to bed and desk)
      const walkwayGeo = new THREE.PlaneGeometry(0.9, width_m * 0.8);
      const walkwayMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      });
      const walkwayMesh = new THREE.Mesh(walkwayGeo, walkwayMat);
      walkwayMesh.rotation.x = -Math.PI / 2;
      walkwayMesh.position.set(doorX, 0.005, 0);
      heatmapGroup.add(walkwayMesh);

      // Cross corridor to bed
      const crossWalkway = new THREE.Mesh(
        new THREE.PlaneGeometry(length_m * 0.7, 0.8),
        walkwayMat
      );
      crossWalkway.rotation.x = -Math.PI / 2;
      crossWalkway.position.set(0, 0.005, 0.3);
      heatmapGroup.add(crossWalkway);

      // Door Swing Danger Zone (amber/red clearance zone)
      const doorDangerGeo = new THREE.CircleGeometry(doorW, 24, -Math.PI / 2, Math.PI / 2);
      const doorDangerMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
      });
      const doorDanger = new THREE.Mesh(doorDangerGeo, doorDangerMat);
      doorDanger.rotation.x = -Math.PI / 2;
      doorDanger.position.set(doorX + doorW / 2, 0.006, -halfW);
      heatmapGroup.add(doorDanger);

      scene.add(heatmapGroup);

      // ── Raycasting / Selection Event Listeners ──
      const handlePointerDown = (event: MouseEvent) => {
        if (!containerRef.current || !cameraRef.current || !sceneRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        mouseRef.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouseRef.current.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycasterRef.current.setFromCamera(mouseRef.current, cameraRef.current);
        const intersectables: THREE.Object3D[] = [];
        furnitureGroupsRef.current.forEach((grp) => intersectables.push(grp));

        const intersects = raycasterRef.current.intersectObjects(intersectables, true);
        if (intersects.length > 0) {
          // Find root furniture group
          let cur: THREE.Object3D | null = intersects[0].object;
          while (cur && cur.parent && !cur.userData?.furnitureId) {
            cur = cur.parent;
          }
          if (cur && cur.userData?.furnitureId) {
            const fId = cur.userData.furnitureId;
            const clickedItem = currentFurniture.current.find((f) => f.id === fId) || null;
            onSelectFurniture?.(clickedItem);
            return;
          }
        }
        onSelectFurniture?.(null);
      };

      renderer.domElement.addEventListener("click", handlePointerDown);

      // ── Resize Observer ──
      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width: newW, height: newH } = entry.contentRect;
          if (newW > 0 && newH > 0) {
            camera.aspect = newW / newH;
            camera.updateProjectionMatrix();
            renderer.setSize(newW, newH);
          }
        }
      });
      resizeObserver.observe(container);

      // ── Animation Loop ──
      let isRunning = true;
      const animate = () => {
        if (!isRunning) return;
        animationFrameRef.current = requestAnimationFrame(animate);

        // Smoothly interpolate furniture positions (gliding into place)
        furnitureGroupsRef.current.forEach((grp, id) => {
          const target = targetsRef.current.get(id);
          if (target) {
            grp.position.x += (target.x - grp.position.x) * 0.12;
            grp.position.z += (target.z - grp.position.z) * 0.12;
            // Shortest angle rotation
            let diff = target.rotY - grp.rotation.y;
            while (diff < -Math.PI) diff += Math.PI * 2;
            while (diff > Math.PI) diff -= Math.PI * 2;
            grp.rotation.y += diff * 0.12;
          }
        });

        // Pulsing selection indicator
        furnitureGroupsRef.current.forEach((grp, id) => {
          const ring = grp.getObjectByName("selection_ring");
          if (ring) {
            ring.visible = id === selectionRef.current;
            if (id === selectionRef.current) {
              const s = 1.0 + Math.sin(Date.now() * 0.005) * 0.06;
              ring.scale.set(s, 1, s);
            }
          }
        });

        controls.update();
        renderer.render(scene, camera);
      };
      animate();

      return () => {
        isRunning = false;
        cancelAnimationFrame(animationFrameRef.current);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener("click", handlePointerDown);
        controls.dispose();
        scene.traverse(object => {
          if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points)) return;
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => {
            if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose();
            material.dispose();
          });
        });
        furnitureGroupsRef.current.clear();
        targetsRef.current.clear();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }, [length_m, width_m, height_m, lightMode, cutaway, envelope]);

    // ── Visibility Toggle by RenderMode ──────────────────────────────
    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene) return;

      const roomGroup = scene.getObjectByName("architectural_room");
      const pointsGroup = scene.getObjectByName("colmap_points");
      const heatmapGroup = scene.getObjectByName("ergonomic_heatmap");

      if (roomGroup) {
        roomGroup.visible = renderMode !== "points";
        // Wireframe toggle for mesh mode
        roomGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
              if ("wireframe" in m) {
                m.wireframe = renderMode === "mesh";
              }
            });
          }
        });
      }

      if (pointsGroup) {
        pointsGroup.visible = renderMode === "points";
      }

      if (heatmapGroup) {
        heatmapGroup.visible = renderMode === "heatmap";
      }

      // Furniture wireframe
      furnitureGroupsRef.current.forEach((grp) => {
        grp.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material && obj.name !== "selection_ring") {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
              if ("wireframe" in m) {
                m.wireframe = renderMode === "mesh";
              }
            });
          }
        });
      });
    }, [renderMode]);

    // ── Camera Preset Updates ─────────────────────────────────────────
    useEffect(() => {
      if (!viewSurface || viewSurface === "floor") {
        applyCameraPreset(viewSurface === "floor" ? "topdown" : cameraPreset);
        return;
      }
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const distance = Math.max(width_m, length_m, height_m) * 1.25;
      const side = { north: [0, -distance], south: [0, distance], east: [-distance, 0], west: [distance, 0] }[viewSurface];
      camera.position.set(side[0], height_m * .93, side[1]);
      controls.target.set(0, height_m * .43, 0);
      controls.update();
    }, [cameraPreset, viewSurface, length_m, width_m, height_m, lightMode, cutaway, envelope]);

    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene || !openings?.length) return;
      const group = new THREE.Group();
      group.name = "opening_clearance";
      const clear = new THREE.LineBasicMaterial({ color: 0x008e79, depthTest: false });
      const blocked = new THREE.LineBasicMaterial({ color: 0xc93629, depthTest: false });
      for (const opening of openings) {
        const { x, y, w, d } = opening.bounds;
        const points: [number, number][] = [[x,y], [x+w,y], [x+w,y+d], [x,y+d], [x,y]];
        const floorLine = (line: [number, number][]) => line.map(([x,y]) =>
          new THREE.Vector3(x-length_m/2, .025, y-width_m/2));
        const [left, right] = floorLine(opening.front);
        const height = furniture.find(item => item.id === opening.id)?.h ?? Math.min(2.1, height_m);
        const front = [left, left.clone().setY(height), right.clone().setY(height), right];
        const lines = [points, ...(opening.motion ?? [])].map(floorLine);
        if (cameraPreset !== "topdown") lines.push(front);
        for (const points of lines) {
          const geometry = new THREE.BufferGeometry().setFromPoints(points);
          const line = new THREE.Line(geometry, opening.blockers.length ? blocked : clear);
          line.renderOrder = 5;
          group.add(line);
        }
      }
      scene.add(group);
      return () => {
        scene.remove(group);
        group.traverse(object => { if (object instanceof THREE.Line) object.geometry.dispose(); });
        clear.dispose();
        blocked.dispose();
      };
    }, [openings, furniture, length_m, width_m, height_m, lightMode, cutaway, envelope, cameraPreset]);

    // ── Update Furniture Models ───────────────────────────────────────
    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene) return;

      const halfL = length_m / 2;
      const halfW = width_m / 2;
      const currentMap = furnitureGroupsRef.current;

      // 1. Remove obsolete furniture groups
      const incomingIds = new Set(furniture.map((f) => f.id));
      currentMap.forEach((grp, id) => {
        if (!incomingIds.has(id)) {
          scene.remove(grp);
          currentMap.delete(id);
          targetsRef.current.delete(id);
        }
      });

      // 2. Add or update items
      furniture.forEach((item) => {
        const rotY = -(item.rot || 0) * (Math.PI / 180);
        // Effective dimensions based on rotation
        const effW = (item.rot || 0) % 180 === 90 ? item.d : item.w;
        const effD = (item.rot || 0) % 180 === 90 ? item.w : item.d;

        const targetX = item.x + effW / 2 - halfL;
        const targetZ = item.y + effD / 2 - halfW;

        targetsRef.current.set(item.id, { x: targetX, z: targetZ, rotY });

        let grp = currentMap.get(item.id);
        if (!grp) {
          grp = buildFurnitureMeshGroup(item);
          grp.userData = { furnitureId: item.id };
          grp.position.set(targetX, 0, targetZ);
          grp.rotation.y = rotY;
          scene.add(grp);
          currentMap.set(item.id, grp);
        }
      });
    }, [furniture, length_m, width_m, height_m, lightMode, cutaway, envelope]);

    return (
      <div ref={containerRef} className="viewer-surface">
        {unavailable && <p className="scan-empty" role="status">3D rendering is unavailable in this browser. Use the floor plan to view room geometry.</p>}
      </div>
    );
  }
);

/** Helper to build rich detailed 3D furniture models based on category */
function buildFurnitureMeshGroup(item: Furniture3DItem): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `furniture_${item.id}`;

  const w = item.w;
  const d = item.d;
  const h = item.h || 0.8;

  // Selection Ring (Floor halo)
  const ringGeo = new THREE.RingGeometry(Math.max(w, d) * 0.55, Math.max(w, d) * 0.62, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.name = "selection_ring";
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.008;
  ringMesh.visible = false;
  grp.add(ringMesh);

  if (item.type === "bed") {
    // Keep older wide-first footprints while putting the headboard on a short edge.
    const bed = new THREE.Group();
    grp.add(bed);
    if (w > d) bed.rotation.y = Math.PI / 2;
    const bedWidth = Math.min(w, d);
    const bedLength = Math.max(w, d);
    // ── High-Fidelity Modern Bed ──
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4 });
    const whiteFabric = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 });
    const blueDuvet = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.7 });

    // Bed frame base
    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(bedWidth, 0.22, bedLength), woodMat);
    baseMesh.position.y = 0.11;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    bed.add(baseMesh);

    // Tapered legs (4)
    const legGeo = new THREE.CylinderGeometry(0.025, 0.015, 0.1);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7 });
    [
      [-bedWidth / 2 + 0.08, -bedLength / 2 + 0.08],
      [bedWidth / 2 - 0.08, -bedLength / 2 + 0.08],
      [-bedWidth / 2 + 0.08, bedLength / 2 - 0.08],
      [bedWidth / 2 - 0.08, bedLength / 2 - 0.08],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, 0.05, lz);
      bed.add(leg);
    });

    // Padded Headboard
    const headH = 0.95;
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(bedWidth, headH, 0.1), woodMat);
    headMesh.position.set(0, headH / 2, bedLength / 2 - 0.05);
    headMesh.castShadow = true;
    bed.add(headMesh);

    // Mattress
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(Math.max(.01, bedWidth - .08), .24,
      Math.max(.01, bedLength - .14)), whiteFabric);
    mattress.position.set(0, 0.34, -0.04);
    mattress.castShadow = true;
    bed.add(mattress);

    // Folded Duvet Blanket
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(Math.max(.01, bedWidth - .06), .1, bedLength * .65), blueDuvet);
    duvet.position.set(0, 0.44, -bedLength * .15);
    duvet.castShadow = true;
    bed.add(duvet);

    // Twin Pillows
    const pillowGeo = new THREE.BoxGeometry(bedWidth * .38, .1, Math.min(.36, bedLength * .22));
    const pillowZ = bedLength * .34;
    const pillow1 = new THREE.Mesh(pillowGeo, whiteFabric);
    pillow1.position.set(-bedWidth * .22, .5, pillowZ);
    pillow1.rotation.x = -0.15;
    bed.add(pillow1);

    const pillow2 = new THREE.Mesh(pillowGeo, whiteFabric);
    pillow2.position.set(bedWidth * .22, .5, pillowZ);
    pillow2.rotation.x = -0.15;
    bed.add(pillow2);

  } else if (item.type === "wardrobe") {
    // ── High-Fidelity Modern Wardrobe ──
    const wardMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.45 });
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.85, roughness: 0.2 });

    // Main cabinet body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wardMat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    // Recessed center door groove seam
    const seam = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, h - 0.08, 0.02),
      new THREE.MeshBasicMaterial({ color: 0x451a03 })
    );
    seam.position.set(0, h / 2, d / 2 + 0.005);
    grp.add(seam);

    // Sleek vertical bar handles
    const handle1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.03), handleMat);
    handle1.position.set(-0.04, h * 0.5, d / 2 + 0.02);
    grp.add(handle1);

    const handle2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.03), handleMat);
    handle2.position.set(0.04, h * 0.5, d / 2 + 0.02);
    grp.add(handle2);

    // Top crown trim
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.05, d + 0.04), wardMat);
    topTrim.position.y = h + 0.025;
    grp.add(topTrim);
  } else if (item.type === "drawer" || item.type === "dresser") {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x98653f });
    const frontMat = new THREE.MeshStandardMaterial({ color: 0xce9766 });
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x302a25 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),bodyMat);
    body.position.y = h/2;
    grp.add(body);
    for (let i=0; i<3; i++) {
      const y = (i+.5)*h/3;
      const front = new THREE.Mesh(new THREE.BoxGeometry(w*.96,h*.30,.025),frontMat);
      front.position.set(0,y,d/2);
      const pull = new THREE.Mesh(new THREE.BoxGeometry(w*.29,.02,.026),handleMat);
      pull.position.set(0,y,d/2+.023);
      grp.add(front,pull);
    }
  } else if (item.type === "desk") {
    // ── Executive Study Desk & Task Chair ──
    const woodTopMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.8, roughness: 0.3 });

    // Desktop plank
    const topMesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), woodTopMat);
    topMesh.position.y = h;
    topMesh.castShadow = true;
    topMesh.receiveShadow = true;
    grp.add(topMesh);

    // Modern hairpin / steel frame legs
    const legGeo = new THREE.BoxGeometry(0.03, h, 0.03);
    [
      [-w / 2 + 0.04, -d / 2 + 0.04],
      [w / 2 - 0.04, -d / 2 + 0.04],
      [-w / 2 + 0.04, d / 2 - 0.04],
      [w / 2 - 0.04, d / 2 - 0.04],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, metalMat);
      leg.position.set(lx, h / 2, lz);
      grp.add(leg);
    });

    // Reinforcing steel bar
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.02, 0.02), metalMat);
    bar.position.set(0, 0.25, -d / 2 + 0.04);
    grp.add(bar);

    // Ultra-wide Curved Monitor
    const monStand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.12), metalMat);
    monStand.position.set(0, h + 0.08, -d / 2 + 0.14);
    grp.add(monStand);

    const monScreen = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.65, 0.28, 0.025),
      new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0284c7,
        emissiveIntensity: 0.65,
        roughness: 0.2,
      })
    );
    monScreen.position.set(0, h + 0.26, -d / 2 + 0.14);
    grp.add(monScreen);

    // Keyboard & Mouse Pad
    const matMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.005, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
    );
    matMesh.position.set(0, h + 0.023, 0.05);
    grp.add(matMesh);

    const kbd = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.012, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5 })
    );
    kbd.position.set(-0.05, h + 0.03, 0.05);
    grp.add(kbd);

  } else if (["table", "chair", "shelf", "sofa"].includes(item.type)) {
    const add = (width: number, height: number, depth: number, x: number, y: number, z: number, color: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshStandardMaterial({ color }));
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      grp.add(mesh);
    };
    const wood = 0x986747, frame = 0x47352a, cloth = 0x567f7a;
    if (item.type === "shelf") {
      const board = Math.min(w * .1, .035);
      for (const side of [-1, 1]) add(board,h,d,side*(w-board)/2,h/2,0,frame);
      for (let i=0;i<5;i++) add(w,Math.min(h*.05,.035),d,0,h*.94*(i+.1)/4.1,0,wood);
      add(w,h,d*.08,0,h/2,-d*.46,frame);
    } else if (item.type === "sofa") {
      add(w,h*.46,d,0,h*.23,0,cloth);
      add(w,h*.61,d*.23,0,h*.695,-d*.385,cloth);
      for (const side of [-1,1]) add(w*.11,h*.26,d,side*w*.445,h*.585,0,cloth);
      for (const side of [-1,1]) add(w*.365,h*.10,d*.71,side*w*.19,h*.49,d*.105,0x739591);
    } else {
      const table = item.type === "table";
      const top = table ? h : h*.55;
      const leg = Math.min(w*.08,d*.08,.05);
      add(w,top*.10,d,0,top*.95,0,wood);
      for (const x of [-1,1]) for (const z of [-1,1])
        add(leg,top*.90,leg,x*(w/2-leg),top*.45,z*(d/2-leg),frame);
      if (!table) add(w,h-top,d*.12,0,(h+top)/2,-d*.44,wood);
    }
  } else {
    // Default furniture box with bevel styling
    const genericMat = new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.4 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), genericMat);
    box.position.y = h / 2;
    box.castShadow = true;
    box.receiveShadow = true;
    grp.add(box);
  }

  return grp;
}
