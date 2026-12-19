import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  BookmarkPlus,
  Camera,
  Check,
  Copy,
  Crop,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  GripHorizontal,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Lock,
  Magnet,
  Mail,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Monitor,
  MonitorOff,
  Pause,
  Pin,
  PinOff,
  Play,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import type {
  ActivityPhase,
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
import { matchPlaybookForApp, type AppPlaybookAction } from "../utils/appPlaybooks";
import type { QuickToolTarget } from "./QuickCommandPalette";
import { DottedMatrixVisualizer } from "./DottedMatrixVisualizer";

interface FloatingOverlayProps {
  settings: OverlaySettings;
  shortcuts: ShortcutBinding[];
  voiceState: VoiceConnectionState;
  isMicMuted: boolean;
  isScreenSharing: boolean;
  isSystemAudioActive: boolean;
  isSendingQuery: boolean;
  micLevel: number;
  audioBandsRef?: React.RefObject<number[]>;
  visualsPaused?: boolean;
  transcripts: TranscriptItem[];
  pendingAction: PendingDesktopAction | null;
  taskPlan: TaskPlan | null;
  activityPhase?: ActivityPhase;
  runningCount?: number;
  pendingApprovalCount?: number;
  activeCommandSummary?: string;
  docked?: boolean;
  activityDockOpen?: boolean;
  onCycleSnapCorner?: () => void;
  onCollapseToOrb?: () => void;
  onOpenPreferences?: () => void;
  onOpenActivity?: () => void;
  onApproveAction: () => void;
  onDenyAction: () => void;
  onTogglePlanPause: () => void;
  onToggleTaskStep: (stepId: string) => void;
  onClearTaskPlan: () => void;
  onSavePlanAsMacro: (plan: TaskPlan) => void;
  onSteerTask?: (instruction: string) => void;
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
  activeForegroundApp?: { title: string; processName: string } | null;
  onOpenTool?: (target: QuickToolTarget) => void;
  onOpenPalette?: () => void;
  onRunPlaybookAction?: (action: AppPlaybookAction) => void;
  onUpdateSettings: (patch: Partial<OverlaySettings>) => void;
  onSelectProfile: (profileId: WorkflowProfileId) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

const TINT_RGBA: Record<OverlaySettings["acrylicTint"], string> = {
  obsidian: "2, 12, 6",
  slate: "4, 18, 10",
  graphite: "6, 16, 12",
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
  audioBandsRef,
  visualsPaused = false,
  transcripts,
  pendingAction,
  taskPlan,
  activityPhase = "idle",
  runningCount = 0,
  pendingApprovalCount = 0,
  activeCommandSummary,
  docked = false,
  activityDockOpen = false,
  onCycleSnapCorner,
  onCollapseToOrb,
  onOpenPreferences,
  onOpenActivity,
  onApproveAction,
  onDenyAction,
  onTogglePlanPause,
  onToggleTaskStep,
  onClearTaskPlan,
  onSavePlanAsMacro,
  onSteerTask,
  onToggleVoice,
  onToggleMute,
  onPushToTalkChange,
  onToggleScreenShare,
  onStartSnipRegion,
  onCaptureAndAsk,
  onSendPrompt,
  activeForegroundApp,
  onOpenTool,
  onOpenPalette,
  onRunPlaybookAction,
  onUpdateSettings,
  onSelectProfile,
  containerRef,
}: FloatingOverlayProps) {
  const [position, setPosition] = useState({ x: 32, y: 24 });
  const [promptText, setPromptText] = useState("");
  const [steerText, setSteerText] = useState("");
  const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);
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
    if (docked) return;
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
  }, [containerRef, docked, settings.compactMode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (docked || settings.clickThrough) return;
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
          try {
            const parsed = await readImageFileAsBase64(blob);
            setAttachedImage(parsed);
          } catch {
            setAttachedImage(null);
          }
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
      try {
        const parsed = await readImageFileAsBase64(file);
        setAttachedImage(parsed);
      } catch {
        setAttachedImage(null);
      }
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.type.startsWith("image/")) {
      try {
        const parsed = await readImageFileAsBase64(file);
        setAttachedImage(parsed);
      } catch {
        setAttachedImage(null);
      }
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
  const activePlaybook = matchPlaybookForApp(
    activeForegroundApp?.processName,
    activeForegroundApp?.title
  );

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
        transform: docked ? undefined : `translate3d(${position.x}px, ${position.y}px, 0)`,
        backgroundColor: `rgba(${rgb}, ${Math.min(0.56, Math.max(0.08, surfaceOpacity * 0.4)).toFixed(2)})`,
        backdropFilter: docked ? undefined : `blur(${Math.max(12, settings.backdropBlur)}px) saturate(165%) brightness(1.03)`,
        WebkitBackdropFilter: docked ? undefined : `blur(${Math.max(12, settings.backdropBlur)}px) saturate(165%) brightness(1.03)`,
        zIndex: settings.alwaysOnTop ? 40 : 10,
      }}
      className={`${
        docked
          ? "relative z-10 flex flex-col shrink-0"
          : "liquid-overlay-window absolute top-0 left-0 rounded-[20px]"
      } transition-shadow duration-200 ${
        settings.compactMode
          ? "w-[332px] max-w-[calc(100vw-32px)]"
          : "w-[380px] max-w-[calc(100vw-32px)]"
      } ${
        isDragOver ? "ring-1 ring-inset ring-emerald-300/60" : ""
      } ${settings.clickThrough ? "pointer-events-none select-none opacity-80" : ""}`}
    >
      {/* Drag Handle Header */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className={`flex items-center justify-between gap-2 px-2.5 py-2 bg-black/25 overflow-hidden ${
          docked ? "electron-drag" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
          <GripHorizontal className="w-3.5 h-3.5 text-emerald-400/75 shrink-0" />
          {voiceState === "live" && (
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                activityPhase === "awaiting_approval"
                  ? "bg-amber-300 animate-pulse"
                  : isMicMuted
                  ? "bg-rose-400/80"
                  : "bg-emerald-300 animate-pulse"
              }`}
            />
          )}
          <span className="font-mono text-[11.5px] font-semibold tracking-tight text-emerald-50 whitespace-nowrap truncate">
            Skydive
          </span>
          {settings.clickThrough && (
            <span className="text-[10px] text-amber-300 whitespace-nowrap shrink-0">
              · Lock
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0 pointer-events-auto">

          <button
            type="button"
            onClick={() => onUpdateSettings({ alwaysOnTop: !settings.alwaysOnTop })}
            title="Toggle Always On Top"
            className={`p-1 rounded-md transition-colors ${
              settings.alwaysOnTop
                ? "text-emerald-300 bg-emerald-500/20 hover:bg-emerald-500/30"
                : "text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15"
            }`}
          >
            {settings.alwaysOnTop ? (
              <Pin className="w-3 h-3" />
            ) : (
              <PinOff className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ clickThrough: !settings.clickThrough })}
            title={`Toggle Click-Through (${lockShortcut || "Ctrl+Shift+L"})`}
            className={`p-1 rounded-md transition-colors ${
              settings.clickThrough
                ? "text-amber-400 bg-amber-500/20 hover:bg-amber-500/30"
                : "text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15"
            }`}
          >
            {settings.clickThrough ? (
              <Lock className="w-3 h-3" />
            ) : (
              <Unlock className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ compactMode: !settings.compactMode })}
            title={`Toggle Compact Mode (${compactShortcut || "Ctrl+Shift+M"})`}
            className="p-1 rounded-md text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
          >
            {settings.compactMode ? (
              <Maximize2 className="w-3 h-3" />
            ) : (
              <Minimize2 className="w-3 h-3" />
            )}
          </button>

          {onCycleSnapCorner && (
            <button
              type="button"
              onClick={onCycleSnapCorner}
              title={`Snap corner: ${settings.snapCorner} (click to cycle)`}
              className="p-1 rounded-md text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
            >
              <Magnet className="w-3 h-3" />
            </button>
          )}

          {onCollapseToOrb && (
            <button
              type="button"
              onClick={onCollapseToOrb}
              title="Collapse to floating phosphor dot"
              className="p-1 rounded-md text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
            >
              <Minus className="w-3 h-3" />
            </button>
          )}

          {onOpenTool && (
            <button
              type="button"
              onClick={() => setToolsDrawerOpen((v) => !v)}
              title="Quick-switch tools (Apps, Office, Google, God, Palette)"
              className={`p-1 rounded-md transition-colors ${
                toolsDrawerOpen
                  ? "text-emerald-200 bg-emerald-500/25 hover:bg-emerald-500/35"
                  : "text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15"
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
            </button>
          )}

          {onOpenPreferences && (
            <button
              type="button"
              onClick={onOpenPreferences}
              title="Preferences & Tools (Office, Google, Hub, God Mode, Shortcuts)"
              className="p-1 rounded-md text-emerald-300/60 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Quick Tool Switcher (no modal hunting) */}
      {toolsDrawerOpen && onOpenTool && (
        <div className="px-2.5 py-1.5 bg-black/40 border-b border-emerald-400/10 flex flex-wrap items-center gap-1">
          {onOpenPalette && (
            <button
              type="button"
              onClick={() => {
                setToolsDrawerOpen(false);
                onOpenPalette();
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 text-[10px] font-medium text-emerald-100 hover:bg-emerald-500/30"
            >
              Ctrl+K
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("apps");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-emerald-100 hover:bg-emerald-500/20"
          >
            <LayoutGrid className="w-2.5 h-2.5 text-emerald-300" />
            Apps
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("office");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-emerald-100 hover:bg-emerald-500/20"
          >
            <FileSpreadsheet className="w-2.5 h-2.5 text-cyan-300" />
            Office
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("google");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-emerald-100 hover:bg-emerald-500/20"
          >
            <Mail className="w-2.5 h-2.5 text-sky-300" />
            Google
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("god");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-amber-200 hover:bg-amber-500/20"
          >
            <Zap className="w-2.5 h-2.5 text-amber-300" />
            God
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("routines");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-emerald-100 hover:bg-emerald-500/20"
          >
            Routines
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsDrawerOpen(false);
              onOpenTool("shortcuts");
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-emerald-100 hover:bg-emerald-500/20"
          >
            Keys
          </button>
          {settings.compactMode && (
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
              title="Toggle Safe Auto vs Full Auto autonomy mode"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                settings.godAutonomy === "full_auto"
                  ? "bg-amber-400 text-[#140e00] hover:bg-amber-300"
                  : "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
              }`}
            >
              <Zap className="w-2.5 h-2.5" />
              {settings.godAutonomy === "full_auto" ? "Full Auto" : "Safe Auto"}
            </button>
          )}
        </div>
      )}

      {/* Primary Multimodal Action Bar */}
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={onToggleVoice}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              voiceState === "live"
                ? "bg-emerald-400 text-[#021409] hover:bg-emerald-300 shadow-[0_0_16px_-2px_rgba(34,245,130,0.65)]"
                : voiceState === "connecting"
                ? "bg-emerald-500/30 text-emerald-100"
                : "bg-emerald-400/20 text-emerald-100 hover:bg-emerald-400/30 shadow-[0_0_12px_-4px_rgba(34,245,130,0.45)]"
            }`}
          >
            <Mic className="w-3 h-3" />
            {voiceState === "live"
              ? "End"
              : voiceState === "connecting"
              ? "..."
              : "Voice"}
          </button>

          {voiceState === "live" && settings.pushToTalk && (
            <button
              type="button"
              onPointerDown={() => onPushToTalkChange(true)}
              onPointerUp={() => onPushToTalkChange(false)}
              onPointerLeave={() => onPushToTalkChange(false)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors select-none whitespace-nowrap shrink-0 ${
                !isMicMuted
                  ? "bg-emerald-400 text-[#021409]"
                  : "bg-black/35 text-emerald-100 hover:bg-emerald-500/20"
              }`}
            >
              {!isMicMuted ? "Live" : "Talk"}
            </button>
          )}

          {voiceState === "live" && !settings.pushToTalk && (
            <button
              type="button"
              onClick={onToggleMute}
              title="Mute or Unmute Mic"
              className={`p-1 rounded-lg text-xs transition-colors ${
                isMicMuted
                  ? "bg-rose-500/25 text-rose-200"
                  : "bg-black/30 text-emerald-200 hover:bg-emerald-500/20"
              }`}
            >
              {isMicMuted ? (
                <MicOff className="w-3 h-3" />
              ) : (
                <Mic className="w-3 h-3" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleScreenShare}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              isScreenSharing
                ? "bg-emerald-500/30 text-emerald-100 hover:bg-emerald-500/40"
                : "bg-black/30 text-emerald-100 hover:bg-emerald-500/20"
            }`}
          >
            {isScreenSharing ? (
              <MonitorOff className="w-3 h-3" />
            ) : (
              <Monitor className="w-3 h-3" />
            )}
            {isScreenSharing ? "Stop" : "Screen"}
          </button>

          {isScreenSharing && (
            <>
              <button
                type="button"
                onClick={onStartSnipRegion}
                title="Snip a region of your shared screen (Ctrl+Shift+X)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-black/30 text-emerald-100 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
              >
                <Crop className="w-3 h-3" />
                Snip
              </button>
              <button
                type="button"
                onClick={onCaptureAndAsk}
                title="Analyze current screen frame"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-black/30 text-emerald-100 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-3 h-3" />
                Eye
              </button>
            </>
          )}
        </div>

        {/* Interactive Real-FFT Dotted-Matrix Sound Visualizer */}
        <DottedMatrixVisualizer
          level={micLevel}
          bandsRef={audioBandsRef}
          active={voiceState === "live"}
          muted={isMicMuted}
          phase={activityPhase}
          glow={settings.matrixGlow}
          cols={settings.compactMode ? 10 : 14}
          rows={5}
          paused={visualsPaused}
          className={`${settings.compactMode ? "w-[58px]" : "w-[74px]"} h-[20px] shrink-0`}
        />
      </div>

      {/* Compact Live Execution Status Strip (shown only when Activity side tab is collapsed) */}
      {onOpenActivity && !activityDockOpen && (activityPhase !== "idle" || runningCount > 0 || pendingApprovalCount > 0) && (
        <button
          type="button"
          onClick={onOpenActivity}
          className={`mx-2.5 mb-1.5 px-2.5 py-1 rounded-lg flex items-center justify-between gap-2 text-[10px] transition-colors text-left ${
            activityPhase === "awaiting_approval"
              ? "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
              : activityPhase === "running"
              ? "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
              : activityPhase === "thinking"
              ? "bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
              : "bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20"
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {activityPhase === "running" ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : (
              <Activity className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate font-medium">
              {activityPhase === "awaiting_approval"
                ? `Waiting approval (${pendingApprovalCount}) — open Activity`
                : activityPhase === "running"
                ? activeCommandSummary || `Running ${runningCount} command${runningCount === 1 ? "" : "s"}`
                : activityPhase === "thinking"
                ? "Thinking..."
                : "Speaking..."}
            </span>
          </span>
          <span className="shrink-0 opacity-80 whitespace-nowrap">View →</span>
        </button>
      )}

      {/* Action Approval Guardrail Card */}
      {pendingAction && (
        <div className="mx-2.5 mb-2 p-2.5 rounded-lg bg-amber-500/15 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {pendingAction.highStakes
                  ? "Confirm High-Stakes Action"
                  : pendingAction.actionType === "clipboardAction"
                  ? "Confirm Clipboard Write"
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
          </div>
          {(pendingAction.clipboardText || pendingAction.textOrKeys) && (
            <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] text-emerald-50 bg-black/45 rounded p-2 max-h-24 overflow-y-auto">
              {(pendingAction.clipboardText || pendingAction.textOrKeys || "").slice(0, 600)}
            </pre>
          )}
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
          {onSteerTask && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = steerText.trim();
                if (!trimmed) return;
                onSteerTask(trimmed);
                setSteerText("");
              }}
              className="flex items-center gap-1.5 pt-1 border-t border-amber-400/15"
            >
              <input
                type="text"
                value={steerText}
                onChange={(e) => setSteerText(e.target.value)}
                placeholder="Redirect instead (keeps progress)..."
                className="flex-1 min-w-0 bg-black/45 border border-amber-400/20 rounded-md px-2 py-1 text-[10.5px] text-emerald-50 placeholder:text-amber-200/45 focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                disabled={!steerText.trim()}
                className="px-2 py-1 rounded-md text-[10.5px] font-semibold bg-amber-500/25 text-amber-100 hover:bg-amber-500/35 disabled:opacity-40 transition-colors shrink-0"
              >
                Steer
              </button>
            </form>
          )}
        </div>
      )}

      {/* Multi-Step Task Plan Queue */}
      {taskPlan && !settings.compactMode && (
        <div className="mx-2.5 mb-2 p-2 rounded-lg bg-black/30 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-emerald-100 truncate">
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
                <BookmarkPlus className="w-3 h-3 text-emerald-400" />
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
          {onSteerTask && !pendingAction && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = steerText.trim();
                if (!trimmed) return;
                onSteerTask(trimmed);
                setSteerText("");
              }}
              className="flex items-center gap-1.5 pt-1 border-t border-emerald-400/12"
            >
              <input
                type="text"
                value={steerText}
                onChange={(e) => setSteerText(e.target.value)}
                placeholder="Steer mid-task (e.g., use dark theme)..."
                className="flex-1 min-w-0 bg-black/45 border border-emerald-400/20 rounded-md px-2 py-1 text-[10.5px] text-emerald-50 placeholder:text-emerald-300/45 focus:outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={!steerText.trim()}
                className="px-2 py-1 rounded-md text-[10.5px] font-semibold bg-emerald-400/20 text-emerald-100 hover:bg-emerald-400/30 disabled:opacity-40 transition-colors shrink-0"
              >
                Steer
              </button>
            </form>
          )}
        </div>
      )}

      {/* Expanded Content */}
      {!settings.compactMode && (
        <div className="px-2.5 pb-2.5 space-y-2">
          {/* Workflow Profile Segmented Switcher & Inline Opacity */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-black/30 overflow-x-auto">
              {WORKFLOW_PROFILES.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onSelectProfile(prof.id)}
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-medium transition-colors whitespace-nowrap ${
                    settings.activeProfile === prof.id
                      ? "bg-emerald-400 text-[#021409] font-semibold"
                      : "text-emerald-300/75 hover:text-emerald-100"
                  }`}
                >
                  {prof.name.split(" ")[0]}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 text-[10px] text-emerald-300/75 shrink-0">
              <Eye className="w-2.5 h-2.5" />
              <input
                type="range"
                min={15}
                max={100}
                value={Math.round(settings.opacity * 100)}
                onChange={(e) =>
                  onUpdateSettings({ opacity: Number(e.target.value) / 100 })
                }
                style={
                  {
                    "--fill-pct": `${(((Math.round(settings.opacity * 100) - 15) / 85) * 100).toFixed(1)}%`,
                    "--glow-amt": String(Math.max(0.25, Math.min(1.5, settings.matrixGlow))),
                  } as React.CSSProperties
                }
                aria-label="Overlay Window Transparency"
                className="skydive-slider w-16"
              />
            </div>
          </div>

          {/* Live Conversation Stream */}
          <div
            ref={transcriptBoxRef}
            className="max-h-28 overflow-y-auto space-y-1.5 pr-1 text-[11px]"
          >
            {recentMessages.length === 0 ? (
              <div className="py-1.5 space-y-1.5">
                <p className="text-emerald-200/80 text-center font-mono text-[10px] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                  Voice, Ctrl+V image, or quick prompt:
                </p>
                <div className="flex flex-wrap justify-center gap-1">
                  {activeProfileObj.quickPrompts.slice(0, 3).map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => onSendPrompt(qp)}
                      className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-[10px] text-emerald-100 hover:bg-emerald-500/28 transition-colors"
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
                  className={`rounded-lg px-2 py-1.5 leading-snug ${
                    item.role === "user"
                      ? "bg-emerald-500/20 text-emerald-50"
                      : item.role === "system"
                      ? "bg-black/25 text-emerald-300/75"
                      : "bg-black/35 text-emerald-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5 text-[9.5px] text-emerald-300/70">
                    <span className="font-medium text-emerald-200">
                      {item.role === "user"
                        ? "You"
                        : item.role === "assistant"
                        ? "Skydive"
                        : "Session"}
                      {item.hasScreenContext ? " · Visual" : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {item.role === "assistant" && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText(item.id, item.text)}
                          title="Copy response"
                          className="text-emerald-300/65 hover:text-emerald-100"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-2.5 h-2.5 text-emerald-300" />
                          ) : (
                            <Copy className="w-2.5 h-2.5" />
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
                      className="max-h-16 rounded mb-1 object-contain"
                    />
                  )}
                  <p className="whitespace-pre-wrap">{item.text}</p>
                  {Array.isArray(item.sources) && item.sources.length > 0 && (
                    <div className="mt-1.5 pt-1 border-t border-emerald-400/15 flex flex-wrap gap-1">
                      {item.sources
                        .filter((s) => /^https?:\/\//i.test(s.url))
                        .slice(0, 4)
                        .map((src) => {
                          let label = src.title || src.url;
                          if (!src.title) {
                            try {
                              label = new URL(src.url).hostname.replace(/^www\./i, "");
                            } catch {
                              label = src.url;
                            }
                          }
                          return (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={src.url}
                              className="inline-flex items-center gap-1 max-w-[160px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-[9.5px] font-mono text-emerald-200 hover:bg-emerald-500/30 hover:text-emerald-50 transition-colors"
                            >
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{label}</span>
                            </a>
                          );
                        })}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Attached Image Preview */}
          {attachedImage && (
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-black/40 text-[10.5px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <img
                  src={attachedImage.dataUrl}
                  alt="Attached screenshot"
                  referrerPolicy="no-referrer"
                  className="w-8 h-6 rounded object-cover"
                />
                <span className="text-emerald-100 truncate">Image attached</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-0.5 text-emerald-300/70 hover:text-emerald-100"
                aria-label="Remove attached image"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Active App Playbook Smart Actions */}
          {onRunPlaybookAction && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <span className="text-[9.5px] font-mono uppercase tracking-wider text-emerald-400/75 shrink-0 pr-0.5">
                {activePlaybook.appName}
              </span>
              {activePlaybook.actions.slice(0, 3).map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => onRunPlaybookAction(act)}
                  title={act.combo ? `${act.description} (${act.combo})` : act.description}
                  className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-[9.5px] text-emerald-100 hover:bg-emerald-500/30 transition-colors whitespace-nowrap shrink-0"
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}

          {/* Quick Prompt Bar */}
          <form onSubmit={handleSubmit} className="flex items-center gap-1">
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
              className="p-1.5 rounded-lg bg-black/30 text-emerald-200 hover:text-emerald-50 hover:bg-emerald-500/20 transition-colors shrink-0"
            >
              <ImagePlus className="w-3 h-3" />
            </button>
            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onPaste={handlePaste}
              placeholder={
                isScreenSharing
                  ? "Ask screen / Ctrl+V..."
                  : "Ask Skydive..."
              }
              className="flex-1 min-w-0 bg-black/35 rounded-lg px-2.5 py-1 text-[11px] text-emerald-50 placeholder:text-emerald-400/55 focus:outline-none focus:bg-black/50"
            />
            <button
              type="submit"
              disabled={(!promptText.trim() && !attachedImage) || isSendingQuery}
              className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-emerald-400 text-[#021409] font-semibold text-[11px] hover:bg-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-3 h-3" />
            </button>
          </form>

          <div className="text-[9.5px] text-emerald-300/70 flex items-center justify-between pt-0.5 gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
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
                    ? "Full Auto active — click to switch to Safe Auto (prompt on risky actions)"
                    : "Safe Auto active — click to switch to Full Auto"
                }
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  settings.godAutonomy === "full_auto"
                    ? "bg-amber-400 text-[#140e00] hover:bg-amber-300"
                    : "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                }`}
              >
                <Zap className="w-2.5 h-2.5 shrink-0" />
                {settings.godAutonomy === "full_auto" ? "Full Auto" : "Safe Auto · Risky Prompt"}
              </button>
              {isSystemAudioActive && (
                <span className="text-emerald-300/75 whitespace-nowrap shrink-0">· Audio</span>
              )}
            </div>
            <span className="font-mono whitespace-nowrap shrink-0">Esc×2 halt</span>
          </div>
        </div>
      )}
    </div>
  );
}
