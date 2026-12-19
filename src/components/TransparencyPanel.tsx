import React, { useState } from "react";
import {
  Eye,
  Gauge,
  Layers,
  Lock,
  Mic,
  MousePointer2,
  Pin,
  Plus,
  ShieldCheck,
  Sliders,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import type {
  OverlaySettings,
  SkydivePacing,
  WorkflowProfileId,
} from "../types/skydive";
import { WORKFLOW_PROFILES } from "../utils/shortcuts";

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

export function TransparencyPanel({
  settings,
  isElectron,
  openAtLogin,
  onToggleOpenAtLogin,
  onUpdateSettings,
  onSelectProfile,
}: TransparencyPanelProps) {
  const [newRuleText, setNewRuleText] = useState("");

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
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="border-b border-white/10 pb-5 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Transparency, Pacing &amp; Guardrails
        </h1>
        <p className="text-sm text-slate-400">
          Configure Windows acrylic transparency, Skydive pacing speed, physical takeover detection, system audio capture, and persistent global rules.
        </p>
      </div>

      {/* Workflow Profiles Strip */}
      <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100">
            Workflow Profiles
          </h2>
          <p className="text-xs text-slate-400">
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
                    ? "border-sky-400 bg-sky-500/10"
                    : "border-white/10 bg-[#0B0F17] hover:border-white/25"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-100">
                    {profile.name}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {Math.round(profile.suggestedOpacity * 100)}%
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  {profile.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Window Transparency & Pacing Controls */}
        <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-6">
          <div className="flex items-center gap-2.5">
            <Eye className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Window Opacity &amp; Pacing
            </h2>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Window Transparency</span>
              <span className="font-mono tabular-nums text-sky-400 font-medium">
                {Math.round(settings.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={Math.round(settings.opacity * 100)}
              onChange={(e) =>
                onUpdateSettings({ opacity: Number(e.target.value) / 100 })
              }
              className="skydive-slider w-full"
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
                        ? "bg-sky-500 text-slate-950"
                        : "bg-[#0B0F17] border border-white/10 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Backdrop Blur Radius</span>
              <span className="font-mono tabular-nums text-slate-300">
                {settings.backdropBlur} px
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              value={settings.backdropBlur}
              onChange={(e) =>
                onUpdateSettings({ backdropBlur: Number(e.target.value) })
              }
              className="skydive-slider w-full"
            />
          </div>

          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <span className="text-xs text-slate-300 block">
              Windows Acrylic Tint
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "obsidian", label: "Obsidian" },
                  { id: "slate", label: "Cool Slate" },
                  { id: "graphite", label: "Graphite" },
                ] as const
              ).map((tint) => (
                <button
                  key={tint.id}
                  type="button"
                  onClick={() => onUpdateSettings({ acrylicTint: tint.id })}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    settings.acrylicTint === tint.id
                      ? "border-sky-400 bg-sky-500/15 text-sky-200"
                      : "border-white/10 bg-[#0B0F17] text-slate-300 hover:bg-white/5"
                  }`}
                >
                  {tint.label}
                </button>
              ))}
            </div>
          </div>

          {/* Skydive Pacing Control */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Gauge className="w-3.5 h-3.5 text-slate-400" />
              <span>Skydive Action &amp; Stream Pacing</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {PACING_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ pacing: opt.id })}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                    settings.pacing === opt.id
                      ? "border-sky-400 bg-sky-500/15 text-sky-100"
                      : "border-white/10 bg-[#0B0F17] text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {opt.detail}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <span className="text-xs text-slate-300 block">
              Screen Capture Mode (Windows Fix)
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "auto", label: "Auto", detail: "WebRTC → Snapshot" },
                  { id: "webrtc", label: "WebRTC Live", detail: "Full video stream" },
                  { id: "snapshot", label: "Snapshot", detail: "Bypass GPU/DXGI" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateSettings({ captureMode: m.id })}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                    settings.captureMode === m.id
                      ? "border-sky-400 bg-sky-500/15 text-sky-100"
                      : "border-white/10 bg-[#0B0F17] text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div className="text-xs font-medium">{m.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{m.detail}</div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Window Z-Order, Guardrails & Multimodal Preferences */}
        <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Safety Guardrails &amp; Audio Pipeline
            </h2>
          </div>

          <div className="divide-y divide-white/10">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  Require Action Approvals
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pause and ask before executing high-stakes clicks, drags, or hotkeys when Confirm Destructive is active.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    requireActionApproval: !settings.requireActionApproval,
                  })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.requireActionApproval
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.requireActionApproval ? "Required" : "High-Stakes Only"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  God Mode Autonomy
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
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
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.godAutonomy === "full_auto"
                    ? "bg-amber-400 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.godAutonomy === "full_auto"
                  ? "Full Auto"
                  : "Confirm Destructive"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <MousePointer2 className="w-3.5 h-3.5 text-slate-400" />
                  Physical Takeover Detection
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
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
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoTakeoverOnInput
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.autoTakeoverOnInput ? "Enabled" : "Off"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                  Capture System &amp; Meeting Audio
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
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
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.includeSystemAudio
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.includeSystemAudio ? "Included" : "Mic Only"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Pin className="w-3.5 h-3.5 text-slate-400" />
                  Always On Top
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Keep the Skydive overlay pinned above full-screen windows and IDE panes.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ alwaysOnTop: !settings.alwaysOnTop })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.alwaysOnTop
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.alwaysOnTop ? "Pinned" : "Unpinned"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Mic className="w-3.5 h-3.5 text-sky-400" />
                  Auto-Start Mic (Keep Active on Cursor Move)
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Automatically start listening on launch and keep your microphone active even after physical mouse movement pauses automation.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ autoStartMic: !settings.autoStartMic })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoStartMic
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.autoStartMic ? "Always Auto" : "Manual"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Mic className="w-3.5 h-3.5 text-slate-400" />
                  Push-to-Talk Mode
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Keep microphone muted until you hold Space or the Hold to Talk button.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ pushToTalk: !settings.pushToTalk })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.pushToTalk
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.pushToTalk ? "Push-to-Talk" : "Open Mic"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  Click-Through Mode
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Forward mouse clicks through the overlay directly to underlying Windows apps.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ clickThrough: !settings.clickThrough })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.clickThrough
                    ? "bg-amber-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.clickThrough ? "Locked" : "Interactive"}
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  Stream Screen Frames
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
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
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoSendScreenFrames
                    ? "bg-sky-500 text-slate-950"
                    : "bg-[#0B0F17] border border-white/10 text-slate-300"
                }`}
              >
                {settings.autoSendScreenFrames ? "Streaming" : "Manual Only"}
              </button>
            </div>

            {isElectron && (
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-100">
                    Start with Windows
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Launch Skydive automatically to the system tray on Windows sign-in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleOpenAtLogin}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    openAtLogin
                      ? "bg-sky-500 text-slate-950"
                      : "bg-[#0B0F17] border border-white/10 text-slate-300"
                  }`}
                >
                  {openAtLogin ? "Enabled" : "Disabled"}
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Volume2 className="w-3.5 h-3.5 text-slate-400" />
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
                      ? "bg-sky-500 text-slate-950"
                      : "bg-[#0B0F17] border border-white/10 text-slate-300 hover:bg-white/10"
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
      <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-5">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100">
            Wake Word, Offline Mode &amp; System Health Watchdog
          </h2>
          <p className="text-xs text-slate-400">
            Configure hands-free wake phrase detection, instant offline Windows commands, pre-write file diffs, and CPU/RAM/disk alert thresholds.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-100">Custom Wake Word</div>
                <div className="text-[11px] text-slate-400">
                  Listens quietly when mic is idle and starts Skydive on phrase match.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ wakeWordEnabled: !settings.wakeWordEnabled })}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.wakeWordEnabled
                    ? "bg-sky-500 text-slate-950"
                    : "bg-white/10 text-slate-300"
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
              className="w-full rounded-lg border border-white/10 bg-[#131924] px-3 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">Offline Local Commands</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ offlineCommandsEnabled: !settings.offlineCommandsEnabled })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.offlineCommandsEnabled
                    ? "bg-sky-500 text-slate-950"
                    : "bg-white/10 text-slate-300"
                }`}
              >
                {settings.offlineCommandsEnabled ? "Enabled" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">Diff Preview Before File Writes</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ diffPreviewBeforeWrite: !settings.diffPreviewBeforeWrite })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.diffPreviewBeforeWrite
                    ? "bg-sky-500 text-slate-950"
                    : "bg-white/10 text-slate-300"
                }`}
              >
                {settings.diffPreviewBeforeWrite ? "Enabled" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">Auto-Switch Profile by Active App</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ appContextAutoSwitch: !settings.appContextAutoSwitch })
                }
                className={`px-3 py-1 rounded-lg text-xs font-medium ${
                  settings.appContextAutoSwitch
                    ? "bg-sky-500 text-slate-950"
                    : "bg-white/10 text-slate-300"
                }`}
              >
                {settings.appContextAutoSwitch ? "Enabled" : "Off"}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-100">System Health Watchdog Alerts</div>
              <div className="text-[11px] text-slate-400">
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
                  ? "bg-sky-500 text-slate-950"
                  : "bg-white/10 text-slate-300"
              }`}
            >
              {settings.healthWatchdogEnabled ? "Active" : "Off"}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 text-slate-400">
              <span>CPU Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={settings.healthCpuThreshold}
                onChange={(e) => onUpdateSettings({ healthCpuThreshold: Number(e.target.value) || 90 })}
                className="w-full rounded-lg border border-white/10 bg-[#131924] px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>RAM Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={settings.healthRamThreshold}
                onChange={(e) => onUpdateSettings({ healthRamThreshold: Number(e.target.value) || 88 })}
                className="w-full rounded-lg border border-white/10 bg-[#131924] px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Min Free Disk (GB)</span>
              <input
                type="number"
                min={1}
                max={200}
                value={settings.healthDiskMinGB}
                onChange={(e) => onUpdateSettings({ healthDiskMinGB: Number(e.target.value) || 15 })}
                className="w-full rounded-lg border border-white/10 bg-[#131924] px-2.5 py-1.5 text-slate-100"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Persistent Global Custom Rules */}
      <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100">
            Persistent Global Instructions
          </h2>
          <p className="text-xs text-slate-400">
            Standing preferences automatically applied to every Skydive voice and screen session (e.g., default folders, preferred tools, or safety habits).
          </p>
        </div>

        <form onSubmit={handleAddRule} className="flex items-center gap-2">
          <input
            type="text"
            value={newRuleText}
            onChange={(e) => setNewRuleText(e.target.value)}
            placeholder="Add a rule, e.g. Always save file exports to Desktop\Reports"
            className="flex-1 bg-[#0B0F17] border border-white/10 rounded-lg px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={!newRuleText.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Rule
          </button>
        </form>

        <div className="divide-y divide-white/10">
          {settings.customRules.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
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
                    className="accent-sky-400"
                  />
                  <span
                    className={`truncate ${
                      rule.enabled ? "text-slate-200" : "text-slate-500 line-through"
                    }`}
                  >
                    {rule.text}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(rule.id)}
                  className="p-1 text-slate-500 hover:text-rose-400"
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
