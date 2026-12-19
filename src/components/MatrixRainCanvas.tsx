import { useEffect, useRef } from "react";

interface MatrixRainCanvasProps {
  variant?: "stage" | "overlay" | "preview";
  density?: number; // 0.25 .. 1.8
  glow?: number; // 0 .. 1.8
  energyBoost?: number; // 0 .. 1 live speech/command boost
  paused?: boolean; // throttle/stop rAF when hidden or behind prefs
  className?: string;
}

const GLYPHS =
  "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEFZ<>:=*+-¦|";

interface Stream {
  x: number;
  headY: number;
  speed: number;
  length: number;
  fontSize: number;
  depth: number; // 0 = distant whisper, 1 = mid, 2 = near hero
  chars: string[];
  mutateTimer: number;
  vanishFlash: number;
  waitFrames: number;
  phase: number;
  hero: boolean;
}

interface MistSpark {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

function randomGlyph(): string {
  return GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
}

export function MatrixRainCanvas({
  variant = "overlay",
  density = 1.0,
  glow = 1.0,
  energyBoost = 0,
  paused = false,
  className = "",
}: MatrixRainCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glowRef = useRef(glow);
  const densityRef = useRef(density);
  const energyRef = useRef(energyBoost);
  const pausedRef = useRef(paused);

  useEffect(() => {
    glowRef.current = Math.max(0, Math.min(2, glow));
  }, [glow]);

  useEffect(() => {
    densityRef.current = Math.max(0.2, Math.min(2, density));
  }, [density]);

  useEffect(() => {
    energyRef.current = Math.max(0, Math.min(1, energyBoost));
  }, [energyBoost]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const isStage = variant === "stage";
    const isPreview = variant === "preview";
    let width = 0;
    let height = 0;
    let streams: Stream[] = [];
    let sparks: MistSpark[] = [];
    let rafId = 0;
    let lastTime = 0;
    let timeSec = 0;
    const clampedDensity = Math.max(0.25, Math.min(1.8, density));

    const makeStream = (x: number, scatterY: boolean): Stream => {
      const r = Math.random();
      const depth = r < 0.34 ? 0 : r < 0.78 ? 1 : 2;
      const baseSize = isStage
        ? [10, 13, 15][depth]
        : isPreview
        ? [9, 11, 13][depth]
        : [8, 10, 12][depth];
      const length = isStage
        ? 8 + Math.floor(Math.random() * (depth === 2 ? 16 : 12))
        : isPreview
        ? 5 + Math.floor(Math.random() * 8)
        : 6 + Math.floor(Math.random() * (depth === 2 ? 12 : 8));
      const chars = Array.from({ length }, () => randomGlyph());
      const speedBase = isStage ? [26, 48, 76][depth] : [24, 42, 66][depth];
      const speed = speedBase * (0.78 + Math.random() * 0.52);
      const maxSpan = Math.max(80, height);
      const headY = scatterY
        ? Math.random() * (maxSpan * 1.15) - length * baseSize * 0.45
        : -Math.random() * (baseSize * 9) - baseSize;

      return {
        x,
        headY,
        speed,
        length,
        fontSize: baseSize,
        depth,
        chars,
        mutateTimer: 0.08 + Math.random() * 0.25,
        vanishFlash: 0,
        waitFrames: scatterY ? 0 : Math.floor(Math.random() * 20),
        phase: Math.random() * Math.PI * 2,
        hero: depth === 2 && Math.random() < 0.58,
      };
    };

    const initGrid = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const baseSpacing = isStage ? 18 : isPreview ? 14 : 13;
      const spacing = Math.max(7.5, baseSpacing / clampedDensity);
      const count = Math.max(4, Math.ceil(width / spacing));
      streams = [];
      sparks = [];

      for (let i = 0; i < count; i++) {
        const jitterX = (Math.random() - 0.5) * 4;
        streams.push(makeStream(i * spacing + spacing * 0.5 + jitterX, true));
      }
    };

    const spawnBottomDissolve = (x: number, y: number, count: number) => {
      if (sparks.length > 100) return;
      for (let k = 0; k < count; k++) {
        sparks.push({
          x: x + (Math.random() - 0.5) * 9,
          y: y - Math.random() * 6,
          vy: -(8 + Math.random() * 22),
          life: 0,
          maxLife: 0.45 + Math.random() * 0.58,
          size: 0.8 + Math.random() * 1.4,
        });
      }
    };

    const bottomFadeFactor = (yPx: number, bottomLine: number): number => {
      if (yPx >= bottomLine) return 0;
      const fadeStart = bottomLine * (isStage ? 0.68 : 0.6);
      if (yPx <= fadeStart) return 1;
      const t = (yPx - fadeStart) / Math.max(1, bottomLine - fadeStart);
      return Math.max(0, Math.pow(1 - t, 2.35));
    };

    const topFadeFactor = (yPx: number): number => {
      const topZone = Math.min(44, height * 0.16);
      if (yPx <= 0) return 0;
      if (yPx >= topZone) return 1;
      return Math.pow(yPx / Math.max(1, topZone), 1.3);
    };

    const render = (dt: number, staticOnly = false) => {
      const energy = energyRef.current;
      const g = Math.min(2.1, glowRef.current * (1 + energy * 0.36) + energy * 0.14);
      const speedMult = 1 + energy * 0.58;
      ctx.clearRect(0, 0, width, height);

      const bottomLine = height - (isStage ? 6 : 4);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const bgMist = ctx.createLinearGradient(0, 0, 0, height);
      const mistScale = Math.min(1.6, 0.35 + g * 0.65);
      if (isStage) {
        bgMist.addColorStop(0, "rgba(0, 22, 10, 0.0)");
        bgMist.addColorStop(0.55, `rgba(0, 32, 14, ${(0.08 * mistScale).toFixed(3)})`);
        bgMist.addColorStop(1, "rgba(1, 7, 3, 0.0)");
      } else {
        bgMist.addColorStop(0, `rgba(2, 26, 12, ${(0.05 * mistScale).toFixed(3)})`);
        bgMist.addColorStop(0.45, `rgba(0, 44, 18, ${(0.12 * mistScale).toFixed(3)})`);
        bgMist.addColorStop(0.84, `rgba(0, 24, 10, ${(0.04 * mistScale).toFixed(3)})`);
        bgMist.addColorStop(1, "rgba(0, 0, 0, 0.0)");
      }
      ctx.fillStyle = bgMist;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < streams.length; i++) {
        const s = streams[i];
        if (!staticOnly) {
          if (s.waitFrames > 0) {
            s.waitFrames--;
            continue;
          }

          const prevHeadY = s.headY;
          s.headY += s.speed * speedMult * dt;
          s.mutateTimer -= dt * (1 + energy * 0.4);
          if (s.mutateTimer <= 0) {
            s.mutateTimer = 0.07 + Math.random() * 0.22;
            const idx = Math.floor(Math.random() * s.chars.length);
            s.chars[idx] = randomGlyph();
            if (Math.random() < 0.35) s.chars[0] = randomGlyph();
          }

          if (prevHeadY < bottomLine && s.headY >= bottomLine) {
            s.vanishFlash = 1;
            if (s.depth >= 1) {
              spawnBottomDissolve(s.x, bottomLine - 2, s.hero ? 4 : 2);
            }
          }

          if (s.vanishFlash > 0) {
            s.vanishFlash = Math.max(0, s.vanishFlash - dt * 2.4);
          }

          const tailY = s.headY - s.length * s.fontSize;
          if (tailY > bottomLine + s.fontSize * 0.5) {
            streams[i] = makeStream(s.x, false);
            continue;
          }
        }

        const depthScale = s.depth === 0 ? 0.34 : s.depth === 1 ? 0.64 : 1.0;
        const glowBoost = 0.45 + g * 0.58;
        const baseIntensity = (isStage ? 0.88 : 0.92) * Math.min(1.45, glowBoost);
        const shimmer = 0.9 + 0.1 * Math.sin(timeSec * 3.1 + s.phase);

        ctx.font = `${s.depth === 2 ? 600 : 500} ${s.fontSize}px "JetBrains Mono", ui-monospace, monospace`;

        for (let k = 0; k < s.length; k++) {
          const gy = s.headY - k * s.fontSize;
          if (gy < -s.fontSize || gy > bottomLine) continue;

          const topMask = topFadeFactor(gy);
          const bottomMask = bottomFadeFactor(gy, bottomLine);
          if (topMask <= 0.005 || bottomMask <= 0.005) continue;

          const tailRatio = 1 - k / s.length;
          const tailCurve = k === 0 ? 1 : Math.pow(tailRatio, 1.48);
          const alpha = Math.min(
            1,
            tailCurve * depthScale * baseIntensity * topMask * bottomMask * shimmer
          );
          if (alpha < 0.015) continue;

          if (k === 0) {
            if (s.hero && bottomMask > 0.2 && g > 0.05) {
              ctx.shadowColor = "rgba(110, 255, 180, 0.95)";
              ctx.shadowBlur = (isStage ? 12 : 10) * g;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fillStyle = s.hero
              ? `rgba(226, 255, 240, ${alpha.toFixed(3)})`
              : `rgba(128, 255, 186, ${(alpha * 0.92).toFixed(3)})`;
          } else if (k === 1) {
            if (s.hero && g > 0.85 && bottomMask > 0.25) {
              ctx.shadowColor = "rgba(34, 245, 130, 0.65)";
              ctx.shadowBlur = 4.5 * g;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fillStyle = s.hero
              ? `rgba(74, 255, 158, ${(alpha * 0.96).toFixed(3)})`
              : `rgba(34, 232, 128, ${(alpha * 0.88).toFixed(3)})`;
          } else {
            ctx.shadowBlur = 0;
            const gShift = Math.floor(175 + tailRatio * 70);
            const rShift = Math.floor(6 + tailRatio * 24);
            const bShift = Math.floor(72 + tailRatio * 48);
            ctx.fillStyle = `rgba(${rShift}, ${gShift}, ${bShift}, ${(alpha * 0.86).toFixed(3)})`;
          }

          ctx.fillText(s.chars[k], s.x, gy);
        }

        if (s.vanishFlash > 0.02 && g > 0.05) {
          ctx.shadowBlur = 0;
          const radius = (s.hero ? 18 : 11) * (0.65 + g * 0.45);
          const grad = ctx.createRadialGradient(
            s.x,
            bottomLine - 3,
            0,
            s.x,
            bottomLine - 3,
            radius
          );
          const fAlpha = Math.min(0.65, s.vanishFlash * (s.hero ? 0.36 : 0.2) * (0.5 + g * 0.55)).toFixed(3);
          grad.addColorStop(0, `rgba(167, 255, 209, ${fAlpha})`);
          grad.addColorStop(1, "rgba(0, 255, 120, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(s.x, bottomLine - 3, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.shadowBlur = 0;

      if (!staticOnly) {
        for (let j = sparks.length - 1; j >= 0; j--) {
          const sp = sparks[j];
          sp.life += dt;
          if (sp.life >= sp.maxLife) {
            sparks.splice(j, 1);
            continue;
          }
          sp.y += sp.vy * dt;
          sp.vy *= 0.96;
          const t = sp.life / sp.maxLife;
          const a = Math.sin(Math.PI * t) * Math.min(0.85, 0.5 * (0.4 + g * 0.6));
          ctx.fillStyle = `rgba(158, 255, 204, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size * (1 - t * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    initGrid();

    if (prefersReduced || paused) {
      render(0, true);
    } else {
      lastTime = performance.now();
      const tick = (now: number) => {
        if (pausedRef.current || document.hidden) {
          rafId = 0;
          return;
        }
        const dt = Math.min(0.055, Math.max(0.008, (now - lastTime) / 1000));
        lastTime = now;
        timeSec += dt;
        render(dt, false);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    const onVisibility = () => {
      if (prefersReduced || pausedRef.current) return;
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTime = performance.now();
        const tick = (now: number) => {
          if (pausedRef.current || document.hidden) {
            rafId = 0;
            return;
          }
          const dt = Math.min(0.055, Math.max(0.008, (now - lastTime) / 1000));
          lastTime = now;
          timeSec += dt;
          render(dt, false);
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const ro = new ResizeObserver(() => {
      initGrid();
      if (prefersReduced || pausedRef.current) render(0, true);
    });
    ro.observe(canvas);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
    };
  }, [density, paused, variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        maskImage:
          variant === "stage"
            ? "linear-gradient(to bottom, transparent 0%, #000 6%, #000 76%, transparent 100%)"
            : "linear-gradient(to bottom, transparent 0%, #000 10%, #000 74%, transparent 100%)",
        WebkitMaskImage:
          variant === "stage"
            ? "linear-gradient(to bottom, transparent 0%, #000 6%, #000 76%, transparent 100%)"
            : "linear-gradient(to bottom, transparent 0%, #000 10%, #000 74%, transparent 100%)",
      }}
      className={`pointer-events-none select-none ${className}`}
    />
  );
}
