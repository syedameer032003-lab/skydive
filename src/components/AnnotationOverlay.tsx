import { ArrowUpLeft, X } from "lucide-react";
import type { ScreenAnnotation } from "../types/skydive";

interface AnnotationOverlayProps {
  annotations: ScreenAnnotation[];
  onRemoveAnnotation: (id: string) => void;
  onClearAnnotations: () => void;
}

const COLOR_STYLES: Record<
  NonNullable<ScreenAnnotation["color"]>,
  { border: string; bg: string; badge: string; text: string; hex: string }
> = {
  sky: {
    border: "border-sky-400",
    bg: "bg-sky-400/10",
    badge: "bg-sky-500 text-slate-950",
    text: "text-sky-300",
    hex: "#38bdf8",
  },
  amber: {
    border: "border-amber-400",
    bg: "bg-amber-400/10",
    badge: "bg-amber-400 text-slate-950",
    text: "text-amber-300",
    hex: "#fbbf24",
  },
  emerald: {
    border: "border-emerald-400",
    bg: "bg-emerald-400/10",
    badge: "bg-emerald-400 text-slate-950",
    text: "text-emerald-300",
    hex: "#34d399",
  },
  rose: {
    border: "border-rose-400",
    bg: "bg-rose-400/10",
    badge: "bg-rose-500 text-white",
    text: "text-rose-300",
    hex: "#fb7185",
  },
};

function buildFreehandSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length < 2) return "";
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export function AnnotationOverlay({
  annotations,
  onRemoveAnnotation,
  onClearAnnotations,
}: AnnotationOverlayProps) {
  const hasNativeOverlay =
    typeof window !== "undefined" &&
    Boolean(window.skydiveDesktop?.setDesktopAnnotations);
  if (annotations.length === 0 || hasNativeOverlay) return null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Clear Annotations Control */}
      <div className="fixed top-3 right-3 pointer-events-auto">
        <button
          type="button"
          onClick={onClearAnnotations}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B0F17]/90 border border-white/15 text-slate-200 hover:bg-white/15 shadow-lg transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          Clear Pointers ({annotations.length})
        </button>
      </div>

      {/* Freehand vector layer */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="fixed inset-0 w-full h-full pointer-events-none"
      >
        {annotations
          .filter((a) => a.shape === "freehand" && Array.isArray(a.points) && a.points.length >= 2)
          .map((ann) => {
            const palette = COLOR_STYLES[ann.color || "sky"];
            return (
              <path
                key={ann.id}
                d={buildFreehandSvgPath(ann.points!)}
                fill="none"
                stroke={palette.hex}
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
      </svg>

      {annotations.map((ann, idx) => {
        const palette = COLOR_STYLES[ann.color || "sky"];
        const leftPct = Math.max(1, Math.min(92, ann.x / 10));
        const topPct = Math.max(1, Math.min(90, ann.y / 10));
        const widthPct = Math.max(4, Math.min(85, ann.width / 10));
        const heightPct = Math.max(4, Math.min(85, ann.height / 10));

        if (ann.shape === "freehand") {
          const anchor = ann.points?.[0] || { x: ann.x, y: ann.y };
          return (
            <div
              key={ann.id}
              style={{
                left: `${Math.max(1, Math.min(90, anchor.x / 10))}%`,
                top: `${Math.max(1, Math.min(90, anchor.y / 10))}%`,
              }}
              className={`fixed -translate-y-7 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold pointer-events-auto shadow-md ${palette.badge}`}
            >
              <span>{ann.label}</span>
              <button
                type="button"
                onClick={() => onRemoveAnnotation(ann.id)}
                className="opacity-75 hover:opacity-100"
                aria-label="Remove drawing"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        }

        if (ann.shape === "pin") {
          return (
            <div
              key={ann.id}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="fixed -translate-x-3 -translate-y-3 flex items-center gap-1.5 pointer-events-auto"
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-xs font-extrabold shadow-lg ${palette.badge}`}
              >
                {ann.stepNumber ?? idx + 1}
              </span>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#020c06]/90 border border-white/15 text-[11px] font-semibold text-slate-100 shadow-lg">
                <span>{ann.label}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAnnotation(ann.id)}
                  className="opacity-70 hover:opacity-100"
                  aria-label="Remove pin"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        }

        if (ann.shape === "callout") {
          return (
            <div
              key={ann.id}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="fixed -translate-y-1/2 flex items-center gap-1.5 pointer-events-auto"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 shadow"
                style={{ backgroundColor: palette.hex }}
              />
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#020c06]/90 text-[11px] font-semibold text-slate-100 shadow-lg border"
                style={{ borderColor: palette.hex }}
              >
                <span>{ann.label}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAnnotation(ann.id)}
                  className="opacity-70 hover:opacity-100"
                  aria-label="Remove callout"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        }

        if (ann.shape === "arrow") {
          return (
            <div
              key={ann.id}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="fixed pointer-events-auto flex items-start gap-1.5"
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
            className={`fixed border-2 ${palette.border} ${palette.bg} ${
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
