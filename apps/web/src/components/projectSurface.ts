export type FramePoint = readonly [number, number];

/** Map (u,v) on a unit rectangle to the corresponding point in a video frame. */
export function projectSurface(corners: readonly FramePoint[]) {
  if (corners.length !== 4) throw new Error("Mark all four corners of the surface.");
  const [a, b, c, d] = corners;
  const turns = corners.map((point, i) => {
    const next = corners[(i + 1) % 4];
    const last = corners[(i + 2) % 4];
    return (next[0] - point[0]) * (last[1] - next[1]) - (next[1] - point[1]) * (last[0] - next[0]);
  });
  if (turns.some(turn => turn <= .001)) {
    throw new Error("Choose a clear four-sided surface, clockwise from the top-left corner.");
  }
  const [x0, y0] = a;
  const [x1, y1] = b;
  const [x2, y2] = c;
  const [x3, y3] = d;
  const bx = x1 - x2;
  const cx = x3 - x2;
  const by = y1 - y2;
  const cy = y3 - y2;
  const dx = x0 - x1 + x2 - x3;
  const dy = y0 - y1 + y2 - y3;
  const det = bx * cy - cx * by;
  const g = (dx * cy - cx * dy) / det;
  const h = (bx * dy - dx * by) / det;
  const p = x1 - x0 + g * x1;
  const q = x3 - x0 + h * x3;
  const r = y1 - y0 + g * y1;
  const s = y3 - y0 + h * y3;
  return (u: number, v: number): FramePoint => {
    const z = g * u + h * v + 1;
    return [(p * u + q * v + x0) / z, (r * u + s * v + y0) / z];
  };
}

export function extractSurface(frame: HTMLCanvasElement, corners: readonly FramePoint[]) {
  const project = projectSurface(corners);
  const width = frame.width;
  const height = frame.height;
  const original = frame.getContext("2d", { willReadFrequently: true })!
    .getImageData(0, 0, width, height).data;
  const texture = document.createElement("canvas");
  const size = 448;
  texture.width = size;
  texture.height = size;
  const context = texture.getContext("2d")!;
  const output = context.createImageData(size, size);

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const [normalizedX, normalizedY] = project((col + .5) / size, (row + .5) / size);
      const x = Math.max(0, Math.min(width - 1, normalizedX * (width - 1)));
      const y = Math.max(0, Math.min(height - 1, normalizedY * (height - 1)));
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(x0 + 1, width - 1);
      const y1 = Math.min(y0 + 1, height - 1);
      const fx = x - x0;
      const fy = y - y0;
      const offset = (row * size + col) * 4;
      for (let color = 0; color < 3; color++) {
        const pixel = (xx: number, yy: number) => original[(yy * width + xx) * 4 + color];
        const top = pixel(x0, y0) * (1 - fx) + pixel(x1, y0) * fx;
        const bottom = pixel(x0, y1) * (1 - fx) + pixel(x1, y1) * fx;
        output.data[offset + color] = top * (1 - fy) + bottom * fy;
      }
      output.data[offset + 3] = 255;
    }
  }
  context.putImageData(output, 0, 0);
  return texture.toDataURL("image/jpeg", .8).split(",")[1];
}
