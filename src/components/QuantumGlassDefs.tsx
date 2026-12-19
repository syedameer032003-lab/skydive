import React, { useEffect } from "react";

/**
 * Global Liquid Glass SVG refraction filters, ambient deep-space quantum nebula orbs,
 * and a zero-rerender requestAnimationFrame pointer tracker that feeds specular sheen
 * coordinates (--lx, --ly) into every glass surface in the app.
 */
export const QuantumGlassDefs: React.FC = () => {
  useEffect(() => {
    let rafId = 0;
    let lastTarget: HTMLElement | null = null;
    let lastEvent: PointerEvent | null = null;

    const GLASS_SELECTOR =
      ".liquid-nav-shell, .hud-panel, .quantum-glass, .liquid-overlay-window, .bg-\\[\\#131924\\]";

    const flush = () => {
      rafId = 0;
      const ev = lastEvent;
      if (!ev) return;

      const el = (ev.target as HTMLElement | null)?.closest?.(
        GLASS_SELECTOR
      ) as HTMLElement | null;

      if (lastTarget && lastTarget !== el) {
        lastTarget.style.removeProperty("--sheen-opacity");
      }

      if (el) {
        const rect = el.getBoundingClientRect();
        const lx = ev.clientX - rect.left;
        const ly = ev.clientY - rect.top;
        el.style.setProperty("--lx", `${lx.toFixed(1)}px`);
        el.style.setProperty("--ly", `${ly.toFixed(1)}px`);
        el.style.setProperty("--sheen-opacity", "1");
      }

      lastTarget = el;
    };

    const onPointerMove = (e: PointerEvent) => {
      lastEvent = e;
      if (!rafId) {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    const onPointerLeave = () => {
      if (lastTarget) {
        lastTarget.style.removeProperty("--sheen-opacity");
        lastTarget = null;
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <>
      {/* Hidden SVG Optical Refraction Pipeline (Chromium / Electron) */}
      <svg
        width="0"
        height="0"
        className="fixed top-0 left-0 pointer-events-none"
        style={{ position: "fixed", width: 0, height: 0, overflow: "hidden" }}
        aria-hidden="true"
      >
        <defs>
          <filter
            id="liquid-glass-refraction"
            x="-8%"
            y="-8%"
            width="116%"
            height="116%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.012 0.016"
              numOctaves="2"
              seed="7"
              result="noise"
            />
            <feGaussianBlur in="noise" stdDeviation="2.6" result="smoothNoise" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="smoothNoise"
              scale="10"
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
          </filter>

          <filter
            id="liquid-glass-micro"
            x="-5%"
            y="-5%"
            width="110%"
            height="110%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.02 0.025"
              numOctaves="2"
              seed="3"
              result="noise"
            />
            <feGaussianBlur in="noise" stdDeviation="2" result="smoothNoise" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="smoothNoise"
              scale="4"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* Deep-Space Quantum Ambient Refraction Layer */}
      <div className="quantum-ambient-layer" aria-hidden="true">
        <div className="quantum-orb quantum-orb-cyan" />
        <div className="quantum-orb quantum-orb-indigo" />
        <div className="quantum-orb quantum-orb-aurora" />
      </div>
    </>
  );
};
