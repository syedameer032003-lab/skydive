import React, { useEffect, useRef } from "react";

interface DottedMatrixVisualizerProps {
  level: number; // 0..1 live mic energy fallback
  bandsRef?: React.RefObject<number[]>; // real multi-band FFT (0..1 per col)
  active: boolean; // voice session connected & unmuted
  muted?: boolean;
  phase?: "idle" | "thinking" | "awaiting_approval" | "running" | "speaking";
  glow?: number; // 0..1.8 phosphor glow multiplier
  cols?: number;
  rows?: number;
  paused?: boolean;
  className?: string;
  onPulse?: () => void;
}

export function DottedMatrixVisualizer({
  level,
  bandsRef,
  active,
  muted = false,
  phase = "idle",
  glow = 1.0,
  cols = 14,
  rows = 6,
  paused = false,
  className = "",
  onPulse,
}: DottedMatrixVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    level,
    bandsRef,
    active,
    muted,
    phase,
    glow,
    paused,
    pointerX: -1, // 0..1 normalized
    pointerY: -1,
    pointerActive: false,
    ripples: [] as Array<{ x: number; y: number; age: number; maxAge: number }>,
    colHeights: new Array(Math.max(4, cols)).fill(0.1),
    peakHeights: new Array(Math.max(4, cols)).fill(0.1),
  });

  useEffect(() => {
    stateRef.current.level = level;
    stateRef.current.bandsRef = bandsRef;
    stateRef.current.active = active;
    stateRef.current.muted = muted;
    stateRef.current.phase = phase;
    stateRef.current.glow = glow;
    stateRef.current.paused = paused;
  }, [active, bandsRef, glow, level, muted, paused, phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (stateRef.current.colHeights.length !== cols) {
      stateRef.current.colHeights = new Array(cols).fill(0.12);
      stateRef.current.peakHeights = new Array(cols).fill(0.12);
    }

    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastTime = performance.now();
    let t = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(24, Math.floor(rect.width));
      height = Math.max(14, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = (dt: number) => {
      const st = stateRef.current;
      t += dt;
      ctx.clearRect(0, 0, width, height);

      const glowScale = Math.max(0.1, Math.min(2.0, st.glow));
      const padX = 2;
      const padY = 2;
      const usableW = Math.max(1, width - padX * 2);
      const usableH = Math.max(1, height - padY * 2);
      const cellW = usableW / cols;
      const cellH = usableH / rows;
      const dotR = Math.max(1.05, Math.min(cellW, cellH) * 0.34);

      const isApproval = st.phase === "awaiting_approval";
      const isMutedLive = st.active && st.muted;
      const isLive = st.active && !st.muted;
      const isBusy = st.phase === "running" || st.phase === "thinking";
      const isSpeaking = st.phase === "speaking";

      // Update ripples
      for (let r = st.ripples.length - 1; r >= 0; r--) {
        st.ripples[r].age += dt;
        if (st.ripples[r].age >= st.ripples[r].maxAge) {
          st.ripples.splice(r, 1);
        }
      }

      // Inspect real FFT spectrum if provided
      const liveBands = st.bandsRef?.current;
      let fftPeak = 0;
      if (liveBands && liveBands.length > 0 && (isLive || isSpeaking)) {
        for (let b = 0; b < liveBands.length; b++) {
          if (liveBands[b] > fftPeak) fftPeak = liveBands[b];
        }
      }
      const useRealFft = Boolean(liveBands && liveBands.length > 0 && fftPeak > 0.02);

      // Compute realistic target envelope per column
      for (let c = 0; c < cols; c++) {
        const nx = c / Math.max(1, cols - 1);
        const centerDist = Math.abs(nx - 0.5) * 2; // 0 center, 1 edges
        const bell = Math.max(0.28, 1 - centerDist * centerDist * 0.68);

        let target = 0.08;
        if (prefersReduced) {
          if (useRealFft && liveBands) {
            const bi = Math.min(liveBands.length - 1, Math.floor((c / cols) * liveBands.length));
            target = Math.max(0.14, Math.min(1, liveBands[bi]));
          } else {
            target = isLive ? Math.max(0.2, st.level * bell) : 0.16 * bell;
          }
        } else if (useRealFft && liveBands) {
          const bi = Math.min(liveBands.length - 1, Math.floor((c / cols) * liveBands.length));
          const neighborL = liveBands[Math.max(0, bi - 1)] ?? liveBands[bi];
          const neighborR = liveBands[Math.min(liveBands.length - 1, bi + 1)] ?? liveBands[bi];
          const blended = liveBands[bi] * 0.72 + (neighborL + neighborR) * 0.14;
          const floor = isSpeaking ? 0.14 : 0.1;
          target = Math.max(floor, Math.min(1, blended * 1.18 + floor * 0.25));
        } else if (isLive) {
          const harmonic =
            0.55 +
            0.28 * Math.sin(t * 14 + c * 0.92) +
            0.17 * Math.sin(t * 23.5 - c * 1.65);
          const floor = 0.12 + 0.08 * Math.sin(t * 4.2 + c * 0.55);
          target = Math.max(floor, Math.min(1, st.level * 1.45 * bell * harmonic + floor * 0.4));
        } else if (isSpeaking) {
          target =
            0.22 +
            0.66 *
              bell *
              (0.55 + 0.45 * Math.abs(Math.sin(t * 9.5 + c * 0.72))) *
              (0.75 + 0.25 * Math.sin(t * 4.1 - c * 0.4));
        } else if (isApproval) {
          target = 0.2 + 0.52 * (0.5 + 0.5 * Math.sin(t * 6.5 - Math.abs(nx - 0.5) * 6));
        } else if (isBusy) {
          const scanPos = (t * 1.4) % 1;
          const scanDist = Math.abs(nx - scanPos);
          const wrapDist = Math.min(scanDist, 1 - scanDist);
          target = 0.12 + Math.max(0, 1 - wrapDist * 4.8) * 0.78;
        } else if (isMutedLive) {
          target = 0.1 + 0.05 * Math.sin(t * 2.5 + c * 0.6);
        } else {
          // Subtle living phosphor idle breath
          target = 0.08 + 0.12 * bell * (0.5 + 0.5 * Math.sin(t * 2.4 + c * 0.55));
        }

        // Pointer magnetic lift (interactive!)
        if (st.pointerActive && st.pointerX >= 0) {
          const pd = Math.abs(nx - st.pointerX);
          if (pd < 0.28) {
            const lift = Math.pow(1 - pd / 0.28, 1.8) * (0.55 + (1 - Math.max(0, st.pointerY)) * 0.4);
            target = Math.max(target, Math.min(1, lift));
          }
        }

        // Click shockwave ripples
        for (const rp of st.ripples) {
          const progress = rp.age / rp.maxAge;
          const waveRadius = progress * 1.15;
          const dist = Math.abs(nx - rp.x);
          const band = Math.max(0, 1 - Math.abs(dist - waveRadius) / 0.22);
          target = Math.max(target, band * (1 - progress) * 1.0);
        }

        // Fast attack, smooth physical release
        const prev = st.colHeights[c];
        const rate = target > prev ? 22 : 8.5;
        st.colHeights[c] = prev + (target - prev) * Math.min(1, dt * rate);

        // Peak-hold gravity dot
        if (st.colHeights[c] >= st.peakHeights[c]) {
          st.peakHeights[c] = st.colHeights[c];
        } else {
          st.peakHeights[c] = Math.max(st.colHeights[c], st.peakHeights[c] - dt * 0.55);
        }
      }

      // Draw every LED cell in the matrix
      for (let c = 0; c < cols; c++) {
        const cx = padX + c * cellW + cellW * 0.5;
        const val = st.colHeights[c];
        const peakRow = Math.min(rows - 1, Math.floor(st.peakHeights[c] * rows));
        const litRows = val * rows;

        for (let r = 0; r < rows; r++) {
          // Row 0 is bottom, rows-1 is top
          const cy = padY + (rows - 1 - r) * cellH + cellH * 0.5;
          const rowFrac = r / Math.max(1, rows - 1);
          const isLit = r < litRows;
          const isPartial = !isLit && r < litRows + 0.55 && val > 0.06;
          const isPeak = r === peakRow && st.peakHeights[c] > 0.22;

          let fill = "rgba(16, 185, 129, 0.12)";
          let shadowBlur = 0;
          let shadowColor = "transparent";

          if (isMutedLive) {
            fill = isLit || isPeak ? "rgba(251, 113, 133, 0.58)" : "rgba(136, 19, 55, 0.18)";
          } else if (isApproval) {
            if (isLit) {
              fill = rowFrac > 0.72 ? "rgba(254, 243, 199, 0.96)" : "rgba(251, 191, 36, 0.85)";
              shadowBlur = 4 * glowScale;
              shadowColor = "rgba(251, 191, 36, 0.7)";
            } else if (isPeak) {
              fill = "rgba(254, 243, 199, 0.82)";
            } else {
              fill = "rgba(251, 191, 36, 0.11)";
            }
          } else if (isLit) {
            const energy = Math.min(1, 0.58 + rowFrac * 0.42);
            if (rowFrac > 0.8) {
              fill = `rgba(226, 255, 240, ${energy.toFixed(2)})`;
              shadowBlur = 6.5 * glowScale;
              shadowColor = "rgba(110, 255, 180, 0.95)";
            } else if (rowFrac > 0.48) {
              fill = `rgba(52, 255, 152, ${energy.toFixed(2)})`;
              shadowBlur = 4.2 * glowScale;
              shadowColor = "rgba(34, 245, 130, 0.75)";
            } else {
              fill = `rgba(16, 210, 110, ${(0.45 + rowFrac * 0.4).toFixed(2)})`;
              shadowBlur = 2.4 * glowScale;
              shadowColor = "rgba(16, 185, 129, 0.55)";
            }
          } else if (isPeak) {
            fill = `rgba(214, 255, 234, ${(0.72 + Math.min(0.26, glowScale * 0.16)).toFixed(2)})`;
            shadowBlur = 5.5 * glowScale;
            shadowColor = "rgba(52, 255, 152, 0.85)";
          } else if (isPartial) {
            fill = "rgba(34, 245, 130, 0.32)";
          } else {
            fill = "rgba(16, 185, 129, 0.13)";
          }

          ctx.shadowBlur = shadowBlur;
          ctx.shadowColor = shadowColor;
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.arc(cx, cy, isPeak ? dotR * 1.06 : dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
    };

    const tick = (now: number) => {
      if (stateRef.current.paused || document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;
      draw(dt);
      rafId = window.requestAnimationFrame(tick);
    };
    if (paused) {
      draw(0.016);
    } else {
      rafId = window.requestAnimationFrame(tick);
    }

    const onVisibility = () => {
      if (stateRef.current.paused) return;
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
    };
  }, [cols, paused, rows]);

  const updatePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    stateRef.current.pointerX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    stateRef.current.pointerY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    stateRef.current.pointerActive = true;
  };

  const handleClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    updatePointer(e);
    stateRef.current.ripples.push({
      x: stateRef.current.pointerX,
      y: stateRef.current.pointerY,
      age: 0,
      maxAge: 0.72,
    });
    onPulse?.();
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={
        active && !muted
          ? "Interactive dotted-matrix sound visualizer (live)"
          : muted
          ? "Interactive dotted-matrix sound visualizer (muted)"
          : "Interactive dotted-matrix sound visualizer (idle)"
      }
      title="Move or click to ripple the phosphor audio matrix"
      onPointerEnter={updatePointer}
      onPointerMove={updatePointer}
      onPointerLeave={() => {
        stateRef.current.pointerActive = false;
      }}
      onPointerDown={handleClick}
      className={`cursor-pointer select-none ${className}`}
    />
  );
}
