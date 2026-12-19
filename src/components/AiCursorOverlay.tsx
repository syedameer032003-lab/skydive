import React, { useEffect, useRef, useState } from "react";
import type { AiCursorAccent, AiCursorEvent, AiCursorStyle } from "../types/skydive";

export const AI_CURSOR_ACCENTS: Record<
  AiCursorAccent,
  { label: string; primary: string; glow: string; rgb: string; textClass: string; swatchClass: string }
> = {
  cyan: {
    label: "Electric Cyan",
    primary: "#22d3ee",
    glow: "rgba(34, 211, 238, 0.72)",
    rgb: "34, 211, 238",
    textClass: "text-cyan-300",
    swatchClass: "bg-cyan-400",
  },
  amber: {
    label: "Solar Amber",
    primary: "#fbbf24",
    glow: "rgba(251, 191, 36, 0.72)",
    rgb: "251, 191, 36",
    textClass: "text-amber-300",
    swatchClass: "bg-amber-400",
  },
  emerald: {
    label: "Hyper Emerald",
    primary: "#34d399",
    glow: "rgba(52, 211, 153, 0.72)",
    rgb: "52, 211, 153",
    textClass: "text-emerald-300",
    swatchClass: "bg-emerald-400",
  },
  violet: {
    label: "Arc Violet",
    primary: "#a78bfa",
    glow: "rgba(167, 139, 250, 0.72)",
    rgb: "167, 139, 250",
    textClass: "text-violet-300",
    swatchClass: "bg-violet-400",
  },
};

export const AI_CURSOR_STYLES: Array<{
  id: AiCursorStyle;
  name: string;
  description: string;
}> = [
  {
    id: "orbital",
    name: "Orbital Reticle",
    description: "Counter-rotating segmented arcs with diamond lock-on core.",
  },
  {
    id: "plasma",
    name: "Plasma Arrow",
    description: "Chamfered holographic vector pointer with luminous slipstream edge.",
  },
  {
    id: "beacon",
    name: "Beacon Pulse",
    description: "Concentric radar rings with precision crosshair ticks.",
  },
  {
    id: "prism",
    name: "Diamond Prism",
    description: "Twin rotating geometric diamonds with pinpoint targeting core.",
  },
];

interface CursorGlyphProps {
  style: AiCursorStyle;
  accent: AiCursorAccent;
  size?: number;
}

export const CursorGlyph: React.FC<CursorGlyphProps> = ({
  style,
  accent,
  size = 52,
}) => {
  const palette = AI_CURSOR_ACCENTS[accent] || AI_CURSOR_ACCENTS.cyan;
  const color = palette.primary;

  if (style === "plasma") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 56 56"
        fill="none"
        style={{ filter: `drop-shadow(0 0 8px ${palette.glow})` }}
      >
        <path
          d="M10 8L46 24L30 30L24 46L10 8Z"
          fill="rgba(4, 12, 24, 0.78)"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M15 13L38 23.5L27 27.5L23.5 38L15 13Z"
          fill={color}
          fillOpacity="0.28"
        />
        <circle cx="10" cy="8" r="3" fill="#ffffff" />
      </svg>
    );
  }

  if (style === "beacon") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 56 56"
        fill="none"
        style={{ filter: `drop-shadow(0 0 8px ${palette.glow})` }}
      >
        <circle cx="28" cy="28" r="21" stroke={color} strokeOpacity="0.35" strokeWidth="1.4" />
        <circle
          cx="28"
          cy="28"
          r="14"
          stroke={color}
          strokeWidth="2"
          strokeDasharray="10 6"
          className="hud-cursor-spin"
        />
        <line x1="28" y1="3" x2="28" y2="12" stroke={color} strokeWidth="2" />
        <line x1="28" y1="44" x2="28" y2="53" stroke={color} strokeWidth="2" />
        <line x1="3" y1="28" x2="12" y2="28" stroke={color} strokeWidth="2" />
        <line x1="44" y1="28" x2="53" y2="28" stroke={color} strokeWidth="2" />
        <circle cx="28" cy="28" r="3.2" fill="#ffffff" />
      </svg>
    );
  }

  if (style === "prism") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 56 56"
        fill="none"
        style={{ filter: `drop-shadow(0 0 8px ${palette.glow})` }}
      >
        <g className="hud-cursor-spin">
          <rect
            x="14"
            y="14"
            width="28"
            height="28"
            rx="3"
            transform="rotate(45 28 28)"
            stroke={color}
            strokeWidth="1.8"
            fill="rgba(4, 12, 24, 0.35)"
          />
        </g>
        <g className="hud-cursor-spin-reverse">
          <rect
            x="19"
            y="19"
            width="18"
            height="18"
            rx="2"
            stroke="#e0f2fe"
            strokeOpacity="0.85"
            strokeWidth="1.4"
          />
        </g>
        <circle cx="28" cy="28" r="3" fill="#ffffff" />
      </svg>
    );
  }

  // Default: Orbital Reticle
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 56 56"
      fill="none"
      style={{ filter: `drop-shadow(0 0 9px ${palette.glow})` }}
    >
      <circle
        cx="28"
        cy="28"
        r="21"
        stroke={color}
        strokeWidth="1.8"
        strokeDasharray="18 9 6 9"
        className="hud-cursor-spin"
      />
      <circle
        cx="28"
        cy="28"
        r="13"
        stroke="#e0f2fe"
        strokeOpacity="0.7"
        strokeWidth="1.3"
        strokeDasharray="10 12"
        className="hud-cursor-spin-reverse"
      />
      <path d="M28 22L34 28L28 34L22 28Z" fill={color} fillOpacity="0.35" stroke="#ffffff" strokeWidth="1.4" />
      <circle cx="28" cy="28" r="2.4" fill="#ffffff" />
    </svg>
  );
};

interface RippleItem {
  id: number;
  x: number;
  y: number;
}

interface AiCursorOverlayProps {
  enabled: boolean;
  style: AiCursorStyle;
  accent: AiCursorAccent;
  demoTriggerCount: number;
}

export const AiCursorOverlay: React.FC<AiCursorOverlayProps> = ({
  enabled,
  style,
  accent,
  demoTriggerCount,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailRef = useRef<Array<{ x: number; y: number; life: number }>>([]);
  const posRef = useRef({ x: 0, y: 0, active: false });
  const [cursorState, setCursorState] = useState<{
    active: boolean;
    x: number;
    y: number;
    action: string;
    style: AiCursorStyle;
    accent: AiCursorAccent;
  }>({
    active: false,
    x: 0,
    y: 0,
    action: "",
    style,
    accent,
  });
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const hideTimerRef = useRef<number | null>(null);
  const rippleTimersRef = useRef<Set<number>>(new Set());
  const kickRenderRef = useRef<(() => void) | null>(null);
  const rippleSeqRef = useRef(0);
  const activeAccent = AI_CURSOR_ACCENTS[cursorState.accent] || AI_CURSOR_ACCENTS[accent];

  useEffect(() => {
    const timers = rippleTimersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const spawnRipple = (x: number, y: number) => {
    const id = ++rippleSeqRef.current;
    setRipples((prev) => [...prev.slice(-4), { id, x, y }]);
    const tId = window.setTimeout(() => {
      rippleTimersRef.current.delete(tId);
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 620);
    rippleTimersRef.current.add(tId);
  };

  // Subscribe to live Electron AI cursor telemetry
  useEffect(() => {
    if (!enabled || !window.skydiveDesktop?.onAiCursorEvent) return;
    const unsub = window.skydiveDesktop.onAiCursorEvent((ev: AiCursorEvent) => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (!ev.active) {
        posRef.current.active = false;
        setCursorState((prev) => ({ ...prev, active: false }));
        return;
      }
      posRef.current = { x: ev.x, y: ev.y, active: true };
      trailRef.current.unshift({ x: ev.x, y: ev.y, life: 1 });
      if (trailRef.current.length > 26) trailRef.current.pop();
      kickRenderRef.current?.();
      setCursorState({
        active: true,
        x: ev.x,
        y: ev.y,
        action: ev.action || "CONTROL",
        style: ev.style || style,
        accent: ev.accent || accent,
      });
      if (ev.clicked) spawnRipple(ev.x, ev.y);
      hideTimerRef.current = window.setTimeout(() => {
        posRef.current.active = false;
        setCursorState((prev) => ({ ...prev, active: false }));
      }, 1500);
    });
    return () => {
      unsub();
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [accent, enabled, style]);

  // Built-in interactive Demo / Preview glide (works live right inside browser preview!)
  useEffect(() => {
    if (demoTriggerCount <= 0) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const waypoints = [
      { x: w * 0.25, y: h * 0.34, label: "MOVE", click: false },
      { x: w * 0.68, y: h * 0.32, label: "LOCK", click: true },
      { x: w * 0.56, y: h * 0.66, label: "CLICK", click: true },
      { x: w * 0.32, y: h * 0.6, label: "DRAG", click: true },
      { x: w * 0.5, y: h * 0.45, label: "READY", click: true },
    ];

    let cancelled = false;
    let wpIdx = 0;
    let curX = w * 0.5;
    let curY = h * 0.5;
    let stepStart = performance.now();
    const legMs = 680;
    let rafId = 0;
    let endTimerId: number | null = null;

    const tick = (now: number) => {
      if (cancelled) return;
      const target = waypoints[wpIdx];
      const t = Math.min(1, (now - stepStart) / legMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const nx = curX + (target.x - curX) * eased;
      const ny = curY + (target.y - curY) * eased;

      posRef.current = { x: nx, y: ny, active: true };
      trailRef.current.unshift({ x: nx, y: ny, life: 1 });
      if (trailRef.current.length > 28) trailRef.current.pop();
      kickRenderRef.current?.();
      setCursorState({
        active: true,
        x: nx,
        y: ny,
        action: target.label,
        style,
        accent,
      });

      if (t >= 1) {
        if (target.click) spawnRipple(target.x, target.y);
        curX = target.x;
        curY = target.y;
        wpIdx++;
        if (wpIdx >= waypoints.length) {
          endTimerId = window.setTimeout(() => {
            if (!cancelled) {
              posRef.current.active = false;
              setCursorState((prev) => ({ ...prev, active: false }));
            }
          }, 550);
          return;
        }
        stepStart = now + 120;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (endTimerId !== null) window.clearTimeout(endTimerId);
    };
  }, [accent, demoTriggerCount, style]);

  // Canvas ribbon trail animation loop (sleeps cleanly when trail is empty)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    const rgb = (AI_CURSOR_ACCENTS[accent] || AI_CURSOR_ACCENTS.cyan).rgb;
    const render = () => {
      raf = 0;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const pts = trailRef.current;
      for (let i = pts.length - 1; i >= 0; i--) {
        pts[i].life -= 0.042;
        if (pts[i].life <= 0) pts.splice(i, 1);
      }
      if (pts.length > 1) {
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i];
          const p1 = pts[i + 1];
          const alpha = Math.max(0, Math.min(0.68, p0.life * (1 - i / pts.length) * 0.75));
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, (1 - i / pts.length) * 5.2);
          ctx.lineCap = "round";
          ctx.shadowBlur = 12;
          ctx.shadowColor = `rgba(${rgb}, 0.7)`;
          ctx.stroke();
        }
      }
      if (pts.length > 0 || posRef.current.active) {
        raf = window.requestAnimationFrame(render);
      }
    };
    const kick = () => {
      if (!raf) raf = window.requestAnimationFrame(render);
    };
    kickRenderRef.current = kick;
    if (trailRef.current.length > 0 || posRef.current.active) {
      kick();
    }

    return () => {
      kickRenderRef.current = null;
      window.removeEventListener("resize", resize);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [accent]);

  const hotspotOffset = cursorState.style === "plasma" ? { ox: -10, oy: -8 } : { ox: -28, oy: -28 };

  return (
    <div
      className="fixed inset-0 z-[9999] pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Click shockwave ripples */}
      {ripples.map((r) => (
        <div
          key={r.id}
          style={{
            left: r.x - 24,
            top: r.y - 24,
            borderColor: activeAccent.primary,
            boxShadow: `0 0 18px ${activeAccent.glow}`,
          }}
          className="fixed w-12 h-12 rounded-full border-2 hud-cursor-ripple"
        />
      ))}

      {/* Active unique autonomous cursor reticle */}
      {cursorState.active && (
        <div
          style={{
            transform: `translate3d(${cursorState.x + hotspotOffset.ox}px, ${
              cursorState.y + hotspotOffset.oy
            }px, 0)`,
            willChange: "transform",
          }}
          className="fixed top-0 left-0 flex items-start gap-1.5"
        >
          <CursorGlyph style={cursorState.style} accent={cursorState.accent} size={56} />
          <div
            style={{
              borderColor: `rgba(${activeAccent.rgb}, 0.45)`,
              boxShadow: `0 0 14px rgba(${activeAccent.rgb}, 0.25)`,
            }}
            className="mt-1 px-2 py-0.5 rounded bg-[#030712]/90 border text-[10px] font-mono tracking-wider text-slate-100 whitespace-nowrap"
          >
            <span className={activeAccent.textClass}>{cursorState.action}</span>
            <span className="text-slate-500 mx-1">·</span>
            <span className="tabular-nums text-slate-300">
              {Math.round(cursorState.x)},{Math.round(cursorState.y)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
