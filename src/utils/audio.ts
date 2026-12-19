export function float32ToPcm16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64Pcm16ToAudioBuffer(
  ctx: AudioContext,
  base64: string,
  sampleRate = 24000
): AudioBuffer | null {
  if (!base64) return null;
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  const byteLength = binary.length;
  const sampleCount = Math.floor(byteLength / 2);
  if (sampleCount <= 0) return null;

  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
  const channelData = audioBuffer.getChannelData(0);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i++) {
    channelData[i] = view.getInt16(i * 2, true) / 32768;
  }
  return audioBuffer;
}

export function computeRmsLevel(float32: Float32Array): number {
  if (float32.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < float32.length; i++) {
    sum += float32[i] * float32[i];
  }
  const rms = Math.sqrt(sum / float32.length);
  return Math.min(1, rms * 4.5);
}

export interface NormalizedCropRect {
  x: number; // 0-1 relative to video display box
  y: number; // 0-1
  width: number; // 0-1
  height: number; // 0-1
}

let sharedCaptureCanvas: HTMLCanvasElement | null = null;

export function captureVideoFrameBase64(
  video: HTMLVideoElement | null,
  maxWidth = 1280,
  quality = 0.78,
  crop?: NormalizedCropRect
): string | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const sx = crop ? Math.max(0, Math.round(crop.x * video.videoWidth)) : 0;
  const sy = crop ? Math.max(0, Math.round(crop.y * video.videoHeight)) : 0;
  const sw = crop
    ? Math.max(16, Math.round(crop.width * video.videoWidth))
    : video.videoWidth;
  const sh = crop
    ? Math.max(16, Math.round(crop.height * video.videoHeight))
    : video.videoHeight;

  const scale = Math.min(1, maxWidth / sw);
  const targetWidth = Math.max(1, Math.round(sw * scale));
  const targetHeight = Math.max(1, Math.round(sh * scale));

  if (!sharedCaptureCanvas) {
    sharedCaptureCanvas = document.createElement("canvas");
  }
  if (sharedCaptureCanvas.width !== targetWidth) {
    sharedCaptureCanvas.width = targetWidth;
  }
  if (sharedCaptureCanvas.height !== targetHeight) {
    sharedCaptureCanvas.height = targetHeight;
  }
  const ctx = sharedCaptureCanvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  const dataUrl = sharedCaptureCanvas.toDataURL("image/jpeg", quality);
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
}

export function readImageFileAsBase64(
  file: Blob
): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx < 0) {
        reject(new Error("Invalid image data."));
        return;
      }
      const header = dataUrl.slice(0, commaIdx);
      const mimeMatch = header.match(/data:([^;]+);base64/);
      resolve({
        base64: dataUrl.slice(commaIdx + 1),
        mimeType: mimeMatch?.[1] || file.type || "image/png",
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error("Failed to read clipboard or dropped image."));
    reader.readAsDataURL(file);
  });
}
