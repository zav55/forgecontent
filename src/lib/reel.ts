// Still reel: the 1080×1350 card centred on a black 1080×1920 frame, 7 seconds, no audio.
// Made in the browser (canvas + MediaRecorder): mp4 where the browser can record it, otherwise webm.

const W = 1080, H = 1920, CARD_H = 1350, SECONDS = 7, FPS = 30;
const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

export const canMakeReel = () => typeof MediaRecorder !== "undefined" && TYPES.some((t) => MediaRecorder.isTypeSupported(t));

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The card image didn't load."));
    img.src = url;
  });
}

export async function makeReel(imageUrl: string, onProgress?: (p: number) => void): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mimeType) throw new Error("This browser can't make videos. Try Chrome or Safari.");
  const img = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const draw = () => {
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, 0, (H - CARD_H) / 2, W, CARD_H);
  };
  draw();
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  // Redraw every frame so the recorder keeps receiving frames (timers keep going in background tabs, rAF doesn't).
  const start = performance.now();
  const tick = setInterval(() => { draw(); onProgress?.(Math.min(1, (performance.now() - start) / (SECONDS * 1000))); }, 1000 / FPS);
  rec.start(250);
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  rec.stop();
  await done;
  clearInterval(tick);
  stream.getTracks().forEach((t) => t.stop());
  onProgress?.(1);
  const ext = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
  return { blob: new Blob(chunks, { type: ext === "mp4" ? "video/mp4" : "video/webm" }), ext };
}
