export async function cropCameraStream(raw: MediaStream, ratio: number, signal: AbortSignal) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = raw;

  let frame = 0;
  let stream: MediaStream | undefined;
  const stop = () => {
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach(track => track.stop());
    video.pause();
    video.srcObject = null;
  };

  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    await video.play();
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || !video.videoWidth || !video.videoHeight) {
      throw new Error("Could not crop the live camera video.");
    }
    canvas.width = Math.max(2, Math.round(video.videoWidth * ratio / 2) * 2);
    canvas.height = Math.max(2, Math.round(video.videoHeight * ratio / 2) * 2);
    const draw = () => {
      const width = video.videoWidth * ratio;
      const height = video.videoHeight * ratio;
      if (video.readyState >= 2 && width && height) {
        context.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2,
          width, height, 0, 0, canvas.width, canvas.height);
      }
    };

    draw();
    stream = canvas.captureStream(30);
    let lastFrame = -Infinity;
    const nextFrame = (now: number) => {
      if (now - lastFrame >= 32) {
        draw();
        lastFrame = now;
      }
      frame = requestAnimationFrame(nextFrame);
    };
    frame = requestAnimationFrame(nextFrame);
    return { stream, stop };
  } catch (error) {
    stop();
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
