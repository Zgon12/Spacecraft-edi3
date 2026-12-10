/// <reference lib="webworker" />

import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { Surface } from "../api";
import { estimatePitch, estimateRoomSize, estimateWallAlignment, paintSurface, scanSurfaces } from "./scanGeometry";
import type { ScanLens, ScanFrame, ScanSize, SegmentedFrame } from "./scanGeometry";
import { identifyFurniture } from "./scanFurniture";

const worker = self as unknown as DedicatedWorkerGlobalScope;
const inputSize = 512;
const modelRevision = "d3e5499fa8701ff0453ca940a8dfeae39b2f1504";
const modelUrl = "https://huggingface.co/Xenova/segformer-b0-finetuned-ade-512-512/resolve/" +
  modelRevision + "/onnx/model_quantized.onnx";

env.wasm.numThreads = 1;
env.wasm.wasmPaths = { wasm: wasmUrl };

async function segment(frame: ScanFrame, session: InferenceSession, context: OffscreenCanvasRenderingContext2D,
  source: OffscreenCanvas): Promise<SegmentedFrame> {
  if (source.width !== frame.image.width || source.height !== frame.image.height) {
    source.width = frame.image.width;
    source.height = frame.image.height;
  }
  source.getContext("2d")!.putImageData(frame.image, 0, 0);
  context.drawImage(source, 0, 0, inputSize, inputSize);
  const pixels = context.getImageData(0, 0, inputSize, inputSize).data;
  const mean = [.485, .456, .406], deviation = [.229, .224, .225];
  const size = inputSize * inputSize;
  const input = new Float32Array(3 * size);
  for (let channel = 0; channel < 3; channel++) for (let i = 0; i < size; i++) {
    input[channel * size + i] = (pixels[4 * i + channel] / 255 - mean[channel]) / deviation[channel];
  }
  const tensor = new Tensor("float32", input, [1, 3, inputSize, inputSize]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  tensor.dispose();
  const logits = outputs[session.outputNames[0]];
  const [, classes, rows, columns] = logits.dims;
  const data = logits.data as Float32Array;
  const stride = rows * columns;
  const labels = new Uint8Array(stride);
  for (let i = 0; i < stride; i++) {
    let best = -Infinity, next = -Infinity, selected = 255;
    for (let c = 0; c < classes; c++) {
      const logit = data[c * stride + i];
      if (logit > best) {
        next = best;
        best = logit;
        selected = c;
      } else if (logit > next) next = logit;
    }
    labels[i] = best - next > .12 ? selected : 255;
  }
  logits.dispose();
  return { ...frame, labels, columns, rows };
}

export type ScanWorkerRequest = { lens: ScanLens } & (
  | { frames: ScanFrame[]; size?: ScanSize }
  | { interpreted: SegmentedFrame[]; size: ScanSize }
);

export type ScanWorkerResponse =
  | { progress: string }
  | { error: string }
  | { needsDimensions: SegmentedFrame[] }
  | { surfaces: Partial<Record<Surface, { image: ImageData; coverage: number }>>;
      furniture: ReturnType<typeof identifyFurniture>; size: ScanSize };

const progress = (message: string) => worker.postMessage({ progress: message } satisfies ScanWorkerResponse);

async function interpret(frames: ScanFrame[]) {
  progress("Loading the room detection model…");
  const response = await fetch(modelUrl, { cache: "force-cache", signal: AbortSignal.timeout(60000) }).catch(() => null);
  if (!response?.ok) throw new Error("Could not download the room detection model. Check your connection and retry.");
  const canvas = new OffscreenCanvas(inputSize, inputSize);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Room detection needs a browser with canvas support.");
  const source = new OffscreenCanvas(1, 1);
  const session = await InferenceSession.create(await response.arrayBuffer(), { executionProviders: ["wasm"] });
  const interpreted: SegmentedFrame[] = [];
  try {
    for (const [i, frame] of frames.entries()) {
      progress("Detecting surfaces and furniture · " + (i + 1) + " of " + frames.length + " views");
      interpreted.push(await segment(frame, session, context, source));
    }
  } finally {
    await session.release();
  }
  return interpreted;
}

worker.onmessage = async ({ data }: MessageEvent<ScanWorkerRequest>) => {
  try {
    const interpreted = "interpreted" in data ? data.interpreted : await interpret(data.frames);
    const { lens } = data;
    progress("Matching detected surfaces to the room…");
    const cameraHeight = data.size ? Math.min(1.4, data.size.height * .56) : 1.4;
    const alignment = estimateWallAlignment(interpreted, cameraHeight, lens);
    const aligned = interpreted.map(frame => ({ ...frame, yaw: frame.yaw + alignment }));
    const size = data.size ?? estimateRoomSize(aligned, lens);
    if (!size) {
      // Keep the original headings so alignment can be calculated with the supplied ceiling height.
      worker.postMessage({ needsDimensions: interpreted } satisfies ScanWorkerResponse,
        interpreted.flatMap(frame => [frame.image.data.buffer as ArrayBuffer, frame.labels.buffer as ArrayBuffer]));
      return;
    }
    const pitch = estimatePitch(aligned, size, cameraHeight, lens);
    const surfaces: Extract<ScanWorkerResponse, { surfaces: unknown }>["surfaces"] = {};
    const transfer: ArrayBuffer[] = [];
    for (const face of scanSurfaces) {
      const painted = paintSurface(face, aligned, size, cameraHeight, pitch, lens);
      if (!painted) continue;
      surfaces[face] = painted;
      transfer.push(painted.image.data.buffer as ArrayBuffer);
    }
    const furniture = identifyFurniture(aligned, size, cameraHeight, pitch, lens);
    worker.postMessage({ surfaces, furniture, size } satisfies ScanWorkerResponse, transfer);
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : "Automatic room detection failed.";
    worker.postMessage({ error: message } satisfies ScanWorkerResponse);
  }
};
