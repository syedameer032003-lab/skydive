import React, { useState } from "react";
import {
  Cpu,
  Eye,
  FileCode2,
  Gauge,
  Globe,
  Keyboard,
  Layers,
  Lock,
  Mic,
  MousePointer2,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  SquareTerminal,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import type {
  ControlPermissions,
  CrtPhosphorTheme,
  OverlayCorner,
  OverlaySettings,
  PerAppPermissionProfile,
  SkydiveModelSpeed,
  SkydivePacing,
  WorkflowProfileId,
} from "../types/skydive";
import { WORKFLOW_PROFILES } from "../utils/shortcuts";
import { playSynthCue } from "../utils/synthSfx";

interface TransparencyPanelProps {
  settings: OverlaySettings;
  isElectron: boolean;
  openAtLogin: boolean;
  onToggleOpenAtLogin: () => void;
  onUpdateSettings: (patch: Partial<OverlaySettings>) => void;
  onSelectProfile: (profileId: WorkflowProfileId) => void;
}

const OPACITY_PRESETS = [
  { label: "Ghost 25%", value: 0.25 },
  { label: "Subtle 50%", value: 0.5 },
  { label: "Balanced 78%", value: 0.78 },
  { label: "Frosted 90%", value: 0.9 },
  { label: "Solid 100%", value: 1.0 },
];

const VOICE_OPTIONS: OverlaySettings["voiceName"][] = [
  "Zephyr",
  "Puck",
  "Charon",
  "Kore",
  "Fenrir",
];

const PACING_OPTIONS: Array<{
  id: SkydivePacing;
  label: string;
  detail: string;
}> = [
  { id: "deliberate", label: "Deliberate", detail: "1.8s frame sync · Step-by-step" },
  { id: "balanced", label: "Balanced", detail: "1.0s frame sync · Default" },
  { id: "fastest", label: "Fastest", detail: "0.5s frame sync · Rapid action" },
];

const MODEL_SPEED_OPTIONS: Array<{
  id: SkydiveModelSpeed;
  label: string;
  detail: string;
}> = [
  { id: "turbo", label: "Turbo", detail: "Ultra-concise · Fast response" },
  { id: "balanced", label: "Balanced", detail: "Clear reasoning · Default" },
  { id: "deep", label: "Deep", detail: "Thorough verify · Careful steps" },
];

const PERMISSION_ITEMS: Array<{
  key: keyof ControlPermissions;
  label: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  elevated?: boolean;
}> = [
  {
    key: "allowMouseKeyboard",
    label: "Mouse, Scroll & Keyboard Input",
    detail: "Move cursor, click, drag, type text, and trigger shortcuts.",
    icon: Keyboard,
  },
  {
    key: "allowShellCommands",
    label: "Shell & Terminal Execution",
    detail: "Run PowerShell and CMD commands for diagnostics and automation.",
    icon: SquareTerminal,
  },
  {
    key: "allowFileAccess",
    label: "Local File Read / Write / Organize",
    detail: "Inspect, edit, convert, archive, and organize local files with backups.",
    icon: FileCode2,
  },
  {
    key: "allowProcessControl",
    label: "App & Process Control",
    detail: "List running apps, launch software, focus windows, and stop frozen tasks.",
    icon: Cpu,
  },
  {
    key: "allowUiAutomation",
    label: "Windows UI Automation",
    detail: "Inspect native controls and invoke buttons or fields directly by name.",
    icon: MousePointer2,
  },
  {
    key: "allowOfficeControl",
    label: "Office & Outlook Automation",
    detail: "Read and automate Word, Excel, PowerPoint, and local Outlook.",
    icon: Layers,
  },
  {
    key: "allowClipboardSync",
    label: "Clipboard Read / Write",
    detail: "Read copied snippets and stage clipboard updates on request.",
    icon: Sparkles,
  },
  {
    key: "allowSystemPower",
    label: "System Volume, Media & Lock",
    detail: "Adjust audio, media playback, screenshots, and workstation lock.",
    icon: Volume2,
  },
  {
    key: "allowWorkspaceControl",
    label: "Google Workspace & Web Actions",
    detail: "Connect Gmail, Calendar, Tasks, Drive, Docs, and Sheets workflows.",
    icon: Globe,
  },
  {
    key: "allowWebSearch",
    label: "Real-Time Web Search & Fact Check",
    detail: "Use connected web search grounding to fetch live info, verify facts, and cite sources.",
    icon: Search,
  },
  {
    key: "allowDirectAutonomousInput",
    label: "Direct Unprompted Clicks & Paste",
    detail: "Skip approval cards for mouse clicks, typing, and hotkeys (use carefully).",
    icon: Zap,
    elevated: true,
  },
];

interface MatrixSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  hint?: string;
  glowIntensity?: number;
  onChange: (value: number) => void;
}

function MatrixSlider({
  label,
  value,
  min,
  max,
  step = 1,
  displayValue,
  hint,
  glowIntensity = 1,
  onChange,
}: MatrixSliderProps) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));
  const bars = 12;
  const activeBars = Math.round((pct / 100) * bars);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-xs">
        <div className="min-w-0">
          <span className="text-emerald-100 font-medium">{label}</span>
          {hint && <span className="ml-2 text-[10.5px] text-emerald-300/55">{hint}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-end gap-[2px] h-3" aria-hidden="true">
            {Array.from({ length: bars }).map((_, idx) => {
              const lit = idx < activeBars;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.max(3, Math.round(((idx + 1) / bars) * 11))}px` }}
                  className={`w-[2px] rounded-full transition-colors ${
                    lit
                      ? "bg-emerald-300 shadow-[0_0_6px_rgba(52,255,152,0.8)]"
                      : "bg-emerald-950"
                  }`}
                />
              );
            })}
          </div>
          <span className="font-mono tabular-nums text-[11px] font-semibold text-emerald-300 min-w-[44px] text-right">
            {displayValue}
          </span>
        </div>
      </div>

      <div className="relative pt-0.5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          style={
            {
              "--fill-pct": `${pct.toFixed(1)}%`,
              "--glow-amt": String(Math.max(0.25, Math.min(1.6, glowIntensity))),
            } as React.CSSProperties
          }
          className="skydive-slider w-full block relative z-10"
        />
        <div className="matrix-slider-ticks w-full -mt-0.5 opacity-60" aria-hidden="true" />
      </div>
    </div>
  );
}

export function TransparencyPanel({
  settings,
  isElectron,
  openAtLogin,
  onToggleOpenAtLogin,
  onUpdateSettings,
  onSelectProfile,
}: TransparencyPanelProps) {
  const [newRuleText, setNewRuleText] = useState("");
  const [newProfileApp, setNewProfileApp] = useState("");
  const [newProfileMode, setNewProfileMode] =
    useState<PerAppPermissionProfile["mode"]>("confirm_all");
  const perms = settings.controlPermissions;

  const handleAddAppProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const match = newProfileApp.trim().toLowerCase();
    if (!match) return;
    const next: PerAppPermissionProfile = {
      id: `app-${Date.now()}`,
      appMatch: match,
      mode: newProfileMode,
      enabled: true,
    };
    onUpdateSettings({
      perAppProfiles: [next, ...(settings.perAppProfiles || [])],
    });
    setNewProfileApp("");
  };

  const handleCycleAppProfileMode = (id: string) => {
    onUpdateSettings({
      perAppProfiles: (settings.perAppProfiles || []).map((p) => {
        if (p.id !== id) return p;
        const nextMode: PerAppPermissionProfile["mode"] =
          p.mode === "trusted"
            ? "confirm_all"
            : p.mode === "confirm_all"
            ? "readonly"
            : "trusted";
        return { ...p, mode: nextMode };
      }),
    });
  };

  const handleToggleAppProfile = (id: string) => {
    onUpdateSettings({
      perAppProfiles: (settings.perAppProfiles || []).map((p) =>
        p.id === id ? { ...p, enabled: !p.enabled } : p
      ),
    });
  };

  const handleDeleteAppProfile = (id: string) => {
    onUpdateSettings({
      perAppProfiles: (settings.perAppProfiles || []).filter((p) => p.id !== id),
    });
  };

  const updatePerm = (key: keyof ControlPermissions, val: boolean) => {
    onUpdateSettings({
      controlPermissions: {
        ...perms,
        [key]: val,
      },
    });
  };

  const applyPermissionPreset = (mode: "full" | "balanced" | "readonly") => {
    if (mode === "full") {
      onUpdateSettings({
        godAutonomy: "full_auto",
        requireActionApproval: false,
        controlPermissions: {
          allowMouseKeyboard: true,
          allowShellCommands: true,
          allowFileAccess: true,
          allowProcessControl: true,
          allowClipboardSync: true,
          allowUiAutomation: true,
          allowOfficeControl: true,
          allowSystemPower: true,
          allowWorkspaceControl: true,
          allowWebSearch: true,
          allowDirectAutonomousInput: true,
        },
      });
    } else if (mode === "balanced") {
      onUpdateSettings({
        godAutonomy: "confirm_destructive",
        requireActionApproval: true,
        controlPermissions: {
          allowMouseKeyboard: true,
          allowShellCommands: true,
          allowFileAccess: true,
          allowProcessControl: true,
          allowClipboardSync: true,
          allowUiAutomation: true,
          allowOfficeControl: true,
          allowSystemPower: true,
          allowWorkspaceControl: true,
          allowWebSearch: true,
          allowDirectAutonomousInput: false,
        },
      });
    } else {
      onUpdateSettings({
        godAutonomy: "confirm_destructive",
        requireActionApproval: true,
        controlPermissions: {
          allowMouseKeyboard: false,
          allowShellCommands: false,
          allowFileAccess: true,
          allowProcessControl: false,
          allowClipboardSync: false,
          allowUiAutomation: true,
          allowOfficeControl: false,
          allowSystemPower: false,
          allowWorkspaceControl: false,
          allowWebSearch: false,
          allowDirectAutonomousInput: false,
        },
      });
    }
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRuleText.trim();
    if (!trimmed) return;
    onUpdateSettings({
      customRules: [
        ...settings.customRules,
        { id: `${Date.now()}`, text: trimmed, enabled: true },
      ],
    });
    setNewRuleText("");
  };

  const handleToggleRule = (id: string) => {
    onUpdateSettings({
      customRules: settings.customRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    });
  };

  const handleDeleteRule = (id: string) => {
    onUpdateSettings({
      customRules: settings.customRules.filter((r) => r.id !== id),
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      <div className="border-b border-emerald-400/15 pb-4 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-emerald-50">
          Appearance, MatrixFX &amp; Computer Control
        </h1>
        <p className="text-sm text-emerald-200/60">
          Tune overlay transparency, Matrix rain density, phosphor glow intensity, sound matrix response, and granular desktop permissions.
        </p>
      </div>

      {/* Matrix FX & Phosphor Controls */}
      <section className="relative rounded-2xl bg-[#041109]/80 border border-emerald-400/20 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-emerald-300 font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Matrix FX &amp; Phosphor Controls
            </div>
            <p className="text-xs text-emerald-100/70">
              Adjust overlay rain density, phosphor glow intensity, and reactive theme directly on the floating overlay.
            </p>
          </div>
        </div>

        <div className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
          <div className="rounded-xl bg-black/45 backdrop-blur-md px-4 py-3">
            <MatrixSlider
              label="Matrix Rain Density"
              hint="Stream columns"
              value={Math.round(settings.matrixDensity * 100)}
              min={25}
              max={180}
              step={5}
              displayValue={`${Math.round(settings.matrixDensity * 100)}%`}
              glowIntensity={settings.matrixGlow}
              onChange={(val) => onUpdateSettings({ matrixDensity: val / 100 })}
            />
          </div>
          <div className="rounded-xl bg-black/45 backdrop-blur-md px-4 py-3">
            <MatrixSlider
              label="Phosphor Glow Intensity"
              hint="Bloom & sparks"
              value={Math.round(settings.matrixGlow * 100)}
              min={0}
              max={180}
              step={5}
              displayValue={`${Math.round(settings.matrixGlow * 100)}%`}
              glowIntensity={settings.matrixGlow}
              onChange={(val) => onUpdateSettings({ matrixGlow: val / 100 })}
            />
          </div>
        </div>

        {/* 1-Click CRT Phosphor Presets + Live Reactive Toggles */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  id: "matrix",
                  label: "Matrix Green",
                  swatch: "bg-emerald-400 shadow-[0_0_10px_rgba(34,245,130,0.85)]",
                },
                {
                  id: "amber",
                  label: "Amber Terminal",
                  swatch: "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.85)]",
                },
                {
                  id: "bone",
                  label: "Monochrome Bone",
                  swatch: "bg-stone-200 shadow-[0_0_10px_rgba(231,229,228,0.75)]",
                },
              ] as Array<{ id: CrtPhosphorTheme; label: string; swatch: string }>
            ).map((preset) => {
              const active = settings.phosphorTheme === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ phosphorTheme: preset.id });
                    playSynthCue("toggleTab", settings.soundEffectsEnabled);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium backdrop-blur-md transition-colors ${
                    active
                      ? "bg-emerald-400 text-[#021409] font-semibold"
                      : "bg-black/55 border border-emerald-400/20 text-emerald-100 hover:bg-emerald-500/20"
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${preset.swatch}`} />
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "top-left", label: "TL" },
                { id: "top-right", label: "TR" },
                { id: "center", label: "Center" },
                { id: "bottom-left", label: "BL" },
                { id: "bottom-right", label: "BR" },
              ] as Array<{ id: OverlayCorner; label: string }>
            ).map((corner) => (
              <button
                key={corner.id}
                type="button"
                onClick={() => onUpdateSettings({ snapCorner: corner.id })}
                title={`Snap overlay to ${corner.label}`}
                className={`px-2 py-1 rounded-md font-mono text-[10px] backdrop-blur-md transition-colors ${
                  settings.snapCorner === corner.id
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-black/55 text-emerald-200/75 hover:bg-emerald-500/20"
                }`}
              >
                {corner.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ audioReactiveRain: !settings.audioReactiveRain })
            }
            className={`px-3 py-2 rounded-xl text-left backdrop-blur-md transition-colors ${
              settings.audioReactiveRain
                ? "bg-emerald-500/20 border border-emerald-400/35 text-emerald-50"
                : "bg-black/45 border border-emerald-400/12 text-emerald-200/65"
            }`}
          >
            <div className="text-xs font-semibold">Audio-Reactive Rain</div>
            <div className="text-[10.5px] opacity-75">
              {settings.audioReactiveRain ? "Boosts on speech & tasks" : "Steady ambient speed"}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !settings.soundEffectsEnabled;
              onUpdateSettings({ soundEffectsEnabled: next });
              if (next) playSynthCue("voiceConnect", true);
            }}
            className={`px-3 py-2 rounded-xl text-left backdrop-blur-md transition-colors ${
              settings.soundEffectsEnabled
                ? "bg-emerald-500/20 border border-emerald-400/35 text-emerald-50"
                : "bg-black/45 border border-emerald-400/12 text-emerald-200/65"
            }`}
          >
            <div className="text-xs font-semibold">Synth Micro-SFX</div>
            <div className="text-[10.5px] opacity-75">
              {settings.soundEffectsEnabled ? "Soft cues on connect & done" : "Silent mode"}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ autoCollapseIdle: !settings.autoCollapseIdle })
            }
            className={`px-3 py-2 rounded-xl text-left backdrop-blur-md transition-colors ${
              settings.autoCollapseIdle
                ? "bg-emerald-500/20 border border-emerald-400/35 text-emerald-50"
                : "bg-black/45 border border-emerald-400/12 text-emerald-200/65"
            }`}
          >
            <div className="text-xs font-semibold">Auto-Collapse Idle Orb</div>
            <div className="text-[10.5px] opacity-75">
              {settings.autoCollapseIdle ? "Shrinks to dot after 45s idle" : "Always expanded"}
            </div>
          </button>
        </div>
      </section>

      {/* Workflow Profiles Strip */}
      <section className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-emerald-50">
            Workflow Profiles
          </h2>
          <p className="text-xs text-emerald-200/60">
            Switch assistant focus, suggested window opacity, and quick prompt presets in one click.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {WORKFLOW_PROFILES.map((profile) => {
            const active = settings.activeProfile === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectProfile(profile.id)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  active
                    ? "border-emerald-400 bg-emerald-500/12"
                    : "border-emerald-400/12 bg-[#020a05] hover:border-emerald-400/35"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-emerald-50">
                    {profile.name}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-emerald-300/70">
                    {Math.round(profile.suggestedOpacity * 100)}%
                  </span>
                </div>
                <p className="text-xs text-emerald-200/60 mt-1.5 leading-relaxed">
                  {profile.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Granular Computer Control Permissions */}
      <section className="rounded-xl border border-emerald-400/18 bg-[#031108]/85 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-emerald-50">
                Computer Control Permissions
              </h2>
            </div>
            <p className="text-xs text-emerald-200/60">
              Grant or restrict exactly what Skydive can control on your computer. Enforced live on every tool call.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => applyPermissionPreset("full")}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors"
            >
              Grant Full Control
            </button>
            <button
              type="button"
              onClick={() => applyPermissionPreset("balanced")}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-400 text-[#021409] hover:bg-emerald-300 transition-colors"
            >
              Balanced Safe
            </button>
            <button
              type="button"
              onClick={() => applyPermissionPreset("readonly")}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/12 text-emerald-200 border border-emerald-400/25 hover:bg-emerald-500/20 transition-colors"
            >
              Minimal / Read-Only
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {PERMISSION_ITEMS.map((item) => {
            const Icon = item.icon;
            const enabled = perms[item.key];
            return (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 border transition-colors ${
                  enabled
                    ? item.elevated
                      ? "bg-amber-500/10 border-amber-400/35"
                      : "bg-emerald-500/[0.08] border-emerald-400/25"
                    : "bg-[#020a05] border-emerald-400/10"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      enabled
                        ? item.elevated
                          ? "text-amber-300"
                          : "text-emerald-400"
                        : "text-emerald-700"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-50 truncate">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-emerald-200/55 leading-snug">
                      {item.detail}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => updatePerm(item.key, !enabled)}
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                    enabled
                      ? item.elevated
                        ? "bg-amber-400"
                        : "bg-emerald-400 shadow-[0_0_12px_rgba(34,245,130,0.45)]"
                      : "bg-emerald-950 border border-emerald-400/20"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform ${
                      enabled
                        ? "translate-x-5 bg-[#021208]"
                        : "translate-x-0.5 bg-emerald-400/50"
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        {/* Per-App Permission Profiles */}
        <div className="pt-4 border-t border-emerald-400/12 space-y-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-emerald-50">
              Per-App Permission Profiles
            </h3>
            <p className="text-[11.5px] text-emerald-200/55">
              Automatically adjust safety when a specific app is focused (e.g., trust VS Code, always confirm in Notepad or chat apps, or set read-only).
            </p>
          </div>

          <form onSubmit={handleAddAppProfile} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newProfileApp}
              onChange={(e) => setNewProfileApp(e.target.value)}
              placeholder="App match (e.g. code, notepad, discord, slack)"
              className="flex-1 min-w-[190px] bg-[#020a05] border border-emerald-400/20 rounded-lg px-3 py-1.5 text-xs text-emerald-50 placeholder:text-emerald-400/40 focus:outline-none focus:border-emerald-400"
            />
            <select
              value={newProfileMode}
              onChange={(e) =>
                setNewProfileMode(e.target.value as PerAppPermissionProfile["mode"])
              }
              className="bg-[#020a05] border border-emerald-400/20 rounded-lg px-2.5 py-1.5 text-xs text-emerald-100 focus:outline-none focus:border-emerald-400"
            >
              <option value="trusted">Trusted (Normal)</option>
              <option value="confirm_all">Always Confirm</option>
              <option value="readonly">Read-Only</option>
            </select>
            <button
              type="submit"
              disabled={!newProfileApp.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-400 text-[#021409] hover:bg-emerald-300 disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Profile
            </button>
          </form>

          <div className="divide-y divide-emerald-400/10">
            {(settings.perAppProfiles || []).length === 0 ? (
              <p className="text-xs text-emerald-300/45 py-2">
                No per-app profiles configured.
              </p>
            ) : (
              (settings.perAppProfiles || []).map((profile) => (
                <div
                  key={profile.id}
                  className="py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={profile.enabled}
                      onChange={() => handleToggleAppProfile(profile.id)}
                      className="accent-emerald-400"
                    />
                    <span
                      className={`font-mono truncate ${
                        profile.enabled ? "text-emerald-100" : "text-emerald-400/40 line-through"
                      }`}
                    >
                      {profile.appMatch}
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCycleAppProfileMode(profile.id)}
                      title="Click to cycle mode: trusted / confirm_all / readonly"
                      className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] font-medium transition-colors ${
                        profile.mode === "trusted"
                          ? "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                          : profile.mode === "confirm_all"
                          ? "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                          : "bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                      }`}
                    >
                      {profile.mode === "trusted"
                        ? "Trusted"
                        : profile.mode === "confirm_all"
                        ? "Always Confirm"
                        : "Read-Only"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAppProfile(profile.id)}
                      className="p-1 text-emerald-400/50 hover:text-rose-400"
                      aria-label="Remove app profile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Window Transparency & Pacing Controls */}
        <section className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-5 space-y-5">
          <div className="flex items-center gap-2.5">
            <Eye className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-emerald-50">
              Window Opacity &amp; Pacing
            </h2>
          </div>

          <div className="space-y-3">
            <MatrixSlider
              label="Window Transparency"
              value={Math.round(settings.opacity * 100)}
              min={15}
              max={100}
              displayValue={`${Math.round(settings.opacity * 100)}%`}
              glowIntensity={settings.matrixGlow}
              onChange={(val) => onUpdateSettings({ opacity: val / 100 })}
            />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {OPACITY_PRESETS.map((preset) => {
                const active = Math.abs(settings.opacity - preset.value) < 0.02;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onUpdateSettings({ opacity: preset.value })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-emerald-400 text-[#021409] font-semibold"
                        : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/80 hover:bg-emerald-500/15"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-emerald-400/12">
            <MatrixSlider
              label="Backdrop Blur Radius"
              value={settings.backdropBlur}
              min={0}
              max={32}
              displayValue={`${settings.backdropBlur} px`}
              glowIntensity={settings.matrixGlow}
              onChange={(val) => onUpdateSettings({ backdropBlur: val })}
            />
          </div>

          <div className="space-y-2.5 pt-2 border-t border-emerald-400/12">
            <span className="text-xs text-emerald-100 block">
              Overlay Phosphor Tint
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "obsidian", label: "Obsidian" },
                  { id: "slate", label: "Deep Jade" },
                  { id: "graphite", label: "Viridian" },
                ] as const
              ).map((tint) => (
                <button
                  key={tint.id}
                  type="button"
                  onClick={() => onUpdateSettings({ acrylicTint: tint.id })}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    settings.acrylicTint === tint.id
                      ? "border-emerald-400 bg-emerald-500/18 text-emerald-100"
                      : "border-emerald-400/12 bg-[#020a05] text-emerald-200/70 hover:bg-emerald-500/10"
                  }`}
                >
                  {tint.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-emerald-400/12">
            <div className="flex items-center justify-between gap-2 text-xs text-emerald-100">
              <span className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Model Speed (Thinking &amp; Voice)</span>
              </span>
              <span className="text-[10px] font-mono text-emerald-300/60">
                Independent of action pacing
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MODEL_SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ modelSpeed: opt.id })}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                    (settings.modelSpeed || "balanced") === opt.id
                      ? "border-emerald-400 bg-emerald-500/18 text-emerald-100"
                      : "border-emerald-400/12 bg-[#020a05] text-emerald-200/70 hover:bg-emerald-500/10"
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-emerald-300/55 mt-0.5">
                    {opt.detail}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-emerald-400/12">
            <div className="flex items-center gap-2 text-xs text-emerald-100">
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              <span>Action Speed &amp; Screen Pacing</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {PACING_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ pacing: opt.id })}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                    settings.pacing === opt.id
                      ? "border-emerald-400 bg-emerald-500/18 text-emerald-100"
                      : "border-emerald-400/12 bg-[#020a05] text-emerald-200/70 hover:bg-emerald-500/10"
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-emerald-300/55 mt-0.5">
                    {opt.detail}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-emerald-400/12">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  adaptiveFrameCapture: settings.adaptiveFrameCapture === false,
                })
              }
              className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                settings.adaptiveFrameCapture !== false
                  ? "bg-emerald-500/18 border-emerald-400/35 text-emerald-50"
                  : "bg-[#020a05] border-emerald-400/12 text-emerald-200/65"
              }`}
            >
              <div className="text-xs font-semibold">Adaptive Motion Capture</div>
              <div className="text-[10.5px] opacity-75">
                {settings.adaptiveFrameCapture !== false
                  ? "Bursts fast on screen changes, slows when idle"
                  : "Fixed frame interval"}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ghostTargetPreview: settings.ghostTargetPreview === false,
                })
              }
              className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                settings.ghostTargetPreview !== false
                  ? "bg-emerald-500/18 border-emerald-400/35 text-emerald-50"
                  : "bg-[#020a05] border-emerald-400/12 text-emerald-200/65"
              }`}
            >
              <div className="text-xs font-semibold">Ghost Target Highlight</div>
              <div className="text-[10.5px] opacity-75">
                {settings.ghostTargetPreview !== false
                  ? "Shows pulsing target ring before risky clicks"
                  : "Off"}
              </div>
            </button>
          </div>

        </section>

        {/* Window Z-Order, Guardrails & Multimodal Preferences */}
        <section className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-emerald-50">
              Safety Guardrails &amp; Audio Pipeline
            </h2>
          </div>

          <div className="divide-y divide-emerald-400/10">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Require Action Approvals
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Pause before high-stakes clicks, drags, or hotkeys when Confirm Destructive is active.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    requireActionApproval: !settings.requireActionApproval,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.requireActionApproval
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.requireActionApproval ? "Required" : "High-Stakes Only"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  God Mode Autonomy
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Control whether PowerShell, process kill, and file writes auto-execute in God Mode.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    godAutonomy:
                      settings.godAutonomy === "full_auto"
                        ? "confirm_destructive"
                        : "full_auto",
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.godAutonomy === "full_auto"
                    ? "bg-amber-400 text-slate-950 font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.godAutonomy === "full_auto"
                  ? "Full Auto"
                  : "Confirm Destructive"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <MousePointer2 className="w-3.5 h-3.5 text-emerald-400" />
                  Physical Takeover Detection
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Automatically pause desktop automation if you move your physical mouse.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    autoTakeoverOnInput: !settings.autoTakeoverOnInput,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoTakeoverOnInput
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.autoTakeoverOnInput ? "Enabled" : "Off"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  Capture System &amp; Meeting Audio
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Mix shared tab or system audio with your mic during screen sharing.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    includeSystemAudio: !settings.includeSystemAudio,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.includeSystemAudio
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.includeSystemAudio ? "Included" : "Mic Only"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Pin className="w-3.5 h-3.5 text-emerald-400" />
                  Always On Top
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Keep the Skydive overlay pinned above full-screen windows and IDE panes.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ alwaysOnTop: !settings.alwaysOnTop })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.alwaysOnTop
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.alwaysOnTop ? "Pinned" : "Unpinned"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  Auto-Start Mic
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Automatically start listening on launch and keep mic active on cursor move.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ autoStartMic: !settings.autoStartMic })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoStartMic
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.autoStartMic ? "Always Auto" : "Manual"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  Push-to-Talk Mode
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Keep mic muted until you hold Space or the Talk button.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ pushToTalk: !settings.pushToTalk })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.pushToTalk
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.pushToTalk ? "Push-to-Talk" : "Open Mic"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  Click-Through Mode
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Forward clicks through the overlay directly to underlying Windows apps.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ clickThrough: !settings.clickThrough })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.clickThrough
                    ? "bg-amber-400 text-slate-950 font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.clickThrough ? "Locked" : "Interactive"}
              </button>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-emerald-50 flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  Stream Screen Frames
                </div>
                <p className="text-xs text-emerald-200/55 mt-0.5">
                  Continuously share live desktop frames while voice is active.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    autoSendScreenFrames: !settings.autoSendScreenFrames,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoSendScreenFrames
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                }`}
              >
                {settings.autoSendScreenFrames ? "Streaming" : "Manual Only"}
              </button>
            </div>

            {isElectron && (
              <div className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-emerald-50">
                    Start with Windows
                  </div>
                  <p className="text-xs text-emerald-200/55 mt-0.5">
                    Launch Skydive automatically to the system tray on sign-in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleOpenAtLogin}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    openAtLogin
                      ? "bg-emerald-400 text-[#021409] font-semibold"
                      : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75"
                  }`}
                >
                  {openAtLogin ? "Enabled" : "Disabled"}
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-emerald-400/12 space-y-2">
            <div className="flex items-center gap-2 text-xs text-emerald-100">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Voice Persona</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {VOICE_OPTIONS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdateSettings({ voiceName: v })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    settings.voiceName === v
                      ? "bg-emerald-400 text-[#021409] font-semibold"
                      : "bg-[#020a05] border border-emerald-400/15 text-emerald-200/75 hover:bg-emerald-500/15"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Wake Word, Offline Commands, Diff Preview & System Health Watchdog */}
      <section className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-emerald-50">
            Wake Word, Offline Mode &amp; System Health Watchdog
          </h2>
          <p className="text-xs text-emerald-200/60">
            Configure hands-free wake phrase detection, instant offline commands, pre-write file diffs, and CPU/RAM/disk alert thresholds.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-emerald-400/12 bg-[#020a05] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-emerald-50">Custom Wake Word</div>
                <div className="text-[11px] text-emerald-200/55">
                  Listens quietly when mic is idle and starts Skydive on phrase match.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ wakeWordEnabled: !settings.wakeWordEnabled })}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.wakeWordEnabled
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-emerald-500/12 text-emerald-200/75"
                }`}
              >
                {settings.wakeWordEnabled ? "Enabled" : "Off"}
              </button>
            </div>
            <input
              type="text"
              value={settings.wakeWord}
              onChange={(e) => onUpdateSettings({ wakeWord: e.target.value })}
              placeholder="hey skydive"
              className="w-full rounded-lg border border-emerald-400/20 bg-[#031108] px-3 py-1.5 text-xs text-emerald-50 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="rounded-lg border border-emerald-400/12 bg-[#020a05] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-100 font-medium">Offline Local Commands</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ offlineCommandsEnabled: !settings.offlineCommandsEnabled })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.offlineCommandsEnabled
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-emerald-500/12 text-emerald-200/75"
                }`}
              >
                {settings.offlineCommandsEnabled ? "Enabled" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-100 font-medium">Diff Preview Before File Writes</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ diffPreviewBeforeWrite: !settings.diffPreviewBeforeWrite })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.diffPreviewBeforeWrite
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-emerald-500/12 text-emerald-200/75"
                }`}
              >
                {settings.diffPreviewBeforeWrite ? "Enabled" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-100 font-medium">Auto-Switch Profile by Active App</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ appContextAutoSwitch: !settings.appContextAutoSwitch })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.appContextAutoSwitch
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "bg-emerald-500/12 text-emerald-200/75"
                }`}
              >
                {settings.appContextAutoSwitch ? "Enabled" : "Off"}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-emerald-400/12 bg-[#020a05] p-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-emerald-50">System Health Watchdog Alerts</div>
              <div className="text-[11px] text-emerald-200/55">
                Notify when CPU, RAM, or free disk space crosses your thresholds.
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ healthWatchdogEnabled: !settings.healthWatchdogEnabled })
              }
              className={`px-3 py-1 rounded-lg text-xs font-medium ${
                settings.healthWatchdogEnabled
                  ? "bg-emerald-400 text-[#021409] font-semibold"
                  : "bg-emerald-500/12 text-emerald-200/75"
              }`}
            >
              {settings.healthWatchdogEnabled ? "Active" : "Off"}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 text-emerald-200/65">
              <span>CPU Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={settings.healthCpuThreshold}
                onChange={(e) => onUpdateSettings({ healthCpuThreshold: Number(e.target.value) || 90 })}
                className="w-full rounded-lg border border-emerald-400/20 bg-[#031108] px-2.5 py-1.5 text-emerald-50 focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="space-y-1 text-emerald-200/65">
              <span>RAM Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={settings.healthRamThreshold}
                onChange={(e) => onUpdateSettings({ healthRamThreshold: Number(e.target.value) || 88 })}
                className="w-full rounded-lg border border-emerald-400/20 bg-[#031108] px-2.5 py-1.5 text-emerald-50 focus:outline-none focus:border-emerald-400"
              />
            </label>
            <label className="space-y-1 text-emerald-200/65">
              <span>Min Free Disk (GB)</span>
              <input
                type="number"
                min={1}
                max={200}
                value={settings.healthDiskMinGB}
                onChange={(e) => onUpdateSettings({ healthDiskMinGB: Number(e.target.value) || 15 })}
                className="w-full rounded-lg border border-emerald-400/20 bg-[#031108] px-2.5 py-1.5 text-emerald-50 focus:outline-none focus:border-emerald-400"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Persistent Global Custom Rules */}
      <section className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-emerald-50">
            Persistent Global Instructions
          </h2>
          <p className="text-xs text-emerald-200/60">
            Standing preferences automatically applied to every Skydive voice and screen session.
          </p>
        </div>

        <form onSubmit={handleAddRule} className="flex items-center gap-2">
          <input
            type="text"
            value={newRuleText}
            onChange={(e) => setNewRuleText(e.target.value)}
            placeholder="Add a rule, e.g. Always save file exports to Desktop\Reports"
            className="flex-1 bg-[#020a05] border border-emerald-400/20 rounded-lg px-3.5 py-2 text-xs text-emerald-50 placeholder:text-emerald-400/40 focus:outline-none focus:border-emerald-400"
          />
          <button
            type="submit"
            disabled={!newRuleText.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-400 text-[#021409] hover:bg-emerald-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Rule
          </button>
        </form>

        <div className="divide-y divide-emerald-400/10">
          {settings.customRules.length === 0 ? (
            <p className="text-xs text-emerald-300/45 py-3">
              No custom global rules configured.
            </p>
          ) : (
            settings.customRules.map((rule) => (
              <div
                key={rule.id}
                className="py-2.5 flex items-center justify-between gap-4 text-xs"
              >
                <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={() => handleToggleRule(rule.id)}
                    className="accent-emerald-400"
                  />
                  <span
                    className={`truncate ${
                      rule.enabled ? "text-emerald-100" : "text-emerald-400/40 line-through"
                    }`}
                  >
                    {rule.text}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(rule.id)}
                  className="p-1 text-emerald-400/50 hover:text-rose-400"
                  aria-label="Remove rule"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
