import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DesktopActionType,
  GodActionLogEntry,
  GodToolName,
  MemoryEntry,
  OverlaySettings,
  PendingDesktopAction,
  PendingFileDiff,
  ScreenAnnotation,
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
import {
  base64Pcm16ToAudioBuffer,
  captureVideoFrameBase64,
  computeRmsLevel,
  float32ToPcm16Base64,
  type NormalizedCropRect,
} from "../utils/audio";
import { matchOfflineCommand } from "../utils/offlineCommands";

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
  fastest: 500,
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
      ? "Mode: GOD MODE ONLY (Full Windows Administrator Autonomy). You have unrestricted desktop, shell, process, file (auto-backed-up before write/delete), UI Automation (target buttons/fields by name), active window OCR (ocrActiveWindow), system control, persistent memory (memoryAction), local Outlook fallback (outlookAction), live Microsoft Office COM automation (officeContext, officeWord, officeExcel, officePowerPoint), universal local file engine (universalFile), and connected Google Workspace tools (workspaceGmail, workspaceCalendar, workspaceTasks, workspaceDrive, workspaceDocs, workspaceSheets). Read officeContext or inspect files before editing, verify Excel formulas after writes, and chain tools until finished. External Workspace/Outlook/Office/file mutations always require user confirmation via the overlay card."
      : "Mode: GOD MODE ONLY (Confirm Destructive Actions). Execute safe desktop, shell, inspection, Office read/context, UI Automation findElements, window, and read actions directly. Mark destructive shell commands or high-stakes actions with destructive=true / highStakes=true so the user can approve them. Mutating Workspace/Outlook/Office/file actions always prompt for confirmation.";

  const pacingGuidance =
    settings.pacing === "deliberate"
      ? "Pacing: Deliberate — explain step by step carefully before moving on."
      : settings.pacing === "fastest"
      ? "Pacing: Fastest — keep spoken responses ultra-concise and act immediately."
      : "Pacing: Balanced — concise, natural speed.";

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
  raw: Record<string, unknown>
): ScreenAnnotation {
  const shapeRaw = String(raw.shape || "box").toLowerCase();
  const shape: ScreenAnnotation["shape"] =
    shapeRaw === "circle" || shapeRaw === "arrow" ? shapeRaw : "box";
  const colorRaw = String(raw.color || "sky").toLowerCase();
  const color: ScreenAnnotation["color"] =
    colorRaw === "amber" || colorRaw === "emerald" || colorRaw === "rose"
      ? colorRaw
      : "sky";

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    shape,
    x: Math.max(0, Math.min(960, Number(raw.x) || 100)),
    y: Math.max(0, Math.min(960, Number(raw.y) || 100)),
    width: Math.max(36, Math.min(900, Number(raw.width) || 140)),
    height: Math.max(36, Math.min(900, Number(raw.height) || 90)),
    label: String(raw.label || "Here"),
    color,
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
  emergencyHalt: (reason?: string, opts?: { keepMicActive?: boolean }) => void;
  toggleTaskPlanPause: () => void;
  toggleTaskStepStatus: (stepId: string) => void;
  clearTaskPlan: () => void;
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
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const micGainNodeRef = useRef<GainNode | null>(null);
  const systemAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const frameTimerRef = useRef<number | null>(null);
  const fallbackPollTimerRef = useRef<number | null>(null);
  const activeDisplayIdRef = useRef<string | undefined>(undefined);
  const sessionAttemptIdRef = useRef<number>(0);
  const screenAttemptIdRef = useRef<number>(0);
  const userTurnOpenRef = useRef<boolean>(false);
  const assistantTurnOpenRef = useRef<boolean>(false);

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
      imagePreviewUrl?: string
    ) => {
      if (!text.trim()) return;
      setTranscripts((prev) => {
        if (appendToLast && prev.length > 0 && prev[prev.length - 1].role === role) {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          updated[updated.length - 1] = {
            ...last,
            text: last.text + text,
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
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    setMicLevel(0);
    setIsMicMuted(settingsRef.current.pushToTalk);
    setPendingAction(null);
    setPendingFileDiff(null);
  }, [stopPlaybackQueue]);

  const stopVoiceSession = useCallback(() => {
    manualVoiceStopRef.current = true;
    cleanupMediaAndSocket();
    setVoiceState("idle");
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

  // Enable/disable Electron physical cursor takeover monitor
  useEffect(() => {
    if (!window.skydiveDesktop) return;
    const shouldMonitor =
      settings.autoTakeoverOnInput &&
      (voiceState === "live" || Boolean(pendingAction) || Boolean(taskPlan && !taskPlan.paused));
    window.skydiveDesktop.setTakeoverMonitor(shouldMonitor).catch(() => {});
  }, [
    pendingAction,
    settings.autoTakeoverOnInput,
    taskPlan,
    voiceState,
  ]);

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

  const runDirectGodTool = useCallback(
    async (
      toolName: GodToolName,
      args: Record<string, unknown>,
      summary?: string
    ): Promise<{
      ok: boolean;
      message: string;
      stdout?: string;
      stderr?: string;
      elements?: UiElementInfo[];
    }> => {
      const label = summary || `${toolName}`;
      if (!window.skydiveDesktop?.executeGodAction) {
        const previewMsg =
          "Browser preview cannot run native Windows Admin calls directly — install Skydive Desktop (.exe) with Admin privileges to execute on your PC.";
        recordGodAction(toolName, label, false, previewMsg);
        return { ok: false, message: previewMsg };
      }
      try {
        const res = await window.skydiveDesktop.executeGodAction({ toolName, args });
        recordGodAction(toolName, label, Boolean(res.ok), res.message);
        return res;
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : "God Mode execution failed.";
        recordGodAction(toolName, label, false, errMsg);
        return { ok: false, message: errMsg };
      }
    },
    [recordGodAction]
  );

  const executeApprovedAction = useCallback(
    async (action: PendingDesktopAction) => {
      if (action.workspaceToolName) {
        let res: { ok: boolean; message: string };
        const wTool = action.workspaceToolName;
        const wArgs = action.workspaceArgs || {};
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
        recordGodAction(wTool, action.summary, res.ok, res.message);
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
          action.summary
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

      let resultText = `Approved and executed ${action.actionType}: ${action.summary}`;
      let ok = true;
      if (window.skydiveDesktop) {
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
        }
      }

      recordGodAction(action.actionType, action.summary, ok, resultText);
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
    [appendOrUpdateTranscript, recordGodAction, runDirectGodTool]
  );

  const handleClipboardToolCall = useCallback(
    async (callId: string, args: Record<string, unknown>) => {
      const op = String(args.operation || "read").toLowerCase();
      let result = "";
      try {
        if (op === "write") {
          const text = String(args.text ?? "");
          if (window.skydiveDesktop) {
            await window.skydiveDesktop.writeClipboardText(text);
          } else {
            await navigator.clipboard.writeText(text);
          }
          result = `Copied ${text.length} characters to Windows clipboard.`;
          appendOrUpdateTranscript("system", result, false);
        } else {
          const clipText = window.skydiveDesktop
            ? await window.skydiveDesktop.readClipboardText()
            : await navigator.clipboard.readText();
          result = clipText
            ? `Clipboard contents:\n${clipText.slice(0, 4000)}`
            : "Clipboard is currently empty.";
          appendOrUpdateTranscript("system", "Read text from clipboard.", false);
        }
      } catch (err: unknown) {
        result =
          err instanceof Error ? `Clipboard error: ${err.message}` : "Clipboard access denied.";
      }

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
    [appendOrUpdateTranscript]
  );

  const approvePendingAction = useCallback(async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    await executeApprovedAction(action);
  }, [executeApprovedAction, pendingAction]);

  const approvePendingFileDiff = useCallback(async () => {
    const diff = pendingFileDiff;
    if (!diff) return;
    setPendingFileDiff(null);
    const res = await runDirectGodTool("fileSystemOp", diff.godArgs, `Write ${diff.filePath}`);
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
  }, [appendOrUpdateTranscript, pendingFileDiff, runDirectGodTool]);

  const rejectPendingFileDiff = useCallback(() => {
    const diff = pendingFileDiff;
    if (!diff) return;
    setPendingFileDiff(null);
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
  }, [appendOrUpdateTranscript, pendingFileDiff]);

  const denyPendingAction = useCallback(() => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "toolResponse",
            callId: action.callId,
            name:
              action.workspaceToolName ||
              action.godToolName ||
              "proposeDesktopAction",
            result: "User denied this action. Do not perform it.",
          })
        );
      } catch {
        // Ignore closed socket
      }
    }
    appendOrUpdateTranscript("system", `Action cancelled: ${action.summary}`, false);
  }, [appendOrUpdateTranscript, pendingAction]);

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
      if (pendingAction) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: pendingAction.callId,
                name:
                  pendingAction.workspaceToolName ||
                  pendingAction.godToolName ||
                  "proposeDesktopAction",
                result: "User interrupted/halted execution. Stop all actions immediately.",
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        setPendingAction(null);
      }
      if (pendingFileDiff) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(
              JSON.stringify({
                type: "toolResponse",
                callId: pendingFileDiff.callId,
                name: "fileSystemOp",
                result: "User halted execution while reviewing file diff.",
              })
            );
          } catch {
            // Ignore closed socket
          }
        }
        setPendingFileDiff(null);
      }
      setHaltedBanner(reason);
      appendOrUpdateTranscript("system", reason, false);
      window.setTimeout(() => {
        setHaltedBanner(null);
      }, 3500);
    },
    [appendOrUpdateTranscript, pendingAction, pendingFileDiff, stopPlaybackQueue]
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

    const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
    if (screenAudioTrack && settingsRef.current.includeSystemAudio) {
      const audioOnlyStream = new MediaStream([screenAudioTrack]);
      const sysSrc = ctx.createMediaStreamSource(audioOnlyStream);
      const sysGain = ctx.createGain();
      sysGain.gain.value = 0.85;
      sysSrc.connect(sysGain);
      sysGain.connect(processor);
      systemAudioSourceRef.current = sysSrc;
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
            appendOrUpdateTranscript(
              "system",
              `Skydive God Mode active (${settingsRef.current.voiceName} · ${settingsRef.current.pacing}).`,
              false
            );
          } else if (msg.type === "audio" && msg.data && outputAudioCtxRef.current) {
            const ctx = outputAudioCtxRef.current;
            const buffer = base64Pcm16ToAudioBuffer(ctx, msg.data, 24000);
            if (buffer) {
              const source = ctx.createBufferSource();
              source.buffer = buffer;
              source.connect(ctx.destination);

              const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
              source.start(startAt);
              nextStartTimeRef.current = startAt + buffer.duration;
              activeSourcesRef.current.add(source);
              source.onended = () => {
                activeSourcesRef.current.delete(source);
              };
            }
          } else if (msg.type === "annotation" && msg.annotation) {
            const ann = normalizeAnnotationPayload(msg.annotation);
            setAnnotations((prev) => [...prev.slice(-5), ann]);
          } else if (msg.type === "taskPlan" && msg.args) {
            const title = String(msg.args.title || "Workflow Plan");
            const rawSteps = Array.isArray(msg.args.steps) ? msg.args.steps : [];
            setTaskPlan({
              id: `${Date.now()}`,
              title,
              paused: false,
              steps: rawSteps.map((s, idx) => ({
                id: `step-${idx}-${Date.now()}`,
                title: String(s),
                status: "pending",
              })),
            });
          } else if (msg.type === "clipboardAction" && msg.callId && msg.args) {
            void handleClipboardToolCall(msg.callId, msg.args);
          } else if (msg.type === "workspaceAction" && msg.toolName && msg.callId && msg.args) {
            const wsToolName = msg.toolName as WorkspaceToolName;
            const args = msg.args;
            const { summary, target } = summarizeWorkspaceCall(wsToolName, args);
            const mutating = isMutatingWorkspaceCall(wsToolName, args);
            const wsAction: PendingDesktopAction = {
              id: `${Date.now()}`,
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
            if (!mutating) {
              void executeApprovedAction(wsAction);
            } else {
              setPendingAction(wsAction);
            }
          } else if (msg.type === "godAction" && msg.toolName && msg.callId && msg.args) {
            const toolName = msg.toolName;
            const args = msg.args;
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

            const canAutoRun =
              settingsRef.current.godAutonomy === "full_auto" || !isDestructive;

            const godAction: PendingDesktopAction = {
              id: `${Date.now()}`,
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

            if (
              toolName === "fileSystemOp" &&
              opStr === "write" &&
              settingsRef.current.diffPreviewBeforeWrite &&
              window.skydiveDesktop?.readFileText
            ) {
              const targetPath = String(args.path || "");
              const afterContent = String(args.content ?? "");
              void window.skydiveDesktop
                .readFileText(targetPath)
                .then((existing) => {
                  setPendingFileDiff({
                    id: `${Date.now()}`,
                    callId: msg.callId!,
                    filePath: targetPath,
                    beforeContent: existing.exists ? existing.content : "",
                    afterContent,
                    reason: existing.exists
                      ? "Overwriting an existing file"
                      : "Creating a new file",
                    godArgs: args,
                  });
                })
                .catch(() => setPendingAction(godAction));
            } else if (canAutoRun) {
              void executeApprovedAction(godAction);
            } else {
              setPendingAction(godAction);
            }
          } else if (msg.type === "proposedAction" && msg.callId && msg.args) {
            const args = msg.args;
            const typeRaw = String(args.actionType || "click") as DesktopActionType;
            const actionType: DesktopActionType = VALID_ACTION_TYPES.has(typeRaw)
              ? typeRaw
              : "click";

            const isGodFullAuto = settingsRef.current.godAutonomy === "full_auto";
            const requiresApproval =
              settingsRef.current.requireActionApproval !== false ||
              !isGodFullAuto ||
              Boolean(args.highStakes) ||
              actionType === "click" ||
              actionType === "doubleClick" ||
              actionType === "rightClick" ||
              actionType === "drag";

            const proposed: PendingDesktopAction = {
              id: `${Date.now()}`,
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

            if (!proposed.requiresApproval) {
              void executeApprovedAction(proposed);
            } else {
              setPendingAction(proposed);
            }
          } else if (msg.type === "interrupted") {
            stopPlaybackQueue();
            userTurnOpenRef.current = false;
            assistantTurnOpenRef.current = false;
          } else if (msg.type === "turnComplete") {
            userTurnOpenRef.current = false;
            assistantTurnOpenRef.current = false;
          } else if (msg.type === "inputTranscript" && msg.text) {
            const shouldAppend = userTurnOpenRef.current;
            userTurnOpenRef.current = true;
            assistantTurnOpenRef.current = false;
            appendOrUpdateTranscript("user", msg.text, shouldAppend);
            extensionsRef.current.onVoiceTranscript?.(msg.text);
          } else if (msg.type === "outputTranscript" && msg.text) {
            const shouldAppend = assistantTurnOpenRef.current;
            assistantTurnOpenRef.current = true;
            userTurnOpenRef.current = false;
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
        setErrorMessage("WebSocket connection to Skydive voice bridge failed.");
        cleanupMediaAndSocket();
        setVoiceState("error");
      };

      ws.onclose = () => {
        if (voiceStateRef.current !== "idle" && voiceStateRef.current !== "error") {
          stopVoiceSession();
        }
      };

      const source = inputCtx.createMediaStreamSource(micStream);
      const micGain = inputCtx.createGain();
      micGain.gain.value = isMicMutedRef.current ? 0 : 1;
      micGainNodeRef.current = micGain;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(micGain);
      micGain.connect(processor);
      attachSystemAudioToInput(inputCtx, processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        const samples = e.inputBuffer.getChannelData(0);
        const sysActive =
          Boolean(screenStreamRef.current?.getAudioTracks().length) &&
          settingsRef.current.includeSystemAudio;
        if (isMicMutedRef.current && !sysActive) {
          setMicLevel(0);
          return;
        }
        setMicLevel(isMicMutedRef.current ? 0 : computeRmsLevel(samples));
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            const base64 = float32ToPcm16Base64(samples);
            wsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
          } catch {
            // Ignore closed socket
          }
        }
      };
    } catch (err: unknown) {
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
    executeApprovedAction,
    handleClipboardToolCall,
    stopPlaybackQueue,
    stopVoiceSession,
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

  useEffect(() => {
    if (!isScreenSharing) return;
    if (frameTimerRef.current !== null) {
      window.clearInterval(frameTimerRef.current);
    }
    const intervalMs = PACING_INTERVAL_MS[settings.pacing] || 1000;
    frameTimerRef.current = window.setInterval(() => {
      if (
        !settingsRef.current.autoSendScreenFrames ||
        !wsRef.current ||
        wsRef.current.readyState !== WebSocket.OPEN ||
        voiceStateRef.current !== "live"
      ) {
        return;
      }
      const frameBase64 = captureVideoFrameBase64(screenVideoRef.current, 1280, 0.72);
      if (frameBase64) {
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
    }, intervalMs);

    return () => {
      if (frameTimerRef.current !== null) {
        window.clearInterval(frameTimerRef.current);
        frameTimerRef.current = null;
      }
    };
  }, [isScreenSharing, settings.pacing]);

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
      const trimmed = prompt.trim();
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
        !cropRect
      ) {
        try {
          if (systemInstructionOverride?.trim()) {
            wsRef.current.send(
              JSON.stringify({
                type: "contextUpdate",
                systemInstruction: systemInstructionOverride.trim(),
              })
            );
          }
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
          }),
        });

        const rawText = await res.text();
        let payload: {
          text?: string;
          annotations?: Array<Record<string, unknown>>;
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
          setAnnotations(payload.annotations.map(normalizeAnnotationPayload));
        }

        appendOrUpdateTranscript(
          "assistant",
          payload.text || "No response text returned.",
          false,
          Boolean(imageBase64)
        );
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to send prompt to Skydive."
        );
      } finally {
        setIsSendingQuery(false);
      }
    },
    [appendOrUpdateTranscript, isScreenSharing]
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

  const addManualAnnotation = useCallback(
    (ann: Omit<ScreenAnnotation, "id" | "createdAt">) => {
      setAnnotations((prev) => [
        ...prev.slice(-5),
        {
          ...ann,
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

  const dismissError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  // Auto-start microphone on load & retry gracefully on interaction (with cooldown to avoid loops)
  useEffect(() => {
    if (!settings.autoStartMic) return;
    if (manualVoiceStopRef.current) return;

    const tryAutoStart = (source: "boot" | "pointer" | "key" | "move") => {
      if (!settingsRef.current.autoStartMic || manualVoiceStopRef.current) return;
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

  useEffect(() => {
    return () => {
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
      emergencyHalt,
      toggleTaskPlanPause,
      toggleTaskStepStatus,
      clearTaskPlan,
      addManualAnnotation,
      removeAnnotation,
      clearAnnotations,
      clearTranscripts,
      dismissError,
    }),
    [
      addManualAnnotation,
      annotations,
      approvePendingAction,
      approvePendingFileDiff,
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
      micLevel,
      pendingAction,
      pendingFileDiff,
      rejectPendingFileDiff,
      removeAnnotation,
      runDirectGodTool,
      screenResolution,
      sendAskQuery,
      setMicMuted,
      startScreenShare,
      startVoiceSession,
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
