import React, { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Camera,
  Check,
  Copy,
  Crop,
  Eye,
  GripHorizontal,
  ImagePlus,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  Pause,
  Pin,
  PinOff,
  Play,
  Send,
  ShieldAlert,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import type {
  OverlaySettings,
  PendingDesktopAction,
  ShortcutBinding,
  TaskPlan,
  TranscriptItem,
  WorkflowProfileId,
} from "../types/skydive";
import type { VoiceConnectionState } from "../hooks/useSkydiveSession";
import { readImageFileAsBase64 } from "../utils/audio";
import { WORKFLOW_PROFILES } from "../utils/shortcuts";

interface FloatingOverlayProps {
  settings: OverlaySettings;
  shortcuts: ShortcutBinding[];
  voiceState: VoiceConnectionState;
  isMicMuted: boolean;
  isScreenSharing: boolean;
  isSystemAudioActive: boolean;
  isSendingQuery: boolean;
  micLevel: number;
  transcripts: TranscriptItem[];
  pendingAction: PendingDesktopAction | null;
  taskPlan: TaskPlan | null;
  onApproveAction: () => void;
  onDenyAction: () => void;
  onTogglePlanPause: () => void;
  onToggleTaskStep: (stepId: string) => void;
  onClearTaskPlan: () => void;
  onSavePlanAsMacro: (plan: TaskPlan) => void;
  onToggleVoice: () => void;
  onToggleMute: () => void;
  onPushToTalkChange: (talking: boolean) => void;
  onToggleScreenShare: () => void;
  onStartSnipRegion: () => void;
  onCaptureAndAsk: () => void;
  onSendPrompt: (
    text: string,
    customImage?: { base64: string; mimeType: string; dataUrl: string }
  ) => void;
  onUpdateSettings: (patch: Partial<OverlaySettings>) => void;
  onSelectProfile: (profileId: WorkflowProfileId) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

const TINT_RGBA: Record<OverlaySettings["acrylicTint"], string> = {
  obsidian: "13, 18, 28",
  slate: "22, 31, 46",
  graphite: "28, 30, 36",
};

export function FloatingOverlay({
  settings,
  shortcuts,
  voiceState,
  isMicMuted,
  isScreenSharing,
  isSystemAudioActive,
  isSendingQuery,
  micLevel,
  transcripts,
  pendingAction,
  taskPlan,
  onApproveAction,
  onDenyAction,
  onTogglePlanPause,
  onToggleTaskStep,
  onClearTaskPlan,
  onSavePlanAsMacro,
  onToggleVoice,
  onToggleMute,
  onPushToTalkChange,
  onToggleScreenShare,
  onStartSnipRegion,
  onCaptureAndAsk,
  onSendPrompt,
  onUpdateSettings,
  onSelectProfile,
  containerRef,
}: FloatingOverlayProps) {
  const [position, setPosition] = useState({ x: 32, y: 24 });
  const [promptText, setPromptText] = useState("");
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = transcriptBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcripts]);

  useEffect(() => {
    const clampPosition = () => {
      const container = containerRef.current;
      const panel = overlayRef.current;
      if (!container || !panel) return;
      const maxX = Math.max(12, container.clientWidth - panel.offsetWidth - 12);
      const maxY = Math.max(12, container.clientHeight - panel.offsetHeight - 12);
      setPosition((prev) => {
        const nx = Math.max(12, Math.min(maxX, prev.x));
        const ny = Math.max(12, Math.min(maxY, prev.y));
        if (nx === prev.x && ny === prev.y) return prev;
        return { x: nx, y: ny };
      });
    };

    clampPosition();
    const ro = new ResizeObserver(clampPosition);
    if (containerRef.current) ro.observe(containerRef.current);
    if (overlayRef.current) ro.observe(overlayRef.current);
    return () => ro.disconnect();
  }, [containerRef, settings.compactMode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (settings.clickThrough) return;
    if ((e.target as HTMLElement).closest("button, input, textarea, select")) return;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const container = containerRef.current;
    const panel = overlayRef.current;

    let nextX = dragStateRef.current.origX + dx;
    let nextY = dragStateRef.current.origY + dy;

    if (container && panel) {
      const maxX = Math.max(12, container.clientWidth - panel.offsetWidth - 12);
      const maxY = Math.max(12, container.clientHeight - panel.offsetHeight - 12);
      nextX = Math.max(12, Math.min(maxX, nextX));
      nextY = Math.max(12, Math.min(maxY, nextY));
    }

    setPosition({ x: nextX, y: nextY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.dragging) {
      dragStateRef.current.dragging = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          const parsed = await readImageFileAsBase64(blob);
          setAttachedImage(parsed);
          return;
        }
      }
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      const parsed = await readImageFileAsBase64(file);
      setAttachedImage(parsed);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.type.startsWith("image/")) {
      const parsed = await readImageFileAsBase64(file);
      setAttachedImage(parsed);
    }
    e.target.value = "";
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text =
      promptText.trim() || (attachedImage ? "Analyze this attached image." : "");
    if (!text) return;
    onSendPrompt(text, attachedImage ?? undefined);
    setPromptText("");
    setAttachedImage(null);
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
    } catch {
      if (window.skydiveDesktop) {
        await window.skydiveDesktop.writeClipboardText(text).catch(() => {});
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
      }
    }
  };

  const rgb = TINT_RGBA[settings.acrylicTint];
  const surfaceOpacity = Math.max(0.15, Math.min(1, settings.opacity));
  const compactShortcut = shortcuts.find((s) => s.id === "toggleCompactMode")?.combo;
  const lockShortcut = shortcuts.find((s) => s.id === "toggleClickThrough")?.combo;
  const activeProfileObj =
    WORKFLOW_PROFILES.find((p) => p.id === settings.activeProfile) ??
    WORKFLOW_PROFILES[0];

  const recentMessages = transcripts.slice(-4);

  return (
    <div
      ref={overlayRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragOver(false);
        }
      }}
      onDrop={handleDrop}
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        backgroundColor: `rgba(${rgb}, ${Math.min(0.88, Math.max(0.2, surfaceOpacity * 0.78)).toFixed(2)})`,
        backdropFilter: `blur(${Math.max(16, settings.backdropBlur)}px) saturate(205%) brightness(1.06)`,
        WebkitBackdropFilter: `blur(${Math.max(16, settings.backdropBlur)}px) saturate(205%) brightness(1.06)`,
        zIndex: settings.alwaysOnTop ? 40 : 10,
      }}
      className={`liquid-overlay-window hud-reticle-corners absolute top-0 left-0 rounded-[24px] border transition-shadow duration-200 ${
        settings.compactMode
          ? "w-[460px] max-w-[calc(100%-24px)]"
          : "w-[520px] max-w-[calc(100%-24px)]"
      } ${
        isDragOver
          ? "border-cyan-300 ring-2 ring-cyan-300/45"
          : settings.skydiveMode === "god"
          ? "border-cyan-200/30"
          : settings.alwaysOnTop
          ? "border-sky-300/35"
          : "border-white/20"
      } ${settings.clickThrough ? "pointer-events-none select-none ring-1 ring-amber-400/50" : ""}`}
    >
      {/* Drag Handle Header */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/12 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-xs font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            Skydive Overlay
          </span>
          <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
            {Math.round(settings.opacity * 100)}%
          </span>
          {settings.alwaysOnTop && (
            <span className="text-[11px] text-sky-400 whitespace-nowrap">
              · Pinned
            </span>
          )}
          {settings.clickThrough && (
            <span className="text-[11px] text-amber-400 whitespace-nowrap">
              · Click-through
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 pointer-events-auto">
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
            title={
              settings.godAutonomy === "full_auto"
                ? "God Mode: Full Admin Autonomy (Click to require approval on destructive actions)"
                : "God Mode: Confirm Destructive Actions (Click for Full Auto)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 mr-1 ${
              settings.godAutonomy === "full_auto"
                ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                : "bg-black/35 border border-amber-400/35 text-amber-200 hover:bg-amber-500/20"
            }`}
          >
            <Zap className="w-3 h-3 shrink-0" />
            {settings.godAutonomy === "full_auto" ? "God Auto" : "Safe Confirm"}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ alwaysOnTop: !settings.alwaysOnTop })}
            title="Toggle Always On Top"
            className={`p-1.5 rounded-md transition-colors ${
              settings.alwaysOnTop
                ? "text-sky-400 bg-sky-500/15 hover:bg-sky-500/25"
                : "text-slate-400 hover:text-slate-100 hover:bg-white/10"
            }`}
          >
            {settings.alwaysOnTop ? (
              <Pin className="w-3.5 h-3.5" />
            ) : (
              <PinOff className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ clickThrough: !settings.clickThrough })}
            title={`Toggle Click-Through (${lockShortcut || "Ctrl+Shift+L"})`}
            className={`p-1.5 rounded-md transition-colors ${
              settings.clickThrough
                ? "text-amber-400 bg-amber-500/20 hover:bg-amber-500/30"
                : "text-slate-400 hover:text-slate-100 hover:bg-white/10"
            }`}
          >
            {settings.clickThrough ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ compactMode: !settings.compactMode })}
            title={`Toggle Compact Mode (${compactShortcut || "Ctrl+Shift+M"})`}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/10 transition-colors"
          >
            {settings.compactMode ? (
              <Maximize2 className="w-3.5 h-3.5" />
            ) : (
              <Minimize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Primary Multimodal Action Bar */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onToggleVoice}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              voiceState === "live"
                ? "bg-sky-500 text-slate-950 hover:bg-sky-400"
                : voiceState === "connecting"
                ? "bg-sky-500/30 text-sky-200"
                : "bg-white/10 text-slate-100 hover:bg-white/15"
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            {voiceState === "live"
              ? "End Voice"
              : voiceState === "connecting"
              ? "Connecting..."
              : "Start Voice"}
          </button>

          {voiceState === "live" && settings.pushToTalk && (
            <button
              type="button"
              onPointerDown={() => onPushToTalkChange(true)}
              onPointerUp={() => onPushToTalkChange(false)}
              onPointerLeave={() => onPushToTalkChange(false)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors select-none whitespace-nowrap shrink-0 ${
                !isMicMuted
                  ? "bg-emerald-500 text-slate-950"
                  : "bg-white/10 text-slate-200 hover:bg-white/15"
              }`}
            >
              {!isMicMuted ? "Speaking..." : "Hold to Talk"}
            </button>
          )}

          {voiceState === "live" && !settings.pushToTalk && (
            <button
              type="button"
              onClick={onToggleMute}
              title="Mute or Unmute Mic"
              className={`p-1.5 rounded-lg text-xs transition-colors ${
                isMicMuted
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                  : "bg-white/10 text-slate-200 hover:bg-white/15"
              }`}
            >
              {isMicMuted ? (
                <MicOff className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleScreenShare}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isScreenSharing
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30"
                : "bg-white/10 text-slate-100 hover:bg-white/15"
            }`}
          >
            {isScreenSharing ? (
              <MonitorOff className="w-3.5 h-3.5" />
            ) : (
              <Monitor className="w-3.5 h-3.5" />
            )}
            {isScreenSharing ? "Stop Share" : "Share Screen"}
          </button>

          {isScreenSharing && (
            <>
              <button
                type="button"
                onClick={onStartSnipRegion}
                title="Snip a region of your shared screen (Ctrl+Shift+X)"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
              >
                <Crop className="w-3.5 h-3.5" />
                Snip
              </button>
              <button
                type="button"
                onClick={onCaptureAndAsk}
                title="Analyze current screen frame"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5" />
                Inspect
              </button>
            </>
          )}
        </div>

        {/* Live Audio Bar */}
        <div className="flex items-center gap-1 h-5 px-1.5 shrink-0" aria-label="Microphone level">
          {[0.25, 0.55, 0.9, 0.65, 0.35].map((weight, idx) => {
            const activeHeight =
              voiceState === "live" && !isMicMuted
                ? Math.max(4, Math.min(18, Math.round(4 + micLevel * 18 * weight)))
                : 4;
            return (
              <span
                key={idx}
                style={{ height: `${activeHeight}px` }}
                className={`w-1 rounded-full transition-all duration-100 ${
                  voiceState === "live" && !isMicMuted ? "bg-sky-400" : "bg-slate-600"
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Action Approval Guardrail Card */}
      {pendingAction && (
        <div className="mx-3.5 mb-2.5 p-3 rounded-lg border border-amber-400/45 bg-amber-500/10 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {pendingAction.highStakes
                  ? "Confirm High-Stakes Action"
                  : "Confirm Desktop Action"}
              </span>
            </div>
            <span className="font-mono text-[11px] text-amber-300">
              {pendingAction.actionType}
            </span>
          </div>
          <div className="text-xs text-slate-200">{pendingAction.summary}</div>
          <div className="text-[11px] text-slate-400">
            Target: {pendingAction.targetDescription}
            {typeof pendingAction.x === "number" && typeof pendingAction.y === "number"
              ? ` · (${Math.round(pendingAction.x)}, ${Math.round(pendingAction.y)})`
              : ""}
            {typeof pendingAction.endX === "number" && typeof pendingAction.endY === "number"
              ? ` → (${Math.round(pendingAction.endX)}, ${Math.round(pendingAction.endY)})`
              : ""}
            {pendingAction.textOrKeys ? ` · ${pendingAction.textOrKeys}` : ""}
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onDenyAction}
              className="px-3 py-1 rounded-md text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
            >
              Deny
            </button>
            <button
              type="button"
              onClick={onApproveAction}
              className="px-3 py-1 rounded-md text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
            >
              Approve &amp; Run
            </button>
          </div>
        </div>
      )}

      {/* Multi-Step Task Plan Queue */}
      {taskPlan && !settings.compactMode && (
        <div className="mx-3.5 mb-2.5 p-2.5 rounded-lg border border-white/10 bg-black/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200 truncate">
              {taskPlan.title}
              {taskPlan.paused ? " · Paused" : ""}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onTogglePlanPause}
                title={taskPlan.paused ? "Resume plan" : "Pause plan"}
                className="p-1 rounded text-slate-300 hover:bg-white/10"
              >
                {taskPlan.paused ? (
                  <Play className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Pause className="w-3 h-3 text-amber-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onSavePlanAsMacro(taskPlan)}
                title="Save workflow as 1-click macro"
                className="p-1 rounded text-slate-300 hover:bg-white/10"
              >
                <BookmarkPlus className="w-3 h-3 text-sky-400" />
              </button>
              <button
                type="button"
                onClick={onClearTaskPlan}
                title="Dismiss plan"
                className="p-1 rounded text-slate-400 hover:bg-white/10"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
          <div className="space-y-1 max-h-24 overflow-y-auto">
            {taskPlan.steps.map((step) => (
              <button
                key={step.id}
                type="button"
                onClick={() => onToggleTaskStep(step.id)}
                className="w-full text-left flex items-center gap-2 text-[11px] py-0.5 text-slate-300 hover:text-slate-100"
              >
                <span
                  className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                    step.status === "done"
                      ? "bg-emerald-500 border-emerald-400 text-slate-950"
                      : "border-white/25"
                  }`}
                >
                  {step.status === "done" && <Check className="w-2.5 h-2.5" />}
                </span>
                <span className={step.status === "done" ? "line-through text-slate-500" : ""}>
                  {step.title}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expanded Content */}
      {!settings.compactMode && (
        <div className="px-3.5 pb-3.5 space-y-2.5">
          {/* Workflow Profile Segmented Switcher & Inline Opacity */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/30 border border-white/10">
              {WORKFLOW_PROFILES.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onSelectProfile(prof.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    settings.activeProfile === prof.id
                      ? "bg-sky-500 text-slate-950"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {prof.name}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Eye className="w-3 h-3" />
              <input
                type="range"
                min={15}
                max={100}
                value={Math.round(settings.opacity * 100)}
                onChange={(e) =>
                  onUpdateSettings({ opacity: Number(e.target.value) / 100 })
                }
                aria-label="Overlay Window Transparency"
                className="skydive-slider w-20"
              />
            </div>
          </div>

          {/* Live Conversation Stream */}
          <div
            ref={transcriptBoxRef}
            className="max-h-40 overflow-y-auto space-y-2 pr-1 text-xs"
          >
            {recentMessages.length === 0 ? (
              <div className="py-2 space-y-2">
                <p className="text-slate-400 text-center">
                  Start Voice, paste a screenshot (Ctrl+V), or try a quick prompt:
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {activeProfileObj.quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => onSendPrompt(qp)}
                      className="px-2.5 py-1 rounded-md bg-white/5 border border-white/10 text-[11px] text-slate-300 hover:bg-white/10 transition-colors"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              recentMessages.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg px-2.5 py-2 leading-relaxed ${
                    item.role === "user"
                      ? "bg-sky-500/15 text-sky-100 border border-sky-400/20"
                      : item.role === "system"
                      ? "bg-white/5 text-slate-400"
                      : "bg-white/10 text-slate-100 border border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5 text-[11px] text-slate-400">
                    <span className="font-medium text-slate-300">
                      {item.role === "user"
                        ? "You"
                        : item.role === "assistant"
                        ? "Skydive"
                        : "Session"}
                      {item.hasScreenContext ? " · Visual context" : ""}
                    </span>
                    <div className="flex items-center gap-2">
                      {item.role === "assistant" && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText(item.id, item.text)}
                          title="Copy response"
                          className="text-slate-400 hover:text-slate-100"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                      <span className="font-mono tabular-nums">{item.timestamp}</span>
                    </div>
                  </div>
                  {item.imagePreviewUrl && (
                    <img
                      src={item.imagePreviewUrl}
                      alt="Captured screen or clipboard image"
                      referrerPolicy="no-referrer"
                      className="max-h-20 rounded border border-white/10 mb-1.5 object-contain"
                    />
                  )}
                  <p className="whitespace-pre-wrap">{item.text}</p>
                </div>
              ))
            )}
          </div>

          {/* Attached Image Preview */}
          {attachedImage && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/35 border border-sky-400/30 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={attachedImage.dataUrl}
                  alt="Attached screenshot"
                  referrerPolicy="no-referrer"
                  className="w-9 h-7 rounded object-cover border border-white/10"
                />
                <span className="text-slate-300 truncate">Image attached</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-1 text-slate-400 hover:text-slate-100"
                aria-label="Remove attached image"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick Prompt Bar */}
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFilePicked}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach image or paste screenshot with Ctrl+V"
              className="p-2 rounded-lg bg-black/35 border border-white/15 text-slate-300 hover:text-slate-100 hover:bg-white/10 transition-colors shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onPaste={handlePaste}
              placeholder={
                isScreenSharing
                  ? "Ask about your screen or paste image (Ctrl+V)..."
                  : "Ask Skydive or drop/paste screenshot..."
              }
              className="flex-1 bg-black/35 border border-white/15 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={(!promptText.trim() && !attachedImage) || isSendingQuery}
              className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-medium text-xs hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="text-[11px] text-slate-400 flex items-center justify-between pt-0.5">
            <span className="text-amber-300">
              God Mode ·{" "}
              {settings.godAutonomy === "full_auto"
                ? "Full Admin Autonomy"
                : "Confirm Destructive"}
              {isSystemAudioActive ? " · System audio mixed" : ""}
            </span>
            <span className="font-mono">Esc × 2 to halt</span>
          </div>
        </div>
      )}
    </div>
  );
}
