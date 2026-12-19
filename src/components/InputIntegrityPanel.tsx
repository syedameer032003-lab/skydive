import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Crosshair,
  Gauge,
  Keyboard,
  MousePointer2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Sparkles,
} from "lucide-react";
import {
  AI_CURSOR_ACCENTS,
  AI_CURSOR_STYLES,
  CursorGlyph,
} from "./AiCursorOverlay";
import type {
  AiCursorAccent,
  AiCursorStyle,
  InputDiagnosticsSnapshot,
  InputIntegrityConfig,
  MouseCalibrationResult,
  MouseEasingCurve,
  OverlaySettings,
} from "../types/skydive";

interface InputIntegrityPanelProps {
  isElectron: boolean;
  settings: OverlaySettings;
  onUpdateSettings: (patch: Partial<OverlaySettings>) => void;
  onPreviewCursor?: () => void;
}

const STORAGE_KEY = "skydive_input_integrity_config_v1";

const DEFAULT_CONFIG: InputIntegrityConfig = {
  profile: "balanced",
  typingMode: "auto",
  clipboardThreshold: 140,
  restoreClipboard: true,
  takeoverThresholdPx: 48,
  smoothInterpolation: true,
  interpolationCurve: "cubic",
  glideSteps: 28,
  glideStepMs: 5,
  glideArcIntensity: 18,
  precisionSnapPx: 1,
  settleDelayMs: 18,
  calibrationOffsetX: 0,
  calibrationOffsetY: 0,
};

const PROFILE_DEFAULTS: Record<
  InputIntegrityConfig["profile"],
  Pick<
    InputIntegrityConfig,
    "glideSteps" | "glideStepMs" | "settleDelayMs" | "precisionSnapPx"
  >
> = {
  fast: { glideSteps: 18, glideStepMs: 4, settleDelayMs: 10, precisionSnapPx: 1 },
  balanced: { glideSteps: 28, glideStepMs: 5, settleDelayMs: 18, precisionSnapPx: 1 },
  compatible: { glideSteps: 36, glideStepMs: 7, settleDelayMs: 28, precisionSnapPx: 0 },
};

const EASING_CURVES: Array<{
  id: MouseEasingCurve;
  label: string;
  desc: string;
}> = [
  { id: "linear", label: "Linear", desc: "Constant velocity" },
  { id: "ease_in_out", label: "Ease In/Out", desc: "Smoothstep" },
  { id: "cubic", label: "Cubic", desc: "Precision glide" },
  { id: "bezier_arc", label: "Bezier Arc", desc: "Natural curve" },
  { id: "quintic", label: "Quintic", desc: "Zero-jerk finish" },
];

const TARGET_POSITIONS = [
  { id: "tl", label: "Top-Left", className: "top-3 left-3" },
  { id: "tr", label: "Top-Right", className: "top-3 right-3" },
  {
    id: "c",
    label: "Center",
    className: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
  },
  { id: "bl", label: "Bottom-Left", className: "bottom-3 left-3" },
  { id: "br", label: "Bottom-Right", className: "bottom-3 right-3" },
];

function loadStoredConfig(): InputIntegrityConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export const InputIntegrityPanel: React.FC<InputIntegrityPanelProps> = ({
  isElectron,
  settings,
  onUpdateSettings,
}) => {
  const cursorEnabled = settings.aiCursorEnabled !== false;
  const cursorStyle: AiCursorStyle = settings.aiCursorStyle || "orbital";
  const cursorAccent: AiCursorAccent = settings.aiCursorAccent || "cyan";
  const [diag, setDiag] = useState<InputDiagnosticsSnapshot | null>(null);
  const [config, setConfig] = useState<InputIntegrityConfig>(() => loadStoredConfig());
  const [autoPoll, setAutoPoll] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [hitIds, setHitIds] = useState<string[]>([]);
  const [lastClickDelta, setLastClickDelta] = useState<string | null>(null);
  const [testText, setTestText] = useState("");
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [gridPoints, setGridPoints] = useState<5 | 9>(9);
  const [autoApplyOffset, setAutoApplyOffset] = useState(false);
  const [lastCalibration, setLastCalibration] = useState<MouseCalibrationResult | null>(null);
  const [liveBrowserCursor, setLiveBrowserCursor] = useState<{ x: number; y: number } | null>(null);

  const persistLocal = (next: InputIntegrityConfig) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted contexts.
    }
  };

  const refreshDiagnostics = useCallback(async () => {
    if (!window.skydiveDesktop?.getInputDiagnostics) return;
    try {
      const snap = await window.skydiveDesktop.getInputDiagnostics();
      setDiag(snap);
      if (snap.config) {
        const merged = { ...DEFAULT_CONFIG, ...snap.config };
        setConfig(merged);
        persistLocal(merged);
      }
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to read input diagnostics.",
      });
    }
  }, []);

  useEffect(() => {
    if (isElectron) {
      void refreshDiagnostics();
    }
  }, [isElectron, refreshDiagnostics]);

  useEffect(() => {
    if (!autoPoll || !isElectron) return;
    const t = setInterval(() => {
      void refreshDiagnostics();
    }, 650);
    return () => clearInterval(t);
  }, [autoPoll, isElectron, refreshDiagnostics]);

  useEffect(() => {
    if (isElectron) return;
    const onMove = (e: MouseEvent) => {
      setLiveBrowserCursor({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [isElectron]);

  const updateConfig = async (
    patch: Partial<InputIntegrityConfig>,
    customStatus?: string
  ) => {
    const next = { ...config, ...patch };
    setConfig(next);
    persistLocal(next);
    if (window.skydiveDesktop?.setInputConfig) {
      const saved = await window.skydiveDesktop.setInputConfig(patch);
      const merged = { ...DEFAULT_CONFIG, ...saved };
      setConfig(merged);
      persistLocal(merged);
      setStatus({
        ok: true,
        text:
          customStatus ||
          `Saved calibration settings (${merged.profile} · ${merged.interpolationCurve}).`,
      });
    } else {
      setStatus({
        ok: true,
        text:
          customStatus ||
          `Saved settings (${next.profile} · ${next.interpolationCurve}). Native SendInput applies inside Windows app.`,
      });
    }
  };

  const handleReleaseAll = async () => {
    if (window.skydiveDesktop?.releaseAllInputs) {
      const res = await window.skydiveDesktop.releaseAllInputs();
      setStatus({ ok: res.ok, text: res.message });
      void refreshDiagnostics();
    } else {
      setStatus({
        ok: true,
        text: "All virtual modifiers cleared.",
      });
    }
  };

  const handleCalibrateMouse = async () => {
    setIsCalibrating(true);
    try {
      if (window.skydiveDesktop?.calibrateMouse) {
        const res = await window.skydiveDesktop.calibrateMouse({
          gridPoints,
          autoApplyOffset,
        });
        setLastCalibration(res);
        setStatus({ ok: res.ok, text: res.message });
        void refreshDiagnostics();
      } else {
        setStatus({
          ok: true,
          text: `Saved ${gridPoints}-point calibration profile (${config.interpolationCurve}). Run inside the Windows app to execute the hardware sweep.`,
        });
      }
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Mouse calibration failed.",
      });
    } finally {
      setIsCalibrating(false);
    }
  };

  const handleTargetClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    id: string,
    label: string
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = Math.round(e.clientX - cx);
    const dy = Math.round(e.clientY - cy);
    setHitIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setLastClickDelta(
      `${label}: offset (${dx >= 0 ? "+" : ""}${dx}px, ${dy >= 0 ? "+" : ""}${dy}px)`
    );
  };

  const estimatedGlideMs = Math.max(
    16,
    Math.min(450, config.glideSteps * config.glideStepMs)
  );

  const heldFlags = diag?.held
    ? [
        { key: "Ctrl", down: diag.held.ctrl },
        { key: "Shift", down: diag.held.shift },
        { key: "Alt", down: diag.held.alt },
        { key: "Win", down: diag.held.win },
        { key: "LMB", down: diag.held.mouseLeft },
        { key: "RMB", down: diag.held.mouseRight },
        { key: "MMB", down: diag.held.mouseMiddle },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Autonomous AI Cursor Style */}
      <div className="quantum-glass hud-reticle-corners rounded-[22px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-base font-display font-bold tracking-wide text-emerald-50">
              <Sparkles className="w-4 h-4 text-emerald-300" />
              Autonomous Cursor Style
            </div>
            <p className="text-xs text-slate-300/80">
              Animated reticle, motion trail, and click ripple rendered over the cursor whenever Skydive controls Windows.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ aiCursorEnabled: !cursorEnabled })}
            className={`liquid-btn-glass px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
              cursorEnabled
                ? "text-emerald-100 border-emerald-300/45"
                : "text-slate-400 border-white/12 hover:text-slate-200"
            }`}
          >
            {cursorEnabled ? "AI Cursor: Active" : "AI Cursor: Off"}
          </button>
        </div>

        {/* 4 Cursor Styles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {AI_CURSOR_STYLES.map((item) => {
            const selected = cursorStyle === item.id;
            const palette = AI_CURSOR_ACCENTS[cursorAccent];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onUpdateSettings({ aiCursorStyle: item.id })}
                style={
                  selected
                    ? {
                        borderColor: `rgba(${palette.rgb}, 0.72)`,
                        boxShadow: `0 0 24px rgba(${palette.rgb}, 0.22), inset 0 1px 0.5px rgba(255,255,255,0.28)`,
                      }
                    : undefined
                }
                className={`group rounded-[16px] border p-3 text-left transition-all flex flex-col items-start gap-2.5 ${
                  selected
                    ? "bg-white/[0.08] backdrop-blur-xl"
                    : "bg-[#040a16]/55 border-white/12 hover:border-emerald-300/45 hover:bg-white/[0.05]"
                }`}
              >
                <div className="w-full h-16 rounded-[11px] bg-[#02060e]/85 border border-white/8 flex items-center justify-center relative overflow-hidden shadow-inner">
                  <CursorGlyph style={item.id} accent={cursorAccent} size={46} />
                </div>
                <div className="space-y-0.5 px-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-display font-semibold text-slate-100">
                      {item.name}
                    </span>
                    {selected && (
                      <span className={`text-[10px] font-mono uppercase ${palette.textClass}`}>
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300/75 leading-snug">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Accent Energy Color Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <span className="text-xs text-slate-400">Reticle Energy Color</span>
          <div className="flex flex-wrap items-center gap-2">
            {(Object.keys(AI_CURSOR_ACCENTS) as AiCursorAccent[]).map((key) => {
              const info = AI_CURSOR_ACCENTS[key];
              const active = cursorAccent === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdateSettings({ aiCursorAccent: key })}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                    active
                      ? "bg-white/10 border-white/40 text-white"
                      : "bg-[#040914]/60 border-white/10 text-slate-400 hover:border-white/25 hover:text-slate-200"
                  }`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${info.swatchClass}`}
                    style={active ? { boxShadow: `0 0 10px ${info.primary}` } : undefined}
                  />
                  {info.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#131924] border border-white/10 rounded-xl p-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Activity className="w-4 h-4 text-emerald-400" />
            Keyboard &amp; Cursor Integrity Engine
          </div>
          <p className="text-xs text-slate-400">
            Virtual-desktop SendInput clamping, hardware scan codes, held-modifier guards, hybrid clipboard paste, and focus verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isCalibrating}
            onClick={() => void handleCalibrateMouse()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 disabled:opacity-50"
          >
            <Crosshair className={`w-3.5 h-3.5 ${isCalibrating ? "animate-spin" : ""}`} />
            {isCalibrating ? "Calibrating..." : `Calibrate (${gridPoints}-pt)`}
          </button>
          <button
            type="button"
            onClick={() => void handleReleaseAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Release Stuck Keys
          </button>
          {isElectron && (
            <>
              <button
                type="button"
                onClick={() => setAutoPoll((p) => !p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  autoPoll
                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                    : "bg-white/5 border-white/10 text-slate-300"
                }`}
              >
                {autoPoll ? "Live Polling: ON" : "Live Polling: OFF"}
              </button>
              <button
                type="button"
                onClick={() => void refreshDiagnostics()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </>
          )}
        </div>
      </div>

      {status && (
        <div
          className={`px-4 py-2 rounded-lg border text-xs flex items-center gap-2 ${
            status.ok
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
              : "bg-rose-500/10 border-rose-500/30 text-rose-200"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{status.text}</span>
        </div>
      )}

      {/* Live Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Cursor Position</div>
          <div className="text-sm font-mono text-slate-100">
            {diag
              ? `(${diag.cursorX}, ${diag.cursorY})`
              : liveBrowserCursor
              ? `(${liveBrowserCursor.x}, ${liveBrowserCursor.y})`
              : "Move mouse..."}
          </div>
          <div className="text-[11px] text-slate-500">
            {diag
              ? diag.displayLabel
              : `${Math.round((window.devicePixelRatio || 1) * 100)}% display scale`}
          </div>
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Virtual Bounds</div>
          <div className="text-sm font-mono text-slate-100">
            {diag?.virtualBounds
              ? `${diag.virtualBounds.width} × ${diag.virtualBounds.height}`
              : `${window.screen.width} × ${window.screen.height}`}
          </div>
          <div className="text-[11px] text-slate-500">
            {diag?.virtualBounds
              ? `Origin (${diag.virtualBounds.x}, ${diag.virtualBounds.y})`
              : "Primary display"}
          </div>
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Calibration Offset</div>
          <div className="text-sm font-mono text-slate-100">
            ({config.calibrationOffsetX >= 0 ? "+" : ""}
            {config.calibrationOffsetX}px, {config.calibrationOffsetY >= 0 ? "+" : ""}
            {config.calibrationOffsetY}px)
          </div>
          <div className="text-[11px] text-slate-500">
            {config.smoothInterpolation
              ? `${config.interpolationCurve.replace(/_/g, " ")} · ~${estimatedGlideMs}ms`
              : "Instant jump (no easing)"}
          </div>
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1.5">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Modifier State</div>
          {heldFlags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {heldFlags.map((f) => (
                <span
                  key={f.key}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    f.down
                      ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                      : "bg-white/5 border-white/10 text-slate-500"
                  }`}
                >
                  {f.key}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-xs text-emerald-300">Clean (Windows polls live)</div>
          )}
        </div>
      </div>

      {/* Smooth Mouse Calibration & Interpolation Engine */}
      <div className="bg-[#131924] border border-emerald-500/20 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Gauge className="w-4 h-4 text-emerald-400" />
              Smooth Mouse Calibration &amp; Interpolation
            </div>
            <p className="text-xs text-slate-400">
              Fine-tune easing curves, Bezier arc curvature, 1ms step cadence, pinpoint landing tolerance, and DPI pixel offset compensation.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void updateConfig({
                smoothInterpolation: !config.smoothInterpolation,
              })
            }
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              config.smoothInterpolation
                ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
                : "bg-white/5 border-white/15 text-slate-400 hover:text-slate-200"
            }`}
          >
            {config.smoothInterpolation ? "Smooth Glide: ON" : "Instant Jump"}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Curve & Timing Controls */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Interpolation Curve</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {EASING_CURVES.map((c) => {
                  const active = config.interpolationCurve === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void updateConfig({ interpolationCurve: c.id })}
                      className={`p-2 rounded-lg border text-left transition-colors ${
                        active
                          ? "bg-emerald-500/15 border-emerald-400 text-emerald-100"
                          : "bg-[#0B0F17] border-white/10 text-slate-300 hover:border-white/25"
                      }`}
                    >
                      <div className="text-xs font-semibold">{c.label}</div>
                      <div className="text-[10px] text-slate-400">{c.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Glide Steps</span>
                  <span className="font-mono text-emerald-300">{config.glideSteps}</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={96}
                  step={2}
                  value={config.glideSteps}
                  disabled={!config.smoothInterpolation}
                  onChange={(e) =>
                    void updateConfig({ glideSteps: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-400 disabled:opacity-40"
                />
                <div className="text-[10px] text-slate-500">
                  Higher = finer sub-pixel path sampling
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Step Cadence</span>
                  <span className="font-mono text-emerald-300">
                    {config.glideStepMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={1}
                  value={config.glideStepMs}
                  disabled={!config.smoothInterpolation}
                  onChange={(e) =>
                    void updateConfig({ glideStepMs: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-400 disabled:opacity-40"
                />
                <div className="text-[10px] text-slate-500">
                  Est. glide duration: ~{estimatedGlideMs} ms
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Arc Curvature</span>
                  <span className="font-mono text-emerald-300">
                    {config.interpolationCurve === "linear"
                      ? "0%"
                      : `${config.glideArcIntensity}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={config.glideArcIntensity}
                  disabled={
                    !config.smoothInterpolation ||
                    config.interpolationCurve === "linear"
                  }
                  onChange={(e) =>
                    void updateConfig({ glideArcIntensity: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400 disabled:opacity-40"
                />
                <div className="text-[10px] text-slate-500">
                  Perpendicular Bezier bend for natural paths
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Pinpoint Snap Tolerance</span>
                  <span className="font-mono text-emerald-300">
                    {config.precisionSnapPx} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={1}
                  value={config.precisionSnapPx}
                  onChange={(e) =>
                    void updateConfig({ precisionSnapPx: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-400"
                />
                <div className="text-[10px] text-slate-500">
                  {config.precisionSnapPx === 0
                    ? "Exact pixel SetCursorPos verification"
                    : `Correction fires when drift > ${config.precisionSnapPx}px`}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Settle Delay & Offset Compensation */}
          <div className="space-y-4">
            <div className="rounded-xl bg-[#0B0F17] border border-white/10 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Post-Glide Settle Delay</span>
                <span className="font-mono text-emerald-300">
                  {config.settleDelayMs} ms
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={2}
                value={config.settleDelayMs}
                onChange={(e) =>
                  void updateConfig({ settleDelayMs: Number(e.target.value) })
                }
                className="w-full accent-amber-400"
              />
              <div className="text-[10px] text-slate-500">
                Brief dwell after landing so browsers, menus, and games register hover states before clicking.
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0F17] border border-white/10 p-3.5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-200">
                  Pixel Offset Compensation
                </span>
                {(config.calibrationOffsetX !== 0 ||
                  config.calibrationOffsetY !== 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      void updateConfig(
                        { calibrationOffsetX: 0, calibrationOffsetY: 0 },
                        "Calibration offset reset to (0px, 0px)."
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset (0, 0)
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-slate-400">
                    <span>Offset X</span>
                    <span className="font-mono text-slate-200">
                      {config.calibrationOffsetX >= 0 ? "+" : ""}
                      {config.calibrationOffsetX}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={1}
                    value={config.calibrationOffsetX}
                    onChange={(e) =>
                      void updateConfig({
                        calibrationOffsetX: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-slate-400">
                    <span>Offset Y</span>
                    <span className="font-mono text-slate-200">
                      {config.calibrationOffsetY >= 0 ? "+" : ""}
                      {config.calibrationOffsetY}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={1}
                    value={config.calibrationOffsetY}
                    onChange={(e) =>
                      void updateConfig({
                        calibrationOffsetY: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <div className="inline-flex items-center gap-1.5">
                  {([5, 9] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setGridPoints(n)}
                      className={`px-2 py-1 rounded border text-[11px] font-medium ${
                        gridPoints === n
                          ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                          : "bg-white/5 border-white/10 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {n}-Point Grid
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoApplyOffset}
                    onChange={(e) => setAutoApplyOffset(e.target.checked)}
                  />
                  Auto-apply residual offset
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Last Sweep Matrix */}
        {lastCalibration?.points && lastCalibration.points.length > 0 && (
          <div className="rounded-xl bg-[#0B0F17] border border-white/10 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-200">
                Calibration Sweep Matrix ({lastCalibration.samples} points
                {lastCalibration.measuredAt ? ` · ${lastCalibration.measuredAt}` : ""})
              </span>
              <span className="font-mono text-[11px] text-slate-300">
                Max: <strong className="text-emerald-300">{lastCalibration.maxDriftPx ?? 0}px</strong> · Avg:{" "}
                <strong className="text-emerald-300">{lastCalibration.avgDriftPx ?? 0}px</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {lastCalibration.points.map((pt) => {
                const badgeClass =
                  pt.driftPx <= 1
                    ? "text-emerald-300 border-emerald-500/35 bg-emerald-500/10"
                    : pt.driftPx <= 3
                    ? "text-amber-300 border-amber-500/35 bg-amber-500/10"
                    : "text-rose-300 border-rose-500/35 bg-rose-500/10";
                return (
                  <div
                    key={pt.label}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#131924] border border-white/5 text-[11px]"
                    title={`Target (${pt.targetX}, ${pt.targetY}) -> Actual (${pt.actualX}, ${pt.actualY})`}
                  >
                    <span className="text-slate-300 truncate">{pt.label}</span>
                    <span className={`px-1.5 py-0.5 rounded border font-mono ${badgeClass}`}>
                      {pt.driftPx}px
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Timing & Typing Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sliders className="w-4 h-4 text-emerald-400" />
            Input Timing &amp; Hybrid Typing
          </div>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">Timing Profile</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "fast", label: "Fast", desc: "Local apps" },
                  { id: "balanced", label: "Balanced", desc: "Recommended" },
                  { id: "compatible", label: "Compatible", desc: "RDP / VMs / Games" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    void updateConfig(
                      { profile: p.id, ...PROFILE_DEFAULTS[p.id] },
                      `Applied ${p.label} timing profile and recommended interpolation cadence.`
                    )
                  }
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    config.profile === p.id
                      ? "bg-emerald-500/15 border-emerald-400 text-emerald-200"
                      : "bg-[#0B0F17] border-white/10 text-slate-300 hover:border-white/25"
                  }`}
                >
                  <div className="text-xs font-semibold">{p.label}</div>
                  <div className="text-[10px] text-slate-400">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-slate-400">Typing Method</label>
              <select
                value={config.typingMode}
                onChange={(e) =>
                  void updateConfig({
                    typingMode: e.target.value as InputIntegrityConfig["typingMode"],
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-slate-200"
              >
                <option value="auto">Auto (Unicode + Clipboard Paste)</option>
                <option value="unicode">Always SendInput Unicode</option>
                <option value="clipboard">Always Clipboard Paste (Ctrl+V)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-slate-400">
                Paste Threshold ({config.clipboardThreshold} chars)
              </label>
              <input
                type="range"
                min={30}
                max={600}
                step={10}
                value={config.clipboardThreshold}
                onChange={(e) =>
                  void updateConfig({ clipboardThreshold: Number(e.target.value) })
                }
                className="w-full accent-emerald-400 mt-2"
              />
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={config.restoreClipboard}
                onChange={(e) =>
                  void updateConfig({ restoreClipboard: e.target.checked })
                }
              />
              Automatically restore previous clipboard after hybrid paste
            </label>
            <div className="space-y-1">
              <label className="text-slate-400">
                Physical Cursor Takeover Threshold ({config.takeoverThresholdPx} px)
              </label>
              <input
                type="range"
                min={18}
                max={160}
                step={2}
                value={config.takeoverThresholdPx}
                onChange={(e) =>
                  void updateConfig({ takeoverThresholdPx: Number(e.target.value) })
                }
                className="w-full accent-amber-400"
              />
            </div>
          </div>
        </div>

        {/* Calibration Sandbox */}
        <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Crosshair className="w-4 h-4 text-emerald-400" />
              Cursor &amp; Typing Calibration Test
            </div>
            <span className="text-[11px] text-slate-400">
              {hitIds.length}/{TARGET_POSITIONS.length} hit
            </span>
          </div>

          <div className="relative h-40 rounded-xl bg-[#0B0F17] border border-white/10 overflow-hidden">
            {TARGET_POSITIONS.map((t) => {
              const hit = hitIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => handleTargetClick(e, t.id, t.label)}
                  title={`Click ${t.label}`}
                  className={`absolute ${t.className} w-8 h-8 rounded-full border-2 flex items-center justify-center transition-colors ${
                    hit
                      ? "bg-emerald-500/25 border-emerald-400 text-emerald-300"
                      : "bg-emerald-500/15 border-emerald-400/70 text-emerald-300 hover:bg-emerald-500/30"
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400 font-mono">
              {lastClickDelta || "Click targets to verify cursor landing accuracy"}
            </span>
            {hitIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHitIds([]);
                  setLastClickDelta(null);
                }}
                className="text-emerald-400 hover:text-emerald-300"
              >
                Reset
              </button>
            )}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <Keyboard className="w-3.5 h-3.5 text-emerald-400" />
              Keyboard / Unicode / Emoji Scratchpad
            </div>
            <textarea
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              rows={2}
              placeholder="Click here and test Skydive typing, hotkeys, emojis 🚀, or multiline code..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 font-mono"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
