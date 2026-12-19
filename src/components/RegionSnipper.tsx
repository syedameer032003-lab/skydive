import React, { useEffect, useRef, useState } from "react";
import { Check, Crop, X } from "lucide-react";
import type { NormalizedCropRect } from "../utils/audio";

interface RegionSnipperProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onConfirmRegion: (cropRect: NormalizedCropRect, prompt: string) => void;
  onCancel: () => void;
}

interface BoxPx {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function RegionSnipper({
  videoRef,
  onConfirmRegion,
  onCancel,
}: RegionSnipperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [startPt, setStartPt] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<BoxPx | null>(null);
  const [promptText, setPromptText] = useState("");
  const [videoReady, setVideoReady] = useState(() =>
    Boolean(videoRef.current && videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0)
  );

  useEffect(() => {
    const checkReady = () => {
      const ready = Boolean(
        videoRef.current && videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0
      );
      setVideoReady(ready);
      return ready;
    };
    if (checkReady()) return;
    const timer = window.setInterval(() => {
      if (checkReady()) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [videoRef]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("form, button, input")) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setStartPt({ x, y });
    setBox({ x, y, w: 0, h: 0 });
    setDrawing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawing || !startPt) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setBox({
      x: Math.min(startPt.x, curX),
      y: Math.min(startPt.y, curY),
      w: Math.abs(curX - startPt.x),
      h: Math.abs(curY - startPt.y),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawing) return;
    setDrawing(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const computeVideoNormalizedCrop = (): NormalizedCropRect | null => {
    if (!box || box.w < 12 || box.h < 12) return null;
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container || !video || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }

    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    // Account for object-contain letterboxing inside the stage
    const scale = Math.min(cw / vw, ch / vh);
    const renderedW = vw * scale;
    const renderedH = vh * scale;
    const offsetX = (cw - renderedW) / 2;
    const offsetY = (ch - renderedH) / 2;

    const left = Math.max(0, (box.x - offsetX) / renderedW);
    const top = Math.max(0, (box.y - offsetY) / renderedH);
    const right = Math.min(1, (box.x + box.w - offsetX) / renderedW);
    const bottom = Math.min(1, (box.y + box.h - offsetY) / renderedH);

    if (right <= left || bottom <= top) return null;
    return {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const crop = computeVideoNormalizedCrop();
    if (!crop) return;
    onConfirmRegion(
      crop,
      promptText.trim() || "Analyze this snipped region of my screen."
    );
  };

  const hasSelection = Boolean(box && box.w >= 16 && box.h >= 16);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="absolute inset-0 z-50 cursor-crosshair bg-black/45 select-none"
    >
      {/* Top Instruction Bar */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 px-3.5 py-2 rounded-lg bg-[#0B0F17]/95 border border-white/15 text-xs text-slate-200 shadow-lg pointer-events-auto">
        <Crop className="w-3.5 h-3.5 text-emerald-400" />
        <span>Drag over any area of your shared screen to snip and inspect</span>
        <button
          type="button"
          onClick={onCancel}
          className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-100"
          aria-label="Cancel snipping"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Drawn Selection Rectangle */}
      {box && box.w > 2 && box.h > 2 && (
        <div
          style={{
            left: `${box.x}px`,
            top: `${box.y}px`,
            width: `${box.w}px`,
            height: `${box.h}px`,
          }}
          className="absolute border-2 border-emerald-400 bg-emerald-400/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] pointer-events-none"
        >
          <span className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-emerald-500 text-[#021409] font-mono text-[10px] font-semibold tabular-nums">
            {Math.round(box.w)} × {Math.round(box.h)}
          </span>
        </div>
      )}

      {/* Ask Bar when region is drawn */}
      {!drawing && hasSelection && box && (
        <form
          onSubmit={handleSubmit}
          style={{
            left: `${Math.max(12, Math.min(box.x, Math.max(12, (containerRef.current?.clientWidth || 600) - 342)))}px`,
            top: `${Math.max(52, Math.min(box.y + box.h + 10, Math.max(52, (containerRef.current?.clientHeight || 480) - 56)))}px`,
          }}
          className="absolute w-[330px] max-w-[calc(100%-24px)] flex items-center gap-1.5 p-1.5 rounded-lg bg-[#0B0F17] border border-emerald-400/40 shadow-2xl pointer-events-auto"
        >
          <input
            type="text"
            autoFocus
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            placeholder={videoReady ? "Ask about this region..." : "Waiting for screen frame..."}
            className="flex-1 bg-transparent px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!videoReady}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500 text-[#021409] text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            Inspect
          </button>
        </form>
      )}
    </div>
  );
}
