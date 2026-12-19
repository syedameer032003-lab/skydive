import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityCategory,
  ActivityPhase,
  ActivityStatus,
  DesktopActionType,
  ExecutionActivityItem,
  GodActionLogEntry,
  GodToolName,
  MemoryEntry,
  OverlaySettings,
  PendingDesktopAction,
  PendingFileDiff,
  ScreenAnnotation,
  SearchSource,
  SkydivePacing,
  TaskPlan,
  TranscriptItem,
  UiElementInfo,
  WorkspaceToolName,
} from "../types/skydive";
import {
  executeWorkspaceTool,
  isMutatingWorkspaceCall,
  summarizeWorkspaceCall,
} from "../services/googleWorkspace";
import { isRiskyInputHotkey } from "../utils/appPlaybooks";
import {
  base64Pcm16ToAudioBuffer,
  captureVideoFrameBase64,
  computeRmsLevel,
  float32ToPcm16Base64,
  type NormalizedCropRect,
} from "../utils/audio";
import { matchOfflineCommand } from "../utils/offlineCommands";
import { cleanSpeechTranscript } from "../utils/speechCleanup";
import { playSynthCue } from "../utils/synthSfx";

const AUDIT_STORAGE_KEY = "skydive_audit_log_v1";

function loadInitialAuditLog(): GodActionLogEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GodActionLogEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
  } catch {
    return [];
  }
}

export type VoiceConnectionState = "idle" | "connecting" | "live" | "error";

export interface AskQueryOptions {
  includeScreen?: boolean;
  cropRect?: NormalizedCropRect;
  systemInstructionOverride?: string;
  customImage?: {
    base64: string;
    mimeType: string;
    dataUrl?: string;
  };
}

const PACING_INTERVAL_MS: Record<SkydivePacing, number> = {
  deliberate: 1800,
  balanced: 1000,
  // Live API video frames should stay at <= 1 FPS
  fastest: 1000,
};

const VALID_ACTION_TYPES = new Set<DesktopActionType>([
  "move",
  "hover",
  "click",
  "doubleClick",
  "tripleClick",
  "rightClick",
  "middleClick",
  "drag",
  "scroll",
  "scrollHorizontal",
  "type",
  "hotkey",
  "launch",
  "focusWindow",
  "releaseAll",
]);

function buildEffectiveInstruction(
  settings: OverlaySettings,
  memories: MemoryEntry[] = []
): string {
  const modeGuidance =
    settings.godAutonomy === "full_auto"
      ? "Mode: COMPLETE AUTONOMOUS ASSISTANT (Full Permissions). You have full desktop, shell, process, file (auto-backed-up), UI Automation, active window OCR, clipboard, system control, persistent memory, Office COM, Outlook, universal file engine, and Google Workspace tools. SELF-HEALING RULE: Always check stdout/stderr/exitCode after every action. If any step fails or hits an error, immediately diagnose the cause, switch to an alternative method (e.g. PowerShell ↔ CMD, different flags, fileSystemOp, uiAutomation, or installing/fixing what is missing), retry until the job succeeds, verify the final state, and show the exact output. Never paste/type code into Notepad or chatboxes unless explicitly requested."
      : "Mode: AUTONOMOUS ASSISTANT (Confirm Destructive Actions). Execute safe desktop, shell, inspection, Office read/context, UI Automation findElements, window, and read actions directly. Always check outputs, diagnose any error, try alternative methods until resolved, and show the exact final output. Mark destructive shell commands or high-stakes actions with destructive=true / highStakes=true. Never paste/type code into Notepad or chatboxes unless explicitly requested.";

  const pacingGuidance =
    settings.pacing === "deliberate"
      ? "Action Speed (Mouse/Typing): Deliberate — move and type cautiously, explain step by step."
      : settings.pacing === "fastest"
      ? "Action Speed (Mouse/Typing): Fastest — execute mouse/key actions immediately with minimal delay."
      : "Action Speed (Mouse/Typing): Balanced — natural human speed.";

  const modelSpeed = settings.modelSpeed || "balanced";
  const modelSpeedGuidance =
    modelSpeed === "turbo"
      ? "Model Speed: Turbo — respond ultra-concisely, skip unnecessary narration, and start safe tool calls immediately while speaking."
      : modelSpeed === "deep"
      ? "Model Speed: Deep — think carefully before acting, double-check target coordinates/outputs, and verify each step thoroughly."
      : "Model Speed: Balanced — balance fast execution with concise verification.";

  const activeRules = settings.customRules
    .filter((r) => r.enabled && r.text.trim().length > 0)
    .map((r) => `- ${r.text.trim()}`)
    .join("\n");

  const memoryBlock =
    memories.length > 0
      ? `Long-Term Memory:\n${memories
          .slice(0, 30)
          .map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
          .join("\n")}`
      : "";

  return [
    settings.systemInstruction.trim(),
    modeGuidance,
    pacingGuidance,
    modelSpeedGuidance,
    activeRules ? `Global User Rules:\n${activeRules}` : "",
    memoryBlock,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function normalizeAnnotationPayload(
  raw: Record<string, unknown>,
  displayId?: string
): ScreenAnnotation {
  const shapeRaw = String(raw.shape || "box").toLowerCase();
  const shape: ScreenAnnotation["shape"] =
    shapeRaw === "circle" ||
    shapeRaw === "arrow" ||
    shapeRaw === "pin" ||
    shapeRaw === "callout" ||
    shapeRaw === "freehand"
      ? shapeRaw
      : "box";
  const colorRaw = String(raw.color || "sky").toLowerCase();
  const color: ScreenAnnotation["color"] =
    colorRaw === "amber" || colorRaw === "emerald" || colorRaw === "rose"
      ? colorRaw
      : "sky";

  const rawPoints = Array.isArray(raw.points) ? raw.points : undefined;
  const points = rawPoints
    ? rawPoints
        .map((pt) => {
          const obj = pt as { x?: unknown; y?: unknown };
          const px = Number(obj?.x);
          const py = Number(obj?.y);
          if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
          return {
            x: Math.max(0, Math.min(1000, px)),
            y: Math.max(0, Math.min(1000, py)),
          };
        })
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .slice(0, 120)
    : undefined;

  const rawX = Number(raw.x);
  const rawY = Number(raw.y);
  const rawW = Number(raw.width);
  const rawH = Number(raw.height);

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    shape,
    x: Math.max(0, Math.min(980, Number.isFinite(rawX) ? rawX : 100)),
    y: Math.max(0, Math.min(980, Number.isFinite(rawY) ? rawY : 100)),
    width: Math.max(36, Math.min(900, Number.isFinite(rawW) ? rawW : 140)),
    height: Math.max(36, Math.min(900, Number.isFinite(rawH) ? rawH : 90)),
    label: String(raw.label || "Here"),
    color,
    stepNumber:
      typeof raw.stepNumber === "number" && Number.isFinite(raw.stepNumber)
        ? Math.max(1, Math.round(raw.stepNumber))
        : undefined,
    points: points && points.length >= 2 ? points : undefined,
    displayId,
    createdAt: Date.now(),
  };
}

interface UseSkydiveSessionResult {
  voiceState: VoiceConnectionState;
  isMicMuted: boolean;
  isScreenSharing: boolean;
  isSystemAudioActive: boolean;
  isSendingQuery: boolean;
  micLevel: number;
  screenResolution: string | null;
  framesSentCount: number;
  errorMessage: string | null;
  haltedBanner: string | null;
  transcripts: TranscriptItem[];
  annotations: ScreenAnnotation[];
  pendingAction: PendingDesktopAction | null;
  pendingFileDiff: PendingFileDiff | null;
  taskPlan: TaskPlan | null;
  godActionLog: GodActionLogEntry[];
  activityFeed: ExecutionActivityItem[];
  activityPhase: ActivityPhase;
  liveThoughtText: string;
  runningCount: number;
  pendingApprovalCount: number;
  audioBandsRef: React.RefObject<number[]>;
  activeWindowInfo: { title: string; processName: string } | null;
  screenVideoRef: React.RefObject<HTMLVideoElement | null>;
  startVoiceSession: () => Promise<void>;
  stopVoiceSession: () => void;
  toggleMicMute: () => void;
  setMicMuted: (muted: boolean) => void;
  startScreenShare: (electronSourceId?: string, displayId?: string) => Promise<void>;
  stopScreenShare: () => void;
  sendAskQuery: (prompt: string, options?: AskQueryOptions) => Promise<void>;
  approvePendingAction: () => Promise<void>;
  denyPendingAction: () => void;
  approvePendingFileDiff: () => Promise<void>;
  rejectPendingFileDiff: () => void;
  runDirectGodTool: (
    toolName: GodToolName,
    args: Record<string, unknown>,
    summary?: string
  ) => Promise<{
    ok: boolean;
    message: string;
    stdout?: string;
    stderr?: string;
    elements?: UiElementInfo[];
  }>;
  clearGodActionLog: () => void;
  clearActivityFeed: () => void;
  cancelActivityItem: (id: string) => void;
  emergencyHalt: (reason?: string, opts?: { keepMicActive?: boolean }) => void;
  toggleTaskPlanPause: () => void;
  toggleTaskStepStatus: (stepId: string) => void;
  clearTaskPlan: () => void;
  steerActiveTask: (instruction: string) => void;
  addManualAnnotation: (annotation: Omit<ScreenAnnotation, "id" | "createdAt">) => void;
  removeAnnotation: (id: string) => void;
  clearAnnotations: () => void;
  clearTranscripts: () => void;
  dismissError: () => void;
}

export interface SkydiveSessionExtensions {
  memories?: MemoryEntry[];
  onMemoryTool?: (args: Record<string, unknown>) => { ok: boolean; message: string };
  onVoiceTranscript?: (text: string) => void;
}

export function useSkydiveSession(
  settings: OverlaySettings,
  extensions: SkydiveSessionExtensions = {}
): UseSkydiveSessionResult {
  const [voiceState, setVoiceState] = useState<VoiceConnectionState>("idle");
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isSystemAudioActive, setIsSystemAudioActive] = useState(false);
  const [isSendingQuery, setIsSendingQuery] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [screenResolution, setScreenResolution] = useState<string | null>(null);
  const [framesSentCount, setFramesSentCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [haltedBanner, setHaltedBanner] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const [annotations, setAnnotations] = useState<ScreenAnnotation[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingDesktopAction | null>(null);
  const [pendingFileDiff, setPendingFileDiff] = useState<PendingFileDiff | null>(null);
  const [taskPlan, setTaskPlan] = useState<TaskPlan | null>(null);
  const [godActionLog, setGodActionLog] = useState<GodActionLogEntry[]>(loadInitialAuditLog);
  const [activityFeed, setActivityFeed] = useState<ExecutionActivityItem[]>([]);
  const [liveThoughtText, setLiveThoughtText] = useState<string>("");
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [queuedApprovalCount, setQueuedApprovalCount] = useState<number>(0);
  const [activeInputOps, setActiveInputOps] = useState<number>(0);
  const [activeWindowInfo, setActiveWindowInfo] = useState<{
    title: string;
    processName: string;
  } | null>(null);
  const activeWindowInfoRef = useRef<{ title: string; processName: string } | null>(null);
  activeWindowInfoRef.current = activeWindowInfo;
  const manualVoiceStopRef = useRef<boolean>(false);
  const lastAutoStartAttemptRef = useRef<number>(0);
  const extensionsRef = useRef(extensions);
  extensionsRef.current = extensions;

  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainNodeRef = useRef<GainNode | null>(null);
  const audioBandsRef = useRef<number[]>(new Array(14).fill(0));
  const fftTimerRef = useRef<number | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micGainNodeRef = useRef<GainNode | null>(null);
  const systemAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const systemAudioGainNodeRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const frameTimerRef = useRef<number | null>(null);
  const fallbackPollTimerRef = useRef<number | null>(null);
  const activeDisplayIdRef = useRef<string | undefined>(undefined);
  const sessionAttemptIdRef = useRef<number>(0);
  const screenAttemptIdRef = useRef<number>(0);
  const userTurnOpenRef = useRef<boolean>(false);
  const assistantTurnOpenRef = useRef<boolean>(false);
  const haltedBannerTimerRef = useRef<number | null>(null);
  const lastMicLevelRef = useRef<number>(0);
  const micPermissionDeniedRef = useRef<boolean>(false);
  const pendingActionRef = useRef<PendingDesktopAction | null>(null);
  pendingActionRef.current = pendingAction;
  const pendingActionQueueRef = useRef<PendingDesktopAction[]>([]);
  const pendingFileDiffRef = useRef<PendingFileDiff | null>(null);
  pendingFileDiffRef.current = pendingFileDiff;

  const isMicMutedRef = useRef(isMicMuted);
  isMicMutedRef.current = isMicMuted;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const effectiveInstruction = useMemo(
    () => buildEffectiveInstruction(settings, extensions.memories),
    [extensions.memories, settings]
  );

  const effectiveInstructionRef = useRef(effectiveInstruction);
  effectiveInstructionRef.current = effectiveInstruction;

  const voiceStateRef = useRef(voiceState);
  voiceStateRef.current = voiceState;

  const appendOrUpdateTranscript = useCallback(
    (
      role: "user" | "assistant" | "system",
      text: string,
      appendToLast = false,
      hasScreenContext = false,
      imagePreviewUrl?: string,
      sources?: SearchSource[]
    ) => {
      if (!text.trim()) return;
      setTranscripts((prev) => {
        if (appendToLast && prev.length > 0 && prev[prev.length - 1].role === role) {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          updated[updated.length - 1] = {
            ...last,
            text: last.text + text,
            ...(sources && sources.length > 0 ? { sources } : {}),
          };
          return updated;
        }
        return [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            role,
            text: text.trimStart(),
            timestamp: nowTime(),
            hasScreenContext,
            imagePreviewUrl,
            ...(sources && sources.length > 0 ? { sources } : {}),
          },
        ];
      });
    },
    []
  );

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    setIsSpeaking(false);
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
  }, []);

  const cleanupMediaAndSocket = useCallback(() => {
    sessionAttemptIdRef.current += 1;
    userTurnOpenRef.current = false;
    assistantTurnOpenRef.current = false;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    if (micGainNodeRef.current) {
      try {
        micGainNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      micGainNodeRef.current = null;
    }
    if (systemAudioSourceRef.current) {
      try {
        systemAudioSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioSourceRef.current = null;
    }
    if (systemAudioGainNodeRef.current) {
      try {
        systemAudioGainNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioGainNodeRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    stopPlaybackQueue();
    if (fftTimerRef.current !== null) {
      window.clearInterval(fftTimerRef.current);
      fftTimerRef.current = null;
    }
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;
    if (outputGainNodeRef.current) {
      try {
        outputGainNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      outputGainNodeRef.current = null;
    }
    audioBandsRef.current.fill(0);
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    lastMicLevelRef.current = 0;
    setMicLevel(0);
    setIsMicMuted(settingsRef.current.pushToTalk);
    pendingActionQueueRef.current = [];
    pendingActionRef.current = null;
    pendingFileDiffRef.current = null;
    setPendingAction(null);
    setPendingFileDiff(null);
    setQueuedApprovalCount(0);
    setActiveInputOps(0);
    setIsThinking(false);
    setLiveThoughtText("");
  }, [stopPlaybackQueue]);

  const stopVoiceSession = useCallback(() => {
    manualVoiceStopRef.current = true;
    const wasActive = voiceStateRef.current === "live";
    cleanupMediaAndSocket();
    setVoiceState("idle");
    if (wasActive) {
      playSynthCue("voiceDisconnect", settingsRef.current.soundEffectsEnabled);
    }
  }, [cleanupMediaAndSocket]);

  // Sync mid-session instruction, autonomy, pacing, and custom rules
  useEffect(() => {
    if (
      voiceState === "live" &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "contextUpdate",
            systemInstruction: effectiveInstruction,
          })
        );
      } catch {
        // Ignore send errors on closing WebSocket
      }
    }
  }, [effectiveInstruction, voiceState]);

  useEffect(() => {
    if (settings.pushToTalk) {
      setIsMicMuted(true);
    } else {
      setIsMicMuted(false);
    }
  }, [settings.pushToTalk]);

  // Enable/disable Electron physical cursor takeover monitor ONLY when Skydive
  // is actively executing desktop input (never during idle voice chat — moving
  // the user's mouse freely while talking must not trigger takeover/releaseAll).
  useEffect(() => {
    if (!window.skydiveDesktop) return;
    const shouldMonitor = settings.autoTakeoverOnInput && activeInputOps > 0;
    window.skydiveDesktop.setTakeoverMonitor(shouldMonitor).catch(() => {});
  }, [activeInputOps, settings.autoTakeoverOnInput]);

  useEffect(() => {
    if (micGainNodeRef.current) {
      micGainNodeRef.current.gain.value = isMicMuted ? 0 : 1;
    }
  }, [isMicMuted]);

  // Load persistent Electron audit log on mount when available
  useEffect(() => {
    if (!window.skydiveDesktop?.getAuditLog) return;
    window.skydiveDesktop
      .getAuditLog()
      .then((entries) => {
        if (Array.isArray(entries) && entries.length > 0) {
          setGodActionLog(entries.slice(0, 100));
        }
      })
      .catch(() => {});
  }, []);

  const recordGodAction = useCallback(
    (tool: string, summary: string, ok: boolean, output: string) => {
      const entry: GodActionLogEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowTime(),
        tool,
        summary,
        ok,
        output,
      };
      setGodActionLog((prev) => {
        const next = [entry, ...prev.slice(0, 99)];
        try {
          localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      window.skydiveDesktop?.appendAuditLog?.(entry).catch(() => {});
    },
    []
  );

  const classifyActivityCategory = useCallback((tool: string): ActivityCategory => {
    if (tool === "runShell") return "shell";
    if (tool === "manageProcess") return "process";
    if (tool === "fileSystemOp" || tool === "universalFile") return "file";
    if (tool === "clipboardAction") return "clipboard";
    if (tool === "uiAutomation" || tool === "ocrActiveWindow") return "ui";
    if (tool.startsWith("office")) return "office";
    if (tool === "webSearch") return "search";
    if (tool.startsWith("workspace") || tool === "outlookAction" || tool === "memoryAction") {
      return "workspace";
    }
    return "desktop";
  }, []);

  const formatCommandOrArgs = useCallback((tool: string, args?: Record<string, unknown>, textOrKeys?: string): string => {
    if (!args) return textOrKeys || tool;
    if (tool === "runShell") {
      const shellPrefix = args.shell ? `[${String(args.shell)}] ` : "";
      return `${shellPrefix}${String(args.command || "")}`.trim();
    }
    if (tool === "clipboardAction") {
      const op = String(args.operation || "read");
      if (op === "write") {
        const txt = String(args.text ?? "");
        return `Write ${txt.length} chars to clipboard:\n${txt.slice(0, 600)}${txt.length > 600 ? "\n..." : ""}`;
      }
      return "Read current Windows clipboard text";
    }
    if (typeof args.command === "string" && args.command.trim()) {
      return args.command;
    }
    if (typeof textOrKeys === "string" && textOrKeys.trim()) {
      return textOrKeys;
    }
    try {
      const serialized = JSON.stringify(args, null, 2);
      return serialized.length > 900 ? `${serialized.slice(0, 900)}\n...` : serialized;
    } catch {
      return tool;
    }
  }, []);

  const startActivityItem = useCallback(
    (item: {
      id?: string;
      callId?: string;
      tool: string;
      status: ActivityStatus;
      summary: string;
      commandOrArgs: string;
      target?: string;
    }): string => {
      const id = item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry: ExecutionActivityItem = {
        id,
        callId: item.callId,
        tool: item.tool,
        category: classifyActivityCategory(item.tool),
        status: item.status,
        summary: item.summary,
        commandOrArgs: item.commandOrArgs,
        target: item.target,
        startedAt: Date.now(),
        startedTime: nowTime(),
      };
      setActivityFeed((prev) => [entry, ...prev.slice(0, 149)]);
      return id;
    },
    [classifyActivityCategory]
  );

  const updateActivityItem = useCallback(
    (
      match: { id?: string; callId?: string },
      patch: Partial<ExecutionActivityItem>
    ) => {
      if (patch.status === "completed") {
        playSynthCue("commandDone", settingsRef.current.soundEffectsEnabled);
      } else if (patch.status === "failed") {
        playSynthCue("error", settingsRef.current.soundEffectsEnabled);
      }
      setActivityFeed((prev) =>
        prev.map((entry) => {
          const isMatch =
            (match.id && entry.id === match.id) ||
            (match.callId && entry.callId === match.callId);
          if (!isMatch) return entry;
          const next = { ...entry, ...patch };
          if (
            (patch.status === "completed" ||
              patch.status === "failed" ||
              patch.status === "cancelled") &&
            !next.endedAt
          ) {
            const endedAt = Date.now();
            next.endedAt = endedAt;
            next.durationMs = Math.max(0, endedAt - entry.startedAt);
          }
          return next;
        })
      );
    },
    []
  );

  const getActiveAppProfileMode = useCallback((): "trusted" | "confirm_all" | "readonly" | null => {
    const info = activeWindowInfoRef.current;
    const profiles = settingsRef.current.perAppProfiles;
    if (!info || !profiles || profiles.length === 0) return null;
    const haystack = `${info.processName || ""} ${info.title || ""}`.toLowerCase();
    for (const p of profiles) {
      if (!p.enabled) continue;
      const needle = p.appMatch.trim().toLowerCase();
      if (needle && haystack.includes(needle)) {
        return p.mode;
      }
    }
    return null;
  }, []);

  const runDirectGodTool = useCallback(
    async (
      toolName: GodToolName,
      args: Record<string, unknown>,
      summary?: string,
      existingCallId?: string
    ): Promise<{
      ok: boolean;
      message: string;
      stdout?: string;
      stderr?: string;
      exitCode?: number;
      elements?: UiElementInfo[];
    }> => {
      const label = summary || `${toolName}`;
      let activityId: string | undefined;
      if (existingCallId) {
        updateActivityItem(
          { callId: existingCallId },
          { status: "running", startedAt: Date.now(), startedTime: nowTime() }
        );
      } else {
        activityId = startActivityItem({
          tool: toolName,
          status: "running",
          summary: label,
          commandOrArgs: formatCommandOrArgs(toolName, args),
          target: String(args.path || args.target || args.shell || "Windows OS"),
        });
      }
      const match = existingCallId ? { callId: existingCallId } : { id: activityId };

      if (!window.skydiveDesktop?.executeGodAction) {
        const previewMsg =
          "Browser preview cannot run native Windows Admin calls directly — install Skydive Desktop (.exe) with Admin privileges to execute on your PC.";
        recordGodAction(toolName, label, false, previewMsg);
        updateActivityItem(match, {
          status: "failed",
          output: previewMsg,
          stderr: previewMsg,
        });
        return { ok: false, message: previewMsg };
      }
      try {
        const res = await window.skydiveDesktop.executeGodAction({ toolName, args });
        recordGodAction(toolName, label, Boolean(res.ok), res.message);
        updateActivityItem(match, {
          status: res.ok ? "completed" : "failed",
          output: res.message,
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: (res as { exitCode?: number }).exitCode,
        });
        return res;
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : "God Mode execution failed.";
        recordGodAction(toolName, label, false, errMsg);
        updateActivityItem(match, {
          status: "failed",
          output: errMsg,
          stderr: errMsg,
        });
        return { ok: false, message: errMsg };
      }
    },
    [formatCommandOrArgs, recordGodAction, startActivityItem, updateActivityItem]
  );

  const executeApprovedAction = useCallback(
    async (action: PendingDesktopAction) => {
      if (action.actionType === "clipboardAction") {
        const text = action.clipboardText ?? action.textOrKeys ?? "";
        updateActivityItem(
          { callId: action.callId },
          { status: "running", startedAt: Date.now(), startedTime: nowTime() }
        );
        let ok = true;
        let result = "";
        try {
          if (window.skydiveDesktop) {
            await window.skydiveDesktop.writeClipboardText(text);
          } else {
            await navigator.clipboard.writeText(text);
          }
          result = `Copied ${text.length} characters to Windows clipboard.`;
        } catch (err: unknown) {
          ok = false;
          result =
            err instanceof Error ? `Clipboard error: ${err.message}` : "Clipboard access denied.";
        }
        recordGodAction("clipboardAction", action.summary, ok, result);
        updateActivityItem(
          { callId: action.callId },
          { status: ok ? "completed" : "failed", output: result, stderr: ok ? undefined : result }
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: action.callId,
                name: "clipboardAction",
                result,
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        appendOrUpdateTranscript("system", result, false);
        return;
      }

      if (action.workspaceToolName) {
        updateActivityItem(
          { callId: action.callId },
          { status: "running", startedAt: Date.now(), startedTime: nowTime() }
        );
        let res: { ok: boolean; message: string };
        const wTool = action.workspaceToolName;
        const wArgs = action.workspaceArgs || {};
        try {
          if (wTool === "outlookAction") {
            if (!window.skydiveDesktop?.outlookAction) {
              res = { ok: false, message: "Local Outlook requires the Skydive Windows desktop app." };
            } else {
              const out = await window.skydiveDesktop.outlookAction({
                operation: String(wArgs.operation || "listInbox") as
                  | "listInbox"
                  | "listCalendar"
                  | "draftEmail"
                  | "sendEmail",
                to: typeof wArgs.to === "string" ? wArgs.to : undefined,
                subject: typeof wArgs.subject === "string" ? wArgs.subject : undefined,
                body: typeof wArgs.body === "string" ? wArgs.body : undefined,
                maxResults: Number(wArgs.maxResults || 10),
              });
              res = {
                ok: out.ok,
                message:
                  out.items && out.items.length > 0
                    ? `${out.message}\n${out.items.map((i) => JSON.stringify(i)).join("\n")}`
                    : out.message,
              };
            }
          } else if (wTool === "ocrActiveWindow") {
            if (!window.skydiveDesktop?.ocrActiveWindow) {
              res = { ok: false, message: "Active window OCR requires the Windows desktop app." };
            } else {
              const ocr = await window.skydiveDesktop.ocrActiveWindow();
              res = {
                ok: ocr.ok,
                message: ocr.ok
                  ? `[${ocr.engine || "OCR"}] ${ocr.windowTitle || ""}:\n${ocr.text.slice(0, 3500)}`
                  : ocr.message || "OCR returned no text.",
              };
            }
          } else if (wTool === "memoryAction") {
            res = extensionsRef.current.onMemoryTool
              ? extensionsRef.current.onMemoryTool(wArgs)
              : { ok: false, message: "Long-term memory handler not available." };
          } else if (
            wTool === "officeContext" ||
            wTool === "officeWord" ||
            wTool === "officeExcel" ||
            wTool === "officePowerPoint"
          ) {
            if (!window.skydiveDesktop?.officeAction) {
              res = {
                ok: false,
                message:
                  "Live Microsoft Office COM control requires the Skydive Windows desktop app.",
              };
            } else {
              const target =
                wTool === "officeContext"
                  ? "context"
                  : wTool === "officeWord"
                  ? "word"
                  : wTool === "officeExcel"
                  ? "excel"
                  : "powerpoint";
              const op =
                target === "context" ? "context" : String(wArgs.operation || "status");
              const out = await window.skydiveDesktop.officeAction({
                target,
                op,
                args: wArgs,
              });
              const extra = out.data ? `\n${JSON.stringify(out.data, null, 2).slice(0, 4000)}` : "";
              res = {
                ok: Boolean(out.ok),
                message: `${out.message || (out.ok ? "Office command succeeded." : "Office command failed.")}${extra}`,
              };
            }
          } else if (wTool === "universalFile") {
            if (!window.skydiveDesktop?.fileEngineAction) {
              res = {
                ok: false,
                message:
                  "Local file engine requires the Skydive Windows desktop app. You can still drag-and-drop files in the Office tab for browser inspection and CSV/JSON conversion.",
              };
            } else {
              const out = await window.skydiveDesktop.fileEngineAction({
                operation: String(wArgs.operation || "inspect") as
                  | "detectTools"
                  | "inspect"
                  | "docxFindReplace"
                  | "listArchive"
                  | "extractArchive"
                  | "createArchive"
                  | "convertFile"
                  | "organizeFolder",
                path: typeof wArgs.path === "string" ? wArgs.path : undefined,
                destination:
                  typeof wArgs.destination === "string" ? wArgs.destination : undefined,
                toFormat: typeof wArgs.toFormat === "string" ? wArgs.toFormat : undefined,
                find: typeof wArgs.find === "string" ? wArgs.find : undefined,
                replace: typeof wArgs.replace === "string" ? wArgs.replace : undefined,
                dryRun: typeof wArgs.dryRun === "boolean" ? wArgs.dryRun : true,
              });
              const details: string[] = [out.message || (out.ok ? "Done." : "Failed.")];
              if (out.validation) details.push(`Validation: ${out.validation.summary}`);
              if (out.tools) details.push(`Tools: ${JSON.stringify(out.tools)}`);
              if (out.entries && out.entries.length > 0) {
                details.push(
                  out.entries
                    .slice(0, 40)
                    .map((e) => (typeof e === "string" ? e : `${e.isDirectory ? "[DIR]" : "     "} ${e.name}`))
                    .join("\n")
                );
              }
              if (out.plan && out.plan.length > 0) {
                details.push(
                  out.plan
                    .slice(0, 30)
                    .map((p) => `${p.file} -> ${p.category}/`)
                    .join("\n")
                );
              }
              if (out.preview) details.push(out.preview.slice(0, 3000));
              res = { ok: Boolean(out.ok), message: details.join("\n") };
            }
          } else {
            res = await executeWorkspaceTool(wTool, wArgs);
          }
        } catch (err: unknown) {
          res = {
            ok: false,
            message: err instanceof Error ? err.message : `Tool ${wTool} failed unexpectedly.`,
          };
        }
        recordGodAction(wTool, action.summary, res.ok, res.message);
        updateActivityItem(
          { callId: action.callId },
          {
            status: res.ok ? "completed" : "failed",
            output: res.message,
            stdout: res.ok ? res.message : undefined,
            stderr: res.ok ? undefined : res.message,
          }
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: action.callId,
                name: wTool,
                result: res.message,
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        appendOrUpdateTranscript("system", `${wTool}: ${res.message}`, false);
        return;
      }

      if (action.godToolName) {
        const res = await runDirectGodTool(
          action.godToolName,
          action.godArgs || {},
          action.summary,
          action.callId
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: action.callId,
                name: action.godToolName,
                result:
                  res.elements && res.elements.length > 0
                    ? `${res.message}\n${res.elements
                        .slice(0, 25)
                        .map((e) => `[${e.controlType}] "${e.name}" @ (${e.x},${e.y})`)
                        .join("\n")}`
                    : res.message,
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        appendOrUpdateTranscript("system", `God Mode (${action.godToolName}): ${res.message}`, false);
        return;
      }

      updateActivityItem(
        { callId: action.callId },
        { status: "running", startedAt: Date.now(), startedTime: nowTime() }
      );
      let resultText = `Approved and executed ${action.actionType}: ${action.summary}`;
      let ok = true;
      if (window.skydiveDesktop) {
        setActiveInputOps((n) => n + 1);
        try {
          const res = await window.skydiveDesktop.executeDesktopAction({
            actionType: action.actionType as DesktopActionType,
            x: action.x,
            y: action.y,
            endX: action.endX,
            endY: action.endY,
            scrollDelta: action.scrollDelta,
            horizontal: action.horizontal,
            clickModifiers: action.clickModifiers,
            typingMode: action.typingMode,
            fallbackTargetName: action.fallbackTargetName,
            textOrKeys: action.textOrKeys,
            smooth: true,
            displayId: activeDisplayIdRef.current,
          });
          ok = res.ok;
          resultText = res.message;
        } catch (err: unknown) {
          ok = false;
          resultText =
            err instanceof Error
              ? `Desktop action failed: ${err.message}`
              : "Desktop action failed.";
        } finally {
          setActiveInputOps((n) => Math.max(0, n - 1));
        }
      }

      recordGodAction(action.actionType, action.summary, ok, resultText);
      updateActivityItem(
        { callId: action.callId },
        {
          status: ok ? "completed" : "failed",
          output: resultText,
          stdout: ok ? resultText : undefined,
          stderr: ok ? undefined : resultText,
        }
      );
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "toolResponse",
              callId: action.callId,
              name: "proposeDesktopAction",
              result: resultText,
            })
          );
        } catch {
          // Ignore closed socket
        }
      }
      appendOrUpdateTranscript("system", `Action confirmed: ${resultText}`, false);
    },
    [appendOrUpdateTranscript, recordGodAction, runDirectGodTool, updateActivityItem]
  );

  const enqueuePendingAction = useCallback((next: PendingDesktopAction) => {
    playSynthCue("approvalNeeded", settingsRef.current.soundEffectsEnabled);
    if (!pendingActionRef.current) {
      pendingActionRef.current = next;
      setPendingAction(next);
    } else {
      pendingActionQueueRef.current.push(next);
      setQueuedApprovalCount(pendingActionQueueRef.current.length);
    }
  }, []);

  const shiftNextPendingAction = useCallback(() => {
    const next = pendingActionQueueRef.current.shift() ?? null;
    pendingActionRef.current = next;
    setPendingAction(next);
    setQueuedApprovalCount(pendingActionQueueRef.current.length);
  }, []);

  const handleClipboardToolCall = useCallback(
    async (callId: string, args: Record<string, unknown>) => {
      if (!settingsRef.current.controlPermissions?.allowClipboardSync) {
        const blockedMsg = "Clipboard access is disabled in Computer Control Permissions.";
        const blockedId = startActivityItem({
          callId,
          tool: "clipboardAction",
          status: "cancelled",
          summary: blockedMsg,
          commandOrArgs: formatCommandOrArgs("clipboardAction", args),
          target: "Windows Clipboard",
        });
        updateActivityItem({ id: blockedId }, { output: blockedMsg });
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({ type: "toolResponse", callId, name: "clipboardAction", result: blockedMsg })
            );
          } catch {
            // Ignore closed socket
          }
        }
        return;
      }
      const op = String(args.operation || "read").toLowerCase();
      if (op === "write") {
        // Never silently overwrite the user's clipboard with code/text in voice mode.
        // Always require explicit user approval first.
        const text = String(args.text ?? "");
        const clipAction: PendingDesktopAction = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          callId,
          actionType: "clipboardAction",
          summary: `Copy ${text.length} characters to Windows clipboard`,
          targetDescription: "Windows Clipboard",
          textOrKeys: text.length > 260 ? `${text.slice(0, 260)}...` : text,
          clipboardText: text,
          highStakes: false,
          requiresApproval: true,
        };
        startActivityItem({
          callId,
          tool: "clipboardAction",
          status: "awaiting_approval",
          summary: clipAction.summary,
          commandOrArgs: formatCommandOrArgs("clipboardAction", args),
          target: "Windows Clipboard",
        });
        enqueuePendingAction(clipAction);
        return;
      }

      const activityId = startActivityItem({
        callId,
        tool: "clipboardAction",
        status: "running",
        summary: "Read text from Windows clipboard",
        commandOrArgs: "Read current Windows clipboard text",
        target: "Windows Clipboard",
      });
      let ok = true;
      let result = "";
      try {
        const clipText = window.skydiveDesktop
          ? await window.skydiveDesktop.readClipboardText()
          : await navigator.clipboard.readText();
        result = clipText
          ? `Clipboard contents:\n${clipText.slice(0, 4000)}`
          : "Clipboard is currently empty.";
        appendOrUpdateTranscript("system", "Read text from clipboard.", false);
      } catch (err: unknown) {
        ok = false;
        result =
          err instanceof Error ? `Clipboard error: ${err.message}` : "Clipboard access denied.";
      }

      updateActivityItem(
        { id: activityId },
        { status: ok ? "completed" : "failed", output: result, stderr: ok ? undefined : result }
      );

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "toolResponse",
              callId,
              name: "clipboardAction",
              result,
            })
          );
        } catch {
          // Ignore closed socket
        }
      }
    },
    [appendOrUpdateTranscript, enqueuePendingAction, formatCommandOrArgs, startActivityItem, updateActivityItem]
  );

  const handleWebSearchToolCall = useCallback(
    async (callId: string, args: Record<string, unknown>) => {
      const query = String(args.query || "").trim();
      const purpose = typeof args.purpose === "string" ? args.purpose.trim() : "";

      if (!settingsRef.current.controlPermissions?.allowWebSearch) {
        const blockedMsg =
          "Web Search is disabled in Computer Control Permissions. Ask the user to enable Real-Time Web Search in Preferences if live verification is needed.";
        const blockedId = startActivityItem({
          callId,
          tool: "webSearch",
          status: "cancelled",
          summary: "Blocked: Web Search disabled",
          commandOrArgs: query || "(empty query)",
          target: "webSearch",
        });
        updateActivityItem({ id: blockedId }, { output: blockedMsg });
        recordGodAction("webSearch", `Blocked search: ${query || "empty"}`, false, blockedMsg);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({ type: "toolResponse", callId, name: "webSearch", result: blockedMsg })
            );
          } catch {
            // Ignore closed socket
          }
        }
        return;
      }

      if (!query) {
        const emptyMsg = "Web Search failed: empty query provided.";
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({ type: "toolResponse", callId, name: "webSearch", result: emptyMsg })
            );
          } catch {
            // Ignore closed socket
          }
        }
        return;
      }

      const activityId = startActivityItem({
        callId,
        tool: "webSearch",
        status: "running",
        summary: `Search: ${query.slice(0, 72)}`,
        commandOrArgs: purpose ? `[${purpose}] ${query}` : query,
        target: "Google Search",
      });

      let ok = false;
      let resultText = "";
      let sources: SearchSource[] = [];

      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query,
            purpose: purpose || undefined,
            allowWebSearch: true,
          }),
        });
        const raw = await res.text();
        let data: {
          ok?: boolean;
          answer?: string;
          sources?: SearchSource[];
          error?: string;
        } = {};
        try {
          data = JSON.parse(raw);
        } catch {
          data = { error: raw || "Non-JSON response from /api/search." };
        }
        if (!res.ok) {
          throw new Error(data.error || `Search failed with status ${res.status}`);
        }
        ok = true;
        sources = Array.isArray(data.sources) ? data.sources : [];
        const answer = (data.answer || "No search summary returned.").trim();
        const sourceLines = sources.map((s, idx) => `${idx + 1}. ${s.title ? `${s.title} — ` : ""}${s.url}`);
        resultText = sourceLines.length
          ? `${answer}\n\nSources:\n${sourceLines.join("\n")}`
          : answer;
        appendOrUpdateTranscript(
          "system",
          `Verified via live search: "${query}"`,
          false,
          false,
          undefined,
          sources
        );
      } catch (err: unknown) {
        ok = false;
        resultText = err instanceof Error ? `Web Search error: ${err.message}` : "Live web search failed.";
      }

      updateActivityItem(
        { id: activityId },
        {
          status: ok ? "completed" : "failed",
          output: resultText,
          stderr: ok ? undefined : resultText,
        }
      );
      recordGodAction("webSearch", `Search: ${query.slice(0, 72)}`, ok, resultText);

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "toolResponse",
              callId,
              name: "webSearch",
              result: resultText,
            })
          );
        } catch {
          // Ignore closed socket
        }
      }
    },
    [appendOrUpdateTranscript, recordGodAction, startActivityItem, updateActivityItem]
  );

  const approvePendingAction = useCallback(async () => {
    const action = pendingActionRef.current;
    if (!action) return;
    shiftNextPendingAction();
    await executeApprovedAction(action);
  }, [executeApprovedAction, shiftNextPendingAction]);

  const approvePendingFileDiff = useCallback(async () => {
    const diff = pendingFileDiffRef.current;
    if (!diff) return;
    pendingFileDiffRef.current = null;
    setPendingFileDiff(null);
    const res = await runDirectGodTool(
      "fileSystemOp",
      diff.godArgs,
      `Write ${diff.filePath}`,
      diff.callId
    );
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "toolResponse",
            callId: diff.callId,
            name: "fileSystemOp",
            result: res.message,
          })
        );
      } catch {
        // Ignore closed socket
      }
    }
    appendOrUpdateTranscript("system", `Applied file edit: ${diff.filePath}`, false);
  }, [appendOrUpdateTranscript, runDirectGodTool]);

  const rejectPendingFileDiff = useCallback(() => {
    const diff = pendingFileDiffRef.current;
    if (!diff) return;
    pendingFileDiffRef.current = null;
    setPendingFileDiff(null);
    updateActivityItem(
      { callId: diff.callId },
      { status: "cancelled", output: "Cancelled after diff review." }
    );
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "toolResponse",
            callId: diff.callId,
            name: "fileSystemOp",
            result: "User cancelled file overwrite after reviewing diff preview.",
          })
        );
      } catch {
        // Ignore closed socket
      }
    }
    appendOrUpdateTranscript("system", `Cancelled overwrite: ${diff.filePath}`, false);
  }, [appendOrUpdateTranscript, updateActivityItem]);

  const denyPendingAction = useCallback(() => {
    const action = pendingActionRef.current;
    if (!action) return;
    shiftNextPendingAction();
    updateActivityItem(
      { callId: action.callId },
      { status: "cancelled", output: "Denied by user." }
    );
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "toolResponse",
            callId: action.callId,
            name:
              action.workspaceToolName ||
              action.godToolName ||
              (action.actionType === "clipboardAction"
                ? "clipboardAction"
                : "proposeDesktopAction"),
            result: "User denied this action. Do not perform it.",
          })
        );
      } catch {
        // Ignore closed socket
      }
    }
    appendOrUpdateTranscript("system", `Action cancelled: ${action.summary}`, false);
  }, [appendOrUpdateTranscript, shiftNextPendingAction, updateActivityItem]);

  const cancelActivityItem = useCallback(
    (id: string) => {
      const target = activityFeed.find((item) => item.id === id);
      if (!target) return;
      if (
        target.status !== "running" &&
        target.status !== "queued" &&
        target.status !== "awaiting_approval"
      ) {
        return;
      }

      if (target.callId) {
        if (pendingActionRef.current?.callId === target.callId) {
          shiftNextPendingAction();
        } else {
          const idx = pendingActionQueueRef.current.findIndex(
            (a) => a.callId === target.callId
          );
          if (idx >= 0) {
            pendingActionQueueRef.current.splice(idx, 1);
            setQueuedApprovalCount(pendingActionQueueRef.current.length);
          }
        }
        if (pendingFileDiffRef.current?.callId === target.callId) {
          pendingFileDiffRef.current = null;
          setPendingFileDiff(null);
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: target.callId,
                name: target.tool,
                result: "Cancelled by user from Activity terminal.",
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
      }
      if (target.category === "desktop") {
        void window.skydiveDesktop?.releaseAllInputs?.();
      }
      updateActivityItem(
        { id },
        { status: "cancelled", output: "Cancelled / killed by user." }
      );
    },
    [activityFeed, shiftNextPendingAction, updateActivityItem]
  );

  const emergencyHalt = useCallback(
    (
      reason = "Halted via Esc × 2 — audio paused and pending actions cleared.",
      opts?: { keepMicActive?: boolean }
    ) => {
      void window.skydiveDesktop?.releaseAllInputs?.();
      stopPlaybackQueue();
      const keepMic = Boolean(opts?.keepMicActive);
      if (!keepMic) {
        setIsMicMuted(true);
      } else {
        setIsMicMuted(settingsRef.current.pushToTalk);
      }
      setTaskPlan((prev) => (prev ? { ...prev, paused: true } : prev));
      const toCancel: PendingDesktopAction[] = [];
      if (pendingActionRef.current) {
        toCancel.push(pendingActionRef.current);
      }
      if (pendingActionQueueRef.current.length > 0) {
        toCancel.push(...pendingActionQueueRef.current);
        pendingActionQueueRef.current = [];
      }
      for (const act of toCancel) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: act.callId,
                name:
                  act.workspaceToolName ||
                  act.godToolName ||
                  (act.actionType === "clipboardAction"
                    ? "clipboardAction"
                    : "proposeDesktopAction"),
                result: "User interrupted/halted execution. Stop all actions immediately.",
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
      }
      if (toCancel.length > 0) {
        for (const act of toCancel) {
          updateActivityItem(
            { callId: act.callId },
            { status: "cancelled", output: reason }
          );
        }
        pendingActionRef.current = null;
        setPendingAction(null);
        setQueuedApprovalCount(0);
      }
      window.skydiveDesktop?.clearDesktopOverlay?.().catch(() => {});
      const activeDiff = pendingFileDiffRef.current;
      if (activeDiff) {
        updateActivityItem(
          { callId: activeDiff.callId },
          { status: "cancelled", output: reason }
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: activeDiff.callId,
                name: "fileSystemOp",
                result: "User halted execution while reviewing file diff.",
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        pendingFileDiffRef.current = null;
        setPendingFileDiff(null);
      }
      setIsThinking(false);
      setHaltedBanner(reason);
      appendOrUpdateTranscript("system", reason, false);
      if (haltedBannerTimerRef.current) {
        window.clearTimeout(haltedBannerTimerRef.current);
      }
      haltedBannerTimerRef.current = window.setTimeout(() => {
        haltedBannerTimerRef.current = null;
        setHaltedBanner(null);
      }, 3500);
    },
    [appendOrUpdateTranscript, stopPlaybackQueue, updateActivityItem]
  );

  // Connect screen share audio track into live input AudioContext when active
  const attachSystemAudioToInput = useCallback((ctx: AudioContext, processor: ScriptProcessorNode) => {
    if (systemAudioSourceRef.current) {
      try {
        systemAudioSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioSourceRef.current = null;
    }
    if (systemAudioGainNodeRef.current) {
      try {
        systemAudioGainNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioGainNodeRef.current = null;
    }

    const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
    if (screenAudioTrack && settingsRef.current.includeSystemAudio) {
      const audioOnlyStream = new MediaStream([screenAudioTrack]);
      const sysSrc = ctx.createMediaStreamSource(audioOnlyStream);
      const sysGain = ctx.createGain();
      sysGain.gain.value = 0.85;
      sysSrc.connect(sysGain);
      sysGain.connect(processor);
      systemAudioSourceRef.current = sysSrc;
      systemAudioGainNodeRef.current = sysGain;
      setIsSystemAudioActive(true);
    } else {
      setIsSystemAudioActive(false);
    }
  }, []);

  useEffect(() => {
    if (inputAudioCtxRef.current && processorRef.current && isScreenSharing) {
      attachSystemAudioToInput(inputAudioCtxRef.current, processorRef.current);
    }
  }, [attachSystemAudioToInput, isScreenSharing, settings.includeSystemAudio]);

  const startVoiceSession = useCallback(async () => {
    if (voiceStateRef.current === "connecting" || voiceStateRef.current === "live") {
      return;
    }

    manualVoiceStopRef.current = false;
    const attemptId = ++sessionAttemptIdRef.current;
    setErrorMessage(null);
    setHaltedBanner(null);
    setVoiceState("connecting");
    setIsMicMuted(settingsRef.current.pushToTalk);

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (attemptId !== sessionAttemptIdRef.current) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = micStream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      await inputCtx.resume().catch(() => {});
      await outputCtx.resume().catch(() => {});
      if (attemptId !== sessionAttemptIdRef.current) {
        micStream.getTracks().forEach((t) => t.stop());
        inputCtx.close().catch(() => {});
        outputCtx.close().catch(() => {});
        return;
      }
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const outAnalyser = outputCtx.createAnalyser();
      outAnalyser.fftSize = 64;
      outAnalyser.smoothingTimeConstant = 0.65;
      const outGain = outputCtx.createGain();
      outGain.gain.value = 1;
      outGain.connect(outAnalyser);
      outAnalyser.connect(outputCtx.destination);
      outputAnalyserRef.current = outAnalyser;
      outputGainNodeRef.current = outGain;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (attemptId !== sessionAttemptIdRef.current) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
            type: "init",
            voiceName: settingsRef.current.voiceName,
            systemInstruction: effectiveInstructionRef.current,
          })
        );
      };

      ws.onmessage = (event) => {
        if (attemptId !== sessionAttemptIdRef.current) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            toolName?: GodToolName;
            annotation?: Record<string, unknown>;
            callId?: string;
            args?: Record<string, unknown>;
          };

          if (msg.type === "ready") {
            setVoiceState("live");
            playSynthCue("voiceConnect", settingsRef.current.soundEffectsEnabled);
            appendOrUpdateTranscript(
              "system",
              `Skydive God Mode active (${settingsRef.current.voiceName} · ${settingsRef.current.pacing}).`,
              false
            );
          } else if (msg.type === "thinking" && msg.text) {
            setIsThinking(true);
            setLiveThoughtText((prev) => {
              const combined = prev ? `${prev}${msg.text}` : msg.text!;
              return combined.length > 4000 ? combined.slice(-4000) : combined;
            });
          } else if (msg.type === "audio" && msg.data && outputAudioCtxRef.current) {
            const ctx = outputAudioCtxRef.current;
            const buffer = base64Pcm16ToAudioBuffer(ctx, msg.data, 24000);
            if (buffer) {
              setIsThinking(false);
              setIsSpeaking(true);
              const source = ctx.createBufferSource();
              source.buffer = buffer;
              source.connect(outputGainNodeRef.current ?? ctx.destination);

              const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
              source.start(startAt);
              nextStartTimeRef.current = startAt + buffer.duration;
              activeSourcesRef.current.add(source);
              source.onended = () => {
                activeSourcesRef.current.delete(source);
                if (activeSourcesRef.current.size === 0) {
                  setIsSpeaking(false);
                }
              };
            }
          } else if (msg.type === "annotation" && msg.annotation) {
            const ann = normalizeAnnotationPayload(
              msg.annotation,
              activeDisplayIdRef.current
            );
            setAnnotations((prev) => [...prev.slice(-5), ann]);
          } else if (msg.type === "taskPlan" && msg.args) {
            const title = String(msg.args.title || "Workflow Plan");
            const rawSteps = Array.isArray(msg.args.steps) ? msg.args.steps : [];
            setTaskPlan({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              title,
              paused: false,
              steps: rawSteps.map((s, idx) => ({
                id: `step-${idx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                title: String(s),
                status: "pending",
              })),
            });
          } else if (msg.type === "clipboardAction" && msg.callId && msg.args) {
            void handleClipboardToolCall(msg.callId, msg.args);
          } else if (msg.type === "webSearchAction" && msg.callId && msg.args) {
            void handleWebSearchToolCall(msg.callId, msg.args);
          } else if (msg.type === "workspaceAction" && msg.toolName && msg.callId && msg.args) {
            const wsToolName = msg.toolName as WorkspaceToolName;
            const args = msg.args;
            const perms = settingsRef.current.controlPermissions;
            const isOfficeOrFile =
              wsToolName === "officeContext" ||
              wsToolName === "officeWord" ||
              wsToolName === "officeExcel" ||
              wsToolName === "officePowerPoint" ||
              wsToolName === "outlookAction";
            const isLocalFile = wsToolName === "universalFile";
            const blockedReason =
              isOfficeOrFile && !perms?.allowOfficeControl
                ? "Office & Outlook automation is disabled in Computer Control Permissions."
                : isLocalFile && !perms?.allowFileAccess
                ? "Local file access is disabled in Computer Control Permissions."
                : wsToolName.startsWith("workspace") && !perms?.allowWorkspaceControl
                ? "Google Workspace actions are disabled in Computer Control Permissions."
                : null;
            if (blockedReason) {
              const blockedId = startActivityItem({
                callId: msg.callId,
                tool: wsToolName,
                status: "cancelled",
                summary: blockedReason,
                commandOrArgs: formatCommandOrArgs(wsToolName, args),
                target: wsToolName,
              });
              updateActivityItem({ id: blockedId }, { output: blockedReason });
              try {
                ws.send(JSON.stringify({ type: "toolResponse", callId: msg.callId, name: wsToolName, result: blockedReason }));
              } catch {
                // Ignore closed socket
              }
              return;
            }
            const { summary, target } = summarizeWorkspaceCall(wsToolName, args);
            const mutating = isMutatingWorkspaceCall(wsToolName, args);
            const wsAction: PendingDesktopAction = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              callId: msg.callId,
              actionType: wsToolName,
              summary,
              targetDescription: target,
              textOrKeys:
                typeof args.body === "string"
                  ? args.body.slice(0, 220)
                  : typeof args.startIso === "string"
                  ? args.startIso
                  : undefined,
              highStakes: mutating,
              requiresApproval: mutating,
              workspaceToolName: wsToolName,
              workspaceArgs: args,
            };
            startActivityItem({
              callId: msg.callId,
              tool: wsToolName,
              status: mutating ? "awaiting_approval" : "running",
              summary,
              commandOrArgs: formatCommandOrArgs(wsToolName, args),
              target,
            });
            if (!mutating) {
              void executeApprovedAction(wsAction);
            } else {
              enqueuePendingAction(wsAction);
            }
          } else if (msg.type === "godAction" && msg.toolName && msg.callId && msg.args) {
            const toolName = msg.toolName;
            const args = msg.args;
            const perms = settingsRef.current.controlPermissions;
            const godBlocked =
              (toolName === "runShell" && !perms?.allowShellCommands)
                ? "Shell & terminal execution is disabled in Computer Control Permissions."
                : (toolName === "fileSystemOp" && !perms?.allowFileAccess)
                ? "Local file access is disabled in Computer Control Permissions."
                : (toolName === "manageProcess" && !perms?.allowProcessControl)
                ? "App & process control is disabled in Computer Control Permissions."
                : (toolName === "uiAutomation" && !perms?.allowUiAutomation)
                ? "Windows UI Automation is disabled in Computer Control Permissions."
                : (toolName === "systemControl" && !perms?.allowSystemPower)
                ? "System volume, media & lock control is disabled in Computer Control Permissions."
                : null;
            if (godBlocked) {
              const blockedId = startActivityItem({
                callId: msg.callId,
                tool: toolName,
                status: "cancelled",
                summary: godBlocked,
                commandOrArgs: formatCommandOrArgs(toolName, args),
                target: String(args.path || args.target || "Windows OS"),
              });
              updateActivityItem({ id: blockedId }, { output: godBlocked });
              try {
                ws.send(JSON.stringify({ type: "toolResponse", callId: msg.callId, name: toolName, result: godBlocked }));
              } catch {
                // Ignore closed socket
              }
              return;
            }
            const opStr = String(args.operation || args.action || "").toLowerCase();
            const shellCmd = String(args.command || "");
            const hasMutatingShellOps =
              /\b(remove-item|del|erase|rmdir|rd|format-|clear-disk|diskpart|bcdedit|stop-process|taskkill|stop-service|sc\s+delete|shutdown|restart-computer|stop-computer|icacls|takeown|set-executionpolicy|set-itemproperty|new-item|out-file|set-content|move-item|rename-item|reg\s+(add|delete)|net\s+(user|localgroup)|iex|invoke-expression)\b/i.test(
                shellCmd
              ) || /(?:^|[^>])>(?:>)?\s*\S+/.test(shellCmd);
            const isDestructive =
              (toolName === "runShell" &&
                (args.destructive !== false || hasMutatingShellOps)) ||
              (toolName === "manageProcess" && opStr === "kill") ||
              (toolName === "fileSystemOp" && (opStr === "write" || opStr === "delete")) ||
              (toolName === "uiAutomation" &&
                (opStr === "invokebyname" || opStr === "setvaluebyname")) ||
              (toolName === "systemControl" && String(args.action || "") === "lockWorkstation");

            const summary =
              toolName === "runShell"
                ? `${String(args.reason || "Run PowerShell command")}: ${String(args.command || "")}`
                : toolName === "manageProcess"
                ? `Process ${String(args.operation || "list")} ${String(args.target || args.windowMode || "")}`.trim()
                : toolName === "fileSystemOp"
                ? `File ${String(args.operation || "list")} ${String(args.path || "")}`.trim()
                : toolName === "uiAutomation"
                ? `UI ${String(args.operation || "findElements")} ${String(args.name || "")}`.trim()
                : `System ${String(args.action || "")}`;

            const profileMode = getActiveAppProfileMode();
            const isReadOnlyBlocked =
              profileMode === "readonly" &&
              (toolName === "runShell" ||
                (toolName === "manageProcess" && opStr === "kill") ||
                (toolName === "fileSystemOp" && (opStr === "write" || opStr === "delete")) ||
                (toolName === "uiAutomation" &&
                  (opStr === "invokebyname" || opStr === "setvaluebyname")));
            if (isReadOnlyBlocked) {
              const roMsg = `Blocked by read-only app profile for "${activeWindowInfoRef.current?.processName || activeWindowInfoRef.current?.title || "focused app"}".`;
              const blockedId = startActivityItem({
                callId: msg.callId,
                tool: toolName,
                status: "cancelled",
                summary: roMsg,
                commandOrArgs: formatCommandOrArgs(toolName, args),
                target: String(args.path || args.target || "Windows OS"),
              });
              updateActivityItem({ id: blockedId }, { output: roMsg });
              try {
                ws.send(JSON.stringify({ type: "toolResponse", callId: msg.callId, name: toolName, result: roMsg }));
              } catch {
                // Ignore closed socket
              }
              return;
            }

            const canAutoRun =
              profileMode !== "confirm_all" &&
              (settingsRef.current.godAutonomy === "full_auto" || !isDestructive);

            const godAction: PendingDesktopAction = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              callId: msg.callId,
              actionType: toolName,
              summary,
              targetDescription: String(args.path || args.target || args.shell || "Windows OS"),
              textOrKeys:
                typeof args.command === "string"
                  ? args.command
                  : typeof args.path === "string"
                  ? args.path
                  : undefined,
              highStakes: isDestructive,
              requiresApproval: !canAutoRun,
              godToolName: toolName,
              godArgs: args,
            };

            const readFileTextFn = window.skydiveDesktop?.readFileText;
            const needsDiffPreview = Boolean(
              toolName === "fileSystemOp" &&
              opStr === "write" &&
              settingsRef.current.diffPreviewBeforeWrite &&
              readFileTextFn &&
              !pendingFileDiffRef.current
            );

            startActivityItem({
              callId: msg.callId,
              tool: toolName,
              status: needsDiffPreview || !canAutoRun ? "awaiting_approval" : "running",
              summary,
              commandOrArgs: formatCommandOrArgs(toolName, args),
              target: godAction.targetDescription,
            });

            if (needsDiffPreview && readFileTextFn) {
              const targetPath = String(args.path || "");
              const afterContent = String(args.content ?? "");
              void readFileTextFn(targetPath)
                .then((existing) => {
                  if (attemptId !== sessionAttemptIdRef.current) return;
                  if (pendingFileDiffRef.current) {
                    enqueuePendingAction(godAction);
                    return;
                  }
                  const nextDiff: PendingFileDiff = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    callId: msg.callId!,
                    filePath: targetPath,
                    beforeContent: existing.exists ? existing.content : "",
                    afterContent,
                    reason: existing.exists
                      ? "Overwriting an existing file"
                      : "Creating a new file",
                    godArgs: args,
                  };
                  pendingFileDiffRef.current = nextDiff;
                  setPendingFileDiff(nextDiff);
                })
                .catch(() => enqueuePendingAction(godAction));
            } else if (canAutoRun) {
              void executeApprovedAction(godAction);
            } else {
              enqueuePendingAction(godAction);
            }
          } else if (msg.type === "proposedAction" && msg.callId && msg.args) {
            const args = msg.args;
            const typeRaw = String(args.actionType || "click") as DesktopActionType;
            const actionType: DesktopActionType = VALID_ACTION_TYPES.has(typeRaw)
              ? typeRaw
              : "click";

            const perms = settingsRef.current.controlPermissions;
            if (!perms?.allowMouseKeyboard) {
              const blockedMsg = "Mouse, scroll & keyboard control is disabled in Computer Control Permissions.";
              const blockedId = startActivityItem({
                callId: msg.callId,
                tool: actionType,
                status: "cancelled",
                summary: blockedMsg,
                commandOrArgs: formatCommandOrArgs(actionType, args),
                target: String(args.targetDescription || "Active window"),
              });
              updateActivityItem({ id: blockedId }, { output: blockedMsg });
              try {
                ws.send(JSON.stringify({ type: "toolResponse", callId: msg.callId, name: "proposeDesktopAction", result: blockedMsg }));
              } catch {
                // Ignore closed socket
              }
              return;
            }

            const inputProfileMode = getActiveAppProfileMode();
            if (
              inputProfileMode === "readonly" &&
              actionType !== "move" &&
              actionType !== "scroll"
            ) {
              const roMsg = `Input blocked by read-only profile for "${activeWindowInfoRef.current?.processName || activeWindowInfoRef.current?.title || "focused app"}".`;
              const blockedId = startActivityItem({
                callId: msg.callId,
                tool: actionType,
                status: "cancelled",
                summary: roMsg,
                commandOrArgs: formatCommandOrArgs(actionType, args),
                target: String(args.targetDescription || "Active window"),
              });
              updateActivityItem({ id: blockedId }, { output: roMsg });
              try {
                ws.send(JSON.stringify({ type: "toolResponse", callId: msg.callId, name: "proposeDesktopAction", result: roMsg }));
              } catch {
                // Ignore closed socket
              }
              return;
            }

            const isGodFullAuto = settingsRef.current.godAutonomy === "full_auto";
            const allowDirectInput = Boolean(perms.allowDirectAutonomousInput);
            const isSafeAutoAction =
              actionType === "move" ||
              actionType === "hover" ||
              actionType === "scroll" ||
              actionType === "launch" ||
              actionType === "focusWindow" ||
              actionType === "releaseAll";
            const isRiskyHotkey =
              actionType === "hotkey" &&
              isRiskyInputHotkey(typeof args.textOrKeys === "string" ? args.textOrKeys : "");
            const isDirectPointerOrType =
              actionType === "click" ||
              actionType === "doubleClick" ||
              actionType === "tripleClick" ||
              actionType === "rightClick" ||
              actionType === "middleClick" ||
              actionType === "drag" ||
              actionType === "type";
            // Auto-run safe actions; prompt only on risky/destructive actions (or confirm_all apps).
            const requiresApproval =
              inputProfileMode === "confirm_all" ||
              Boolean(args.highStakes) ||
              (isRiskyHotkey && !isGodFullAuto) ||
              (isDirectPointerOrType &&
                (!allowDirectInput || settingsRef.current.requireActionApproval === true) &&
                !isGodFullAuto) ||
              (!isSafeAutoAction &&
                !isDirectPointerOrType &&
                actionType !== "hotkey" &&
                !isGodFullAuto);

            const proposed: PendingDesktopAction = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              callId: msg.callId,
              actionType,
              summary: String(args.summary || "Perform desktop action"),
              targetDescription: String(args.targetDescription || "Active window"),
              x: typeof args.x === "number" ? args.x : undefined,
              y: typeof args.y === "number" ? args.y : undefined,
              endX: typeof args.endX === "number" ? args.endX : undefined,
              endY: typeof args.endY === "number" ? args.endY : undefined,
              scrollDelta:
                typeof args.scrollDelta === "number" ? args.scrollDelta : undefined,
              horizontal: typeof args.horizontal === "boolean" ? args.horizontal : undefined,
              clickModifiers: Array.isArray(args.clickModifiers)
                ? args.clickModifiers.map((m) => String(m))
                : undefined,
              typingMode:
                args.typingMode === "unicode" || args.typingMode === "clipboard" || args.typingMode === "auto"
                  ? args.typingMode
                  : undefined,
              fallbackTargetName:
                typeof args.fallbackTargetName === "string"
                  ? args.fallbackTargetName
                  : undefined,
              textOrKeys:
                typeof args.textOrKeys === "string" ? args.textOrKeys : undefined,
              highStakes: Boolean(args.highStakes),
              requiresApproval,
            };

            startActivityItem({
              callId: msg.callId,
              tool: actionType,
              status: proposed.requiresApproval ? "awaiting_approval" : "running",
              summary: proposed.summary,
              commandOrArgs: formatCommandOrArgs(actionType, args, proposed.textOrKeys),
              target: proposed.targetDescription,
            });

            if (!proposed.requiresApproval) {
              void executeApprovedAction(proposed);
            } else {
              enqueuePendingAction(proposed);
            }
          } else if (msg.type === "interrupted") {
            stopPlaybackQueue();
            setIsThinking(false);
            userTurnOpenRef.current = false;
            assistantTurnOpenRef.current = false;
          } else if (msg.type === "turnComplete") {
            setIsThinking(false);
            userTurnOpenRef.current = false;
            assistantTurnOpenRef.current = false;
          } else if (msg.type === "inputTranscript" && msg.text) {
            const shouldAppend = userTurnOpenRef.current;
            if (!shouldAppend) {
              setLiveThoughtText("");
            }
            userTurnOpenRef.current = true;
            assistantTurnOpenRef.current = false;
            setIsThinking(true);
            const cleanedText = cleanSpeechTranscript(msg.text);
            appendOrUpdateTranscript("user", cleanedText, shouldAppend);
            extensionsRef.current.onVoiceTranscript?.(cleanedText);
          } else if (msg.type === "outputTranscript" && msg.text) {
            const shouldAppend = assistantTurnOpenRef.current;
            assistantTurnOpenRef.current = true;
            userTurnOpenRef.current = false;
            setIsThinking(false);
            appendOrUpdateTranscript("assistant", msg.text, shouldAppend);
          } else if (msg.type === "error") {
            setErrorMessage(msg.message || "Voice stream error.");
            cleanupMediaAndSocket();
            setVoiceState("error");
          } else if (msg.type === "closed") {
            if (voiceStateRef.current === "live") {
              cleanupMediaAndSocket();
              setVoiceState("idle");
            }
          }
        } catch {
          // Ignore malformed ws messages
        }
      };

      ws.onerror = () => {
        if (attemptId !== sessionAttemptIdRef.current) return;
        setErrorMessage("WebSocket connection to Skydive voice bridge failed.");
        cleanupMediaAndSocket();
        setVoiceState("error");
      };

      ws.onclose = () => {
        if (attemptId !== sessionAttemptIdRef.current) return;
        if (voiceStateRef.current !== "idle" && voiceStateRef.current !== "error") {
          cleanupMediaAndSocket();
          setVoiceState("idle");
        }
      };

      const source = inputCtx.createMediaStreamSource(micStream);
      const micGain = inputCtx.createGain();
      micGain.gain.value = isMicMutedRef.current ? 0 : 1;
      micGainNodeRef.current = micGain;

      const inAnalyser = inputCtx.createAnalyser();
      inAnalyser.fftSize = 64;
      inAnalyser.smoothingTimeConstant = 0.65;
      inputAnalyserRef.current = inAnalyser;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(micGain);
      micGain.connect(inAnalyser);
      inAnalyser.connect(processor);
      attachSystemAudioToInput(inputCtx, processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      // Sample combined mic + Gemini speaker FFT into audioBandsRef without React re-renders
      const inBins = new Uint8Array(inAnalyser.frequencyBinCount);
      const outBins = new Uint8Array(outAnalyser.frequencyBinCount);
      if (fftTimerRef.current !== null) {
        window.clearInterval(fftTimerRef.current);
      }
      fftTimerRef.current = window.setInterval(() => {
        if (document.hidden) return;
        const bands = audioBandsRef.current;
        const ia = inputAnalyserRef.current;
        const oa = outputAnalyserRef.current;
        if (ia && !isMicMutedRef.current) {
          ia.getByteFrequencyData(inBins);
        } else {
          inBins.fill(0);
        }
        if (oa && activeSourcesRef.current.size > 0) {
          oa.getByteFrequencyData(outBins);
        } else {
          outBins.fill(0);
        }
        const totalBins = Math.min(28, Math.max(inBins.length, outBins.length));
        for (let b = 0; b < 14; b++) {
          const i0 = Math.floor((b / 14) * totalBins);
          const i1 = Math.max(i0 + 1, Math.floor(((b + 1) / 14) * totalBins));
          let sum = 0;
          let count = 0;
          for (let i = i0; i < i1; i++) {
            const vIn = (inBins[i] || 0) / 255;
            const vOut = (outBins[i] || 0) / 255;
            sum += Math.max(vIn, vOut);
            count++;
          }
          const raw = count > 0 ? sum / count : 0;
          // Slight perceptual boost on upper voice frequencies
          const shaped = Math.min(1, Math.pow(raw, 0.85) * (1.05 + b * 0.03));
          bands[b] = shaped;
        }
      }, 33);

      processor.onaudioprocess = (e) => {
        if (attemptId !== sessionAttemptIdRef.current) return;
        const samples = e.inputBuffer.getChannelData(0);
        const sysActive =
          Boolean(screenStreamRef.current?.getAudioTracks().length) &&
          settingsRef.current.includeSystemAudio;
        if (isMicMutedRef.current && !sysActive) {
          if (lastMicLevelRef.current !== 0) {
            lastMicLevelRef.current = 0;
            setMicLevel(0);
          }
          return;
        }
        const nextLevel = isMicMutedRef.current ? 0 : computeRmsLevel(samples);
        if (
          Math.abs(nextLevel - lastMicLevelRef.current) > 0.01 ||
          (nextLevel === 0 && lastMicLevelRef.current !== 0)
        ) {
          lastMicLevelRef.current = nextLevel;
          setMicLevel(nextLevel);
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            const base64 = float32ToPcm16Base64(samples);
            wsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
          } catch {
            // Ignore closed socket
          }
        }
      };
      micPermissionDeniedRef.current = false;
    } catch (err: unknown) {
      if (
        err instanceof DOMException &&
        (err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError" ||
          err.name === "NotFoundError" ||
          err.name === "NotReadableError")
      ) {
        micPermissionDeniedRef.current = true;
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or is unavailable.";
      setErrorMessage(msg);
      cleanupMediaAndSocket();
      setVoiceState("error");
    }
  }, [
    appendOrUpdateTranscript,
    attachSystemAudioToInput,
    cleanupMediaAndSocket,
    enqueuePendingAction,
    executeApprovedAction,
    formatCommandOrArgs,
    handleClipboardToolCall,
    handleWebSearchToolCall,
    startActivityItem,
    stopPlaybackQueue,
  ]);

  const toggleMicMute = useCallback(() => {
    setIsMicMuted((prev) => !prev);
  }, []);

  const setMicMuted = useCallback((muted: boolean) => {
    setIsMicMuted(muted);
  }, []);

  const stopScreenShare = useCallback(() => {
    screenAttemptIdRef.current += 1;
    if (frameTimerRef.current !== null) {
      window.clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (fallbackPollTimerRef.current !== null) {
      window.clearInterval(fallbackPollTimerRef.current);
      fallbackPollTimerRef.current = null;
    }
    if (systemAudioSourceRef.current) {
      try {
        systemAudioSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioSourceRef.current = null;
    }
    if (systemAudioGainNodeRef.current) {
      try {
        systemAudioGainNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      systemAudioGainNodeRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    activeDisplayIdRef.current = undefined;
    window.skydiveDesktop?.setPreferredSource(null).catch(() => {});
    setIsScreenSharing(false);
    setIsSystemAudioActive(false);
    setScreenResolution(null);
    setAnnotations([]);
  }, []);

  // Sync annotations to full-desktop native click-through overlay (multi-monitor aware).
  useEffect(() => {
    void window.skydiveDesktop?.setDesktopAnnotations?.(annotations);
  }, [annotations]);

  // Project pre-action ghost target highlight directly over the destination button.
  useEffect(() => {
    const bridge = window.skydiveDesktop;
    if (!bridge?.setGhostTarget) return;
    if (
      settings.ghostTargetPreview === false ||
      !pendingAction ||
      typeof pendingAction.x !== "number" ||
      typeof pendingAction.y !== "number"
    ) {
      void bridge.setGhostTarget(null);
      return;
    }
    void bridge.setGhostTarget({
      active: true,
      x: pendingAction.x,
      y: pendingAction.y,
      endX: pendingAction.endX,
      endY: pendingAction.endY,
      label: `${pendingAction.actionType}: ${pendingAction.summary}`.slice(0, 48),
      actionType: pendingAction.actionType,
      displayId: activeDisplayIdRef.current,
    });
  }, [pendingAction, settings.ghostTargetPreview]);

  useEffect(() => {
    if (!isScreenSharing) return;
    if (frameTimerRef.current !== null) {
      window.clearInterval(frameTimerRef.current);
    }

    const modelSpeed = settings.modelSpeed || "balanced";
    const adaptive = settings.adaptiveFrameCapture !== false;
    const baseIntervalMs =
      modelSpeed === "turbo"
        ? 450
        : modelSpeed === "deep"
        ? Math.max(900, PACING_INTERVAL_MS[settings.pacing] || 1000)
        : PACING_INTERVAL_MS[settings.pacing] || 1000;
    const idleIntervalMs =
      modelSpeed === "turbo" ? 1300 : modelSpeed === "deep" ? 2800 : 2000;
    const pollMs = adaptive ? Math.min(350, baseIntervalMs) : baseIntervalMs;

    let prevSample: Uint8ClampedArray | null = null;
    let lastSentAt = 0;
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = 48;
    sampleCanvas.height = 27;
    const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });

    const measureMotion = (video: HTMLVideoElement | null): number => {
      if (!video || !sampleCtx || video.readyState < 2) return 1;
      try {
        sampleCtx.drawImage(video, 0, 0, 48, 27);
        const cur = sampleCtx.getImageData(0, 0, 48, 27).data;
        if (!prevSample || prevSample.length !== cur.length) {
          prevSample = new Uint8ClampedArray(cur);
          return 1;
        }
        let changed = 0;
        const pixels = 48 * 27;
        for (let i = 0; i < cur.length; i += 4) {
          const diff =
            Math.abs(cur[i] - prevSample[i]) +
            Math.abs(cur[i + 1] - prevSample[i + 1]) +
            Math.abs(cur[i + 2] - prevSample[i + 2]);
          if (diff > 36) changed += 1;
        }
        prevSample.set(cur);
        return changed / pixels;
      } catch {
        return 1;
      }
    };

    frameTimerRef.current = window.setInterval(() => {
      if (
        !settingsRef.current.autoSendScreenFrames ||
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN ||
        voiceStateRef.current !== "live"
      ) {
        return;
      }
      const now = Date.now();
      if (adaptive) {
        const motion = measureMotion(screenVideoRef.current);
        const targetGap = motion > 0.022 ? baseIntervalMs : idleIntervalMs;
        if (now - lastSentAt < targetGap) return;
      }
      const frameBase64 = captureVideoFrameBase64(screenVideoRef.current, 1280, 0.72);
      if (frameBase64) {
        lastSentAt = now;
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "video",
              data: frameBase64,
              mimeType: "image/jpeg",
            })
          );
          setFramesSentCount((c) => c + 1);
        } catch {
          // Ignore closed socket
        }
      }
    }, pollMs);

    return () => {
      if (frameTimerRef.current !== null) {
        window.clearInterval(frameTimerRef.current);
        frameTimerRef.current = null;
      }
    };
  }, [isScreenSharing, settings.pacing, settings.modelSpeed, settings.adaptiveFrameCapture]);

  const startElectronFrameFallback = useCallback(
    async (
      sourceId: string | undefined,
      attemptId: number
    ): Promise<{
      stream: MediaStream;
      width: number;
      height: number;
      displayId?: string;
    }> => {
      const bridge = window.skydiveDesktop;
      if (!bridge?.captureScreenFrame) {
        throw new Error("Electron snapshot fallback is unavailable.");
      }

      const loadImage = (dataUrl: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Failed to decode captured screen frame."));
          img.src = dataUrl;
        });

      const first = await bridge.captureScreenFrame(sourceId);
      if (!first.ok || !first.dataUrl) {
        throw new Error(first.message || "Captured screen frame was empty.");
      }

      const firstImg = await loadImage(first.dataUrl);
      const rawW = firstImg.naturalWidth || first.width || 1280;
      const rawH = firstImg.naturalHeight || first.height || 720;
      const scale = Math.min(1, 1280 / rawW, 720 / rawH);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(rawW * scale));
      canvas.height = Math.max(1, Math.round(rawH * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Unable to initialize screen capture canvas.");
      }
      ctx.drawImage(firstImg, 0, 0, canvas.width, canvas.height);

      if (typeof canvas.captureStream !== "function") {
        throw new Error("Canvas stream capture is not supported in this runtime.");
      }

      const stream = canvas.captureStream(5);
      if (attemptId !== screenAttemptIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error("Screen capture attempt was superseded.");
      }

      if (fallbackPollTimerRef.current !== null) {
        window.clearInterval(fallbackPollTimerRef.current);
        fallbackPollTimerRef.current = null;
      }

      let inFlight = false;
      fallbackPollTimerRef.current = window.setInterval(async () => {
        if (attemptId !== screenAttemptIdRef.current) {
          if (fallbackPollTimerRef.current !== null) {
            window.clearInterval(fallbackPollTimerRef.current);
            fallbackPollTimerRef.current = null;
          }
          return;
        }
        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length === 0 || videoTracks.every((t) => t.readyState === "ended")) {
          if (fallbackPollTimerRef.current !== null) {
            window.clearInterval(fallbackPollTimerRef.current);
            fallbackPollTimerRef.current = null;
          }
          return;
        }
        if (inFlight) return;
        inFlight = true;
        try {
          const next = await bridge.captureScreenFrame?.(sourceId);
          if (!next?.ok || !next.dataUrl || attemptId !== screenAttemptIdRef.current) return;
          const img = await loadImage(next.dataUrl);
          if (attemptId !== screenAttemptIdRef.current) return;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        } catch {
          // Skip transient frame failure and retry on next tick
        } finally {
          inFlight = false;
        }
      }, 750);

      return {
        stream,
        width: canvas.width,
        height: canvas.height,
        displayId: first.displayId,
      };
    },
    []
  );

  const startScreenShare = useCallback(
    async (electronSourceId?: string, displayId?: string) => {
      const attemptId = ++screenAttemptIdRef.current;
      setErrorMessage(null);
      if (fallbackPollTimerRef.current !== null) {
        window.clearInterval(fallbackPollTimerRef.current);
        fallbackPollTimerRef.current = null;
      }

      const isUserCancelled = (err: unknown) =>
        err instanceof Error && err.name === "NotAllowedError";

      const tryDesktopGetUserMedia = async (
        sourceId: string,
        withAudio: boolean,
        constrained: boolean
      ): Promise<MediaStream> => {
        const videoMandatory: Record<string, unknown> = {
          chromeMediaSource: "desktop",
          chromeMediaSourceId: sourceId,
        };
        if (constrained) {
          videoMandatory.maxWidth = 1920;
          videoMandatory.maxHeight = 1080;
          videoMandatory.maxFrameRate = 15;
        }
        return navigator.mediaDevices.getUserMedia({
          audio: withAudio
            ? ({
                mandatory: {
                  chromeMediaSource: "desktop",
                  chromeMediaSourceId: sourceId,
                },
              } as unknown as MediaTrackConstraints)
            : false,
          video: {
            mandatory: videoMandatory,
          } as unknown as MediaTrackConstraints,
        });
      };

      try {
        activeDisplayIdRef.current = displayId;
        const bridge = window.skydiveDesktop;
        if (bridge && electronSourceId) {
          await bridge.setPreferredSource(electronSourceId).catch(() => {});
        } else if (bridge) {
          await bridge.setPreferredSource(null).catch(() => {});
        }

        let stream: MediaStream | null = null;
        let usedFallback = false;
        let fallbackSize: string | null = null;
        let lastError: unknown = null;

        const captureMode = settingsRef.current.captureMode || "auto";

        if (captureMode === "snapshot" && bridge?.captureScreenFrame) {
          const fb = await startElectronFrameFallback(electronSourceId, attemptId);
          stream = fb.stream;
          usedFallback = true;
          fallbackSize = `${fb.width}x${fb.height}`;
          if (fb.displayId && !activeDisplayIdRef.current) {
            activeDisplayIdRef.current = fb.displayId;
          }
        } else if (electronSourceId) {
          // Tier 1: Desktop capture with system audio (screen sources only to avoid WASAPI errors on windows)
          if (settingsRef.current.includeSystemAudio && electronSourceId.startsWith("screen:")) {
            try {
              stream = await tryDesktopGetUserMedia(electronSourceId, true, true);
            } catch (err) {
              lastError = err;
            }
          }
          // Tier 2: Video-only with bounded resolution & fps
          if (!stream) {
            try {
              stream = await tryDesktopGetUserMedia(electronSourceId, false, true);
            } catch (err) {
              lastError = err;
            }
          }
          // Tier 3: Minimal mandatory desktop constraints
          if (!stream) {
            try {
              stream = await tryDesktopGetUserMedia(electronSourceId, false, false);
            } catch (err) {
              lastError = err;
            }
          }
          // Tier 4: getDisplayMedia without loopback audio (honors preferredSource)
          if (!stream && navigator.mediaDevices?.getDisplayMedia) {
            try {
              await bridge?.setCaptureLoopbackDisabled?.(true).catch(() => {});
              stream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
              });
            } catch (err) {
              lastError = err;
            }
          }
          // Tier 5: Direct Electron desktopCapturer frame-polling canvas stream
          if (!stream && captureMode !== "webrtc" && bridge?.captureScreenFrame) {
            try {
              const fb = await startElectronFrameFallback(electronSourceId, attemptId);
              stream = fb.stream;
              usedFallback = true;
              fallbackSize = `${fb.width}x${fb.height}`;
              if (fb.displayId && !activeDisplayIdRef.current) {
                activeDisplayIdRef.current = fb.displayId;
              }
            } catch (err) {
              lastError = err;
            }
          }
        } else {
          // Tier 1: Standard getDisplayMedia without strict frameRate constraints
          try {
            stream = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: settingsRef.current.includeSystemAudio,
            });
          } catch (err) {
            lastError = err;
            if (isUserCancelled(err)) {
              throw err;
            }
          }

          // Tier 2: Retry getDisplayMedia video-only (disabling Windows loopback audio)
          if (!stream && (settingsRef.current.includeSystemAudio || bridge)) {
            try {
              await bridge?.setCaptureLoopbackDisabled?.(true).catch(() => {});
              stream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
              });
            } catch (err) {
              lastError = err;
              if (isUserCancelled(err)) {
                throw err;
              }
            }
          }

          // Tier 3: Electron desktopCapturer enumeration + getUserMedia fallback
          if (!stream && bridge) {
            try {
              const sources = await bridge.getDesktopSources({ includeThumbnails: false });
              const screenSources = sources.filter((s) => s.isScreen);
              const ordered =
                screenSources.length > 0 ? screenSources.slice(0, 2) : sources.slice(0, 2);
              for (const src of ordered) {
                if (attemptId !== screenAttemptIdRef.current) break;
                try {
                  stream = await tryDesktopGetUserMedia(src.id, false, true);
                  if (src.displayId && !activeDisplayIdRef.current) {
                    activeDisplayIdRef.current = src.displayId;
                  }
                  break;
                } catch (err) {
                  lastError = err;
                  try {
                    stream = await tryDesktopGetUserMedia(src.id, false, false);
                    if (src.displayId && !activeDisplayIdRef.current) {
                      activeDisplayIdRef.current = src.displayId;
                    }
                    break;
                  } catch (innerErr) {
                    lastError = innerErr;
                  }
                }
              }
            } catch (err) {
              lastError = err;
            }
          }

          // Tier 4: Direct Electron desktopCapturer frame-polling canvas stream
          if (
            !stream &&
            captureMode !== "webrtc" &&
            bridge?.captureScreenFrame &&
            attemptId === screenAttemptIdRef.current
          ) {
            try {
              const fb = await startElectronFrameFallback(undefined, attemptId);
              stream = fb.stream;
              usedFallback = true;
              fallbackSize = `${fb.width}x${fb.height}`;
              if (fb.displayId && !activeDisplayIdRef.current) {
                activeDisplayIdRef.current = fb.displayId;
              }
            } catch (err) {
              lastError = err;
            }
          }
        }

        if (!stream) {
          throw lastError instanceof Error
            ? lastError
            : new Error("Could not start video source.");
        }

        if (attemptId !== screenAttemptIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          if (fallbackPollTimerRef.current !== null) {
            window.clearInterval(fallbackPollTimerRef.current);
            fallbackPollTimerRef.current = null;
          }
          return;
        }

        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
        }

        screenStreamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track) {
          const trackSettings = track.getSettings();
          if (fallbackSize) {
            setScreenResolution(`${fallbackSize} (snapshot)`);
          } else if (trackSettings.width && trackSettings.height) {
            setScreenResolution(`${trackSettings.width}x${trackSettings.height}`);
          }
          track.onended = () => {
            stopScreenShare();
          };
        }

        const hasSysAudio = !usedFallback && stream.getAudioTracks().length > 0;
        setIsSystemAudioActive(hasSysAudio && settingsRef.current.includeSystemAudio);

        if (inputAudioCtxRef.current && processorRef.current) {
          attachSystemAudioToInput(inputAudioCtxRef.current, processorRef.current);
        }

        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          await screenVideoRef.current.play().catch(() => {});
        }

        setIsScreenSharing(true);
        setFramesSentCount(0);
      } catch (err: unknown) {
        if (attemptId !== screenAttemptIdRef.current) return;
        if (isUserCancelled(err)) {
          setErrorMessage("Screen share prompt was cancelled.");
        } else {
          const detail = err instanceof Error ? err.message : "Unable to capture screen.";
          const hint = window.skydiveDesktop
            ? " On Windows, set Skydive.exe to the same GPU as your display in Settings > System > Display > Graphics, or pick a specific source in the Windows tab."
            : "";
          setErrorMessage(`${detail}${hint}`);
        }
      }
    },
    [attachSystemAudioToInput, startElectronFrameFallback, stopScreenShare]
  );

  useEffect(() => {
    if (isScreenSharing && screenStreamRef.current && screenVideoRef.current) {
      if (screenVideoRef.current.srcObject !== screenStreamRef.current) {
        screenVideoRef.current.srcObject = screenStreamRef.current;
        screenVideoRef.current.play().catch(() => {});
      }
    }
  }, [isScreenSharing]);

  const sendAskQuery = useCallback(
    async (prompt: string, options: AskQueryOptions = {}) => {
      const trimmed = cleanSpeechTranscript(prompt.trim());
      if (!trimmed) return;
      const {
        includeScreen = true,
        cropRect,
        customImage,
        systemInstructionOverride,
      } = options;
      setErrorMessage(null);
      userTurnOpenRef.current = false;
      assistantTurnOpenRef.current = false;

      if (settingsRef.current.offlineCommandsEnabled && !customImage && !cropRect) {
        const offline = matchOfflineCommand(trimmed);
        if (offline) {
          appendOrUpdateTranscript("user", trimmed, false);
          const result = await offline.run();
          recordGodAction("offlineCommand", offline.label, result.ok, result.message);
          appendOrUpdateTranscript("system", `[Offline] ${offline.label}: ${result.message}`, false);
          return;
        }
      }

      let imageBase64: string | null = customImage?.base64 ?? null;
      const mimeType = customImage?.mimeType ?? "image/jpeg";
      let previewUrl = customImage?.dataUrl;

      if (!imageBase64 && includeScreen && isScreenSharing) {
        imageBase64 = captureVideoFrameBase64(
          screenVideoRef.current,
          1280,
          0.82,
          cropRect
        );
        if (imageBase64) {
          previewUrl = `data:image/jpeg;base64,${imageBase64}`;
        }
      }

      if (
        voiceStateRef.current === "live" &&
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        !customImage &&
        !cropRect &&
        !systemInstructionOverride?.trim()
      ) {
        try {
          if (imageBase64) {
            wsRef.current.send(
              JSON.stringify({ type: "video", data: imageBase64, mimeType })
            );
          }
          wsRef.current.send(JSON.stringify({ type: "text", text: trimmed }));
          appendOrUpdateTranscript("user", trimmed, false, Boolean(imageBase64), previewUrl);
          return;
        } catch {
          // Fall through to HTTP /api/ask if WebSocket transitioned mid-send
        }
      }

      setIsSendingQuery(true);
      try {
        appendOrUpdateTranscript("user", trimmed, false, Boolean(imageBase64), previewUrl);

        const res = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: trimmed,
            imageBase64: imageBase64 ?? undefined,
            mimeType,
            systemInstruction:
              systemInstructionOverride?.trim() || effectiveInstructionRef.current,
            includeAnnotationHint: Boolean(imageBase64) && !cropRect && !customImage,
            allowWebSearch: Boolean(settingsRef.current.controlPermissions?.allowWebSearch),
          }),
        });

        const rawText = await res.text();
        let payload: {
          text?: string;
          annotations?: Array<Record<string, unknown>>;
          sources?: SearchSource[];
          error?: string;
        } = {};
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = { error: rawText || "Server returned a non-JSON response." };
        }
        if (!res.ok) {
          throw new Error(payload.error || "Request failed.");
        }

        if (Array.isArray(payload.annotations) && payload.annotations.length > 0) {
          setAnnotations(
            payload.annotations.map((ann) =>
              normalizeAnnotationPayload(ann, activeDisplayIdRef.current)
            )
          );
        }

        appendOrUpdateTranscript(
          "assistant",
          payload.text || "No response text returned.",
          false,
          Boolean(imageBase64),
          undefined,
          Array.isArray(payload.sources) ? payload.sources : undefined
        );
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to send prompt to Skydive."
        );
      } finally {
        setIsSendingQuery(false);
      }
    },
    [appendOrUpdateTranscript, isScreenSharing, recordGodAction]
  );

  const toggleTaskPlanPause = useCallback(() => {
    setTaskPlan((prev) => (prev ? { ...prev, paused: !prev.paused } : prev));
  }, []);

  const toggleTaskStepStatus = useCallback((stepId: string) => {
    setTaskPlan((prev) =>
      prev
        ? {
            ...prev,
            steps: prev.steps.map((s) =>
              s.id === stepId
                ? { ...s, status: s.status === "done" ? "pending" : "done" }
                : s
            ),
          }
        : prev
    );
  }, []);

  const clearTaskPlan = useCallback(() => {
    setTaskPlan(null);
  }, []);

  const steerActiveTask = useCallback(
    (instruction: string) => {
      const clean = instruction.trim();
      if (!clean) return;
      stopPlaybackQueue();
      // Keep completed progress intact while dropping unapproved queued steps.
      setTaskPlan((prev) => (prev ? { ...prev, paused: false } : prev));
      const dropped: PendingDesktopAction[] = [];
      if (pendingActionRef.current) {
        dropped.push(pendingActionRef.current);
      }
      if (pendingActionQueueRef.current.length > 0) {
        dropped.push(...pendingActionQueueRef.current);
        pendingActionQueueRef.current = [];
      }
      for (const act of dropped) {
        updateActivityItem(
          { callId: act.callId },
          { status: "cancelled", output: `Steered mid-task: ${clean}` }
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            const toolName =
              act.workspaceToolName ||
              act.godToolName ||
              (act.actionType === "clipboardAction"
                ? "clipboardAction"
                : "proposeDesktopAction");
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: act.callId,
                name: toolName,
                result: `User steered mid-task before running this step. Keep completed work and follow the updated direction: ${clean}`,
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
      }
      if (dropped.length > 0) {
        pendingActionRef.current = null;
        setPendingAction(null);
        setQueuedApprovalCount(0);
      }
      const activeDiff = pendingFileDiffRef.current;
      if (activeDiff) {
        updateActivityItem(
          { callId: activeDiff.callId },
          { status: "cancelled", output: `Steered mid-task: ${clean}` }
        );
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: activeDiff.callId,
                name: "fileSystemOp",
                result: `User steered mid-task while reviewing file diff. Keep completed work and follow: ${clean}`,
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        pendingFileDiffRef.current = null;
        setPendingFileDiff(null);
      }
      window.skydiveDesktop?.setGhostTarget?.(null).catch(() => {});
      const doneSteps = (taskPlan?.steps || [])
        .filter((s) => s.status === "done")
        .map((s) => s.title);
      const steerPrompt =
        doneSteps.length > 0
          ? `MID-TASK STEERING (keep these completed steps as-is: ${doneSteps.join("; ")}): ${clean}`
          : `MID-TASK STEERING: ${clean}`;
      appendOrUpdateTranscript("user", `↪ Steer: ${clean}`);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && voiceStateRef.current === "live") {
        try {
          wsRef.current.send(JSON.stringify({ type: "text", text: steerPrompt }));
          return;
        } catch {
          // Fall through to sendAskQuery
        }
      }
      void sendAskQuery(steerPrompt, { includeScreen: isScreenSharing });
    },
    [
      appendOrUpdateTranscript,
      isScreenSharing,
      sendAskQuery,
      stopPlaybackQueue,
      taskPlan,
      updateActivityItem,
    ]
  );

  const addManualAnnotation = useCallback(
    (ann: Omit<ScreenAnnotation, "id" | "createdAt">) => {
      setAnnotations((prev) => [
        ...prev.slice(-11),
        {
          ...ann,
          displayId: ann.displayId || activeDisplayIdRef.current,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: Date.now(),
        },
      ]);
    },
    []
  );

  const removeAnnotation = useCallback((id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearAnnotations = useCallback(() => {
    setAnnotations([]);
    window.skydiveDesktop?.clearDesktopOverlay?.().catch(() => {});
  }, []);

  const clearTranscripts = useCallback(() => {
    setTranscripts([]);
  }, []);

  const clearGodActionLog = useCallback(() => {
    setGodActionLog([]);
    try {
      localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    window.skydiveDesktop?.clearAuditLog?.().catch(() => {});
  }, []);

  const clearActivityFeed = useCallback(() => {
    setActivityFeed((prev) =>
      prev.filter((item) => item.status === "running" || item.status === "awaiting_approval")
    );
    setLiveThoughtText("");
  }, []);

  const runningCount = useMemo(
    () => activityFeed.filter((item) => item.status === "running").length,
    [activityFeed]
  );

  const pendingApprovalCount = useMemo(
    () =>
      (pendingAction ? 1 : 0) +
      queuedApprovalCount +
      (pendingFileDiff ? 1 : 0),
    [pendingAction, pendingFileDiff, queuedApprovalCount]
  );

  const activityPhase: ActivityPhase = useMemo(() => {
    if (pendingApprovalCount > 0) return "awaiting_approval";
    if (runningCount > 0) return "running";
    if (isThinking || isSendingQuery) return "thinking";
    if (isSpeaking) return "speaking";
    return "idle";
  }, [isSendingQuery, isSpeaking, isThinking, pendingApprovalCount, runningCount]);

  const dismissError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  // Auto-start microphone on load & retry gracefully on interaction (with cooldown to avoid loops)
  useEffect(() => {
    if (!settings.autoStartMic) return;
    if (manualVoiceStopRef.current) return;

    const tryAutoStart = (source: "boot" | "pointer" | "key" | "move") => {
      if (!settingsRef.current.autoStartMic || manualVoiceStopRef.current) return;
      if (micPermissionDeniedRef.current && source === "move") return;
      if (inputAudioCtxRef.current?.state === "suspended") {
        inputAudioCtxRef.current.resume().catch(() => {});
      }
      if (outputAudioCtxRef.current?.state === "suspended") {
        outputAudioCtxRef.current.resume().catch(() => {});
      }
      const state = voiceStateRef.current;
      if (state === "live" || state === "connecting") return;

      const now = Date.now();
      const cooldownMs = state === "error" ? (source === "move" ? 20000 : 3000) : 4000;
      if (now - lastAutoStartAttemptRef.current < cooldownMs) return;
      lastAutoStartAttemptRef.current = now;
      void startVoiceSession();
    };

    const bootTimer = window.setTimeout(() => tryAutoStart("boot"), 650);
    const onPointer = () => tryAutoStart("pointer");
    const onKey = () => tryAutoStart("key");
    const onMove = () => tryAutoStart("move");

    window.addEventListener("pointerdown", onPointer, { passive: true });
    window.addEventListener("keydown", onKey, { passive: true });
    window.addEventListener("mousemove", onMove, { passive: true });

    return () => {
      window.clearTimeout(bootTimer);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMove);
    };
  }, [settings.autoStartMic, startVoiceSession]);

  // Gently poll foreground focused app name in Electron so header & per-app profiles stay fresh
  useEffect(() => {
    const getInfo = window.skydiveDesktop?.getForegroundWindowInfo;
    if (!getInfo) return;
    let cancelled = false;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const res = await getInfo();
        if (!cancelled && res && res.ok) {
          setActiveWindowInfo((prev) => {
            if (prev && prev.processName === res.processName && prev.title === res.title) {
              return prev;
            }
            return { title: res.title || "", processName: res.processName || "" };
          });
        }
      } catch {
        // Ignore transient Electron IPC errors
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (haltedBannerTimerRef.current) {
        window.clearTimeout(haltedBannerTimerRef.current);
        haltedBannerTimerRef.current = null;
      }
      if (fftTimerRef.current !== null) {
        window.clearInterval(fftTimerRef.current);
        fftTimerRef.current = null;
      }
      stopVoiceSession();
      stopScreenShare();
    };
  }, [stopScreenShare, stopVoiceSession]);

  return useMemo(
    () => ({
      voiceState,
      isMicMuted,
      isScreenSharing,
      isSystemAudioActive,
      isSendingQuery,
      micLevel,
      screenResolution,
      framesSentCount,
      errorMessage,
      haltedBanner,
      transcripts,
      annotations,
      pendingAction,
      pendingFileDiff,
      taskPlan,
      godActionLog,
      activityFeed,
      activityPhase,
      liveThoughtText,
      runningCount,
      pendingApprovalCount,
      audioBandsRef,
      activeWindowInfo,
      screenVideoRef,
      startVoiceSession,
      stopVoiceSession,
      toggleMicMute,
      setMicMuted,
      startScreenShare,
      stopScreenShare,
      sendAskQuery,
      approvePendingAction,
      denyPendingAction,
      approvePendingFileDiff,
      rejectPendingFileDiff,
      runDirectGodTool,
      clearGodActionLog,
      clearActivityFeed,
      cancelActivityItem,
      emergencyHalt,
      toggleTaskPlanPause,
      toggleTaskStepStatus,
      clearTaskPlan,
      steerActiveTask,
      addManualAnnotation,
      removeAnnotation,
      clearAnnotations,
      clearTranscripts,
      dismissError,
    }),
    [
      activeWindowInfo,
      activityFeed,
      activityPhase,
      addManualAnnotation,
      annotations,
      approvePendingAction,
      approvePendingFileDiff,
      cancelActivityItem,
      clearActivityFeed,
      clearAnnotations,
      clearGodActionLog,
      clearTaskPlan,
      clearTranscripts,
      denyPendingAction,
      dismissError,
      emergencyHalt,
      errorMessage,
      framesSentCount,
      godActionLog,
      haltedBanner,
      isMicMuted,
      isScreenSharing,
      isSendingQuery,
      isSystemAudioActive,
      liveThoughtText,
      micLevel,
      pendingAction,
      pendingApprovalCount,
      pendingFileDiff,
      rejectPendingFileDiff,
      removeAnnotation,
      runDirectGodTool,
      runningCount,
      screenResolution,
      sendAskQuery,
      setMicMuted,
      startScreenShare,
      startVoiceSession,
      steerActiveTask,
      stopScreenShare,
      stopVoiceSession,
      taskPlan,
      toggleMicMute,
      toggleTaskPlanPause,
      toggleTaskStepStatus,
      transcripts,
      voiceState,
    ]
  );
}
