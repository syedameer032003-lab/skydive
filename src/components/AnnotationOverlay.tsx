import React from "react";
import { ArrowUpLeft, X } from "lucide-react";
import type { ScreenAnnotation } from "../types/skydive";

interface AnnotationOverlayProps {
  annotations: ScreenAnnotation[];
  onRemoveAnnotation: (id: string) => void;
  onClearAnnotations: () => void;
}

const COLOR_STYLES: Record<
  NonNullable<ScreenAnnotation["color"]>,
  { border: string; bg: string; badge: string; text: string }
> = {
  sky: {
    border: "border-sky-400",
    bg: "bg-sky-400/10",
    badge: "bg-sky-500 text-slate-950",
    text: "text-sky-300",
  },
  amber: {
    border: "border-amber-400",
    bg: "bg-amber-400/10",
    badge: "bg-amber-400 text-slate-950",
    text: "text-amber-300",
  },
  emerald: {
    border: "border-emerald-400",
    bg: "bg-emerald-400/10",
    badge: "bg-emerald-400 text-slate-950",
    text: "text-emerald-300",
  },
  rose: {
    border: "border-rose-400",
    bg: "bg-rose-400/10",
    badge: "bg-rose-500 text-white",
    text: "text-rose-300",
  },
};

export function AnnotationOverlay({
  annotations,
  onRemoveAnnotation,
  onClearAnnotations,
}: AnnotationOverlayProps) {
  if (annotations.length === 0) return null;

  return (
    <div className="absolute inset-0 z-20 pointer-events-none">
      {/* Clear Annotations Control */}
      <div className="absolute top-3 right-3 pointer-events-auto">
        <button
          type="button"
          onClick={onClearAnnotations}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B0F17]/90 border border-white/15 text-slate-200 hover:bg-white/15 shadow-lg transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          Clear Pointers ({annotations.length})
        </button>
      </div>

      {annotations.map((ann) => {
        const palette = COLOR_STYLES[ann.color || "sky"];
        const leftPct = Math.max(1, Math.min(92, ann.x / 10));
        const topPct = Math.max(1, Math.min(90, ann.y / 10));
        const widthPct = Math.max(4, Math.min(85, ann.width / 10));
        const heightPct = Math.max(4, Math.min(85, ann.height / 10));

        if (ann.shape === "arrow") {
          return (
            <div
              key={ann.id}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="absolute pointer-events-auto flex items-start gap-1.5"
            >
              <ArrowUpLeft className={`w-6 h-6 shrink-0 drop-shadow ${palette.text}`} />
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold shadow-lg ${palette.badge}`}
              >
                <span>{ann.label}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAnnotation(ann.id)}
                  className="opacity-75 hover:opacity-100"
                  aria-label="Remove pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        }

        return (
          <div
            key={ann.id}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
            }}
            className={`absolute border-2 ${palette.border} ${palette.bg} ${
              ann.shape === "circle" ? "rounded-full" : "rounded-lg"
            } shadow-[0_0_0_1px_rgba(0,0,0,0.4)]`}
          >
            <div
              className={`absolute -top-7 left-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap shadow-md pointer-events-auto ${palette.badge}`}
            >
              <span>{ann.label}</span>
              <button
                type="button"
                onClick={() => onRemoveAnnotation(ann.id)}
                className="opacity-75 hover:opacity-100"
                aria-label="Dismiss annotation"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
