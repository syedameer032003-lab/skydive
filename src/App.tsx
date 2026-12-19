import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  CalendarClock,
  ExternalLink,
  FileText,
  Globe,
  Keyboard,
  Layers,
  Monitor,
  Pin,
  ShieldAlert,
  SlidersHorizontal,
  X,
  Zap,
} from "lucide-react";
import { AiCursorOverlay } from "./components/AiCursorOverlay";
import { AnnotationOverlay } from "./components/AnnotationOverlay";
import { AutomationHubPanel, type HubSubTab } from "./components/AutomationHubPanel";
import { DiffPreviewModal } from "./components/DiffPreviewModal";
import { ExecutionViewer } from "./components/ExecutionViewer";
import { FloatingOverlay } from "./components/FloatingOverlay";
import { GodModePanel } from "./components/GodModePanel";
import { GoogleWorkspacePanel } from "./components/GoogleWorkspacePanel";
import { MiniActivityCmdline } from "./components/MiniActivityCmdline";
import { OfficeAndFilesPanel } from "./components/OfficeAndFilesPanel";
import { QuantumGlassDefs } from "./components/QuantumGlassDefs";
import { MatrixRainCanvas } from "./components/MatrixRainCanvas";
import {
  QuickCommandPalette,
  type QuickToolTarget,
} from "./components/QuickCommandPalette";
import { RegionSnipper } from "./components/RegionSnipper";
import { RoutinesPanel } from "./components/RoutinesPanel";
import { ShortcutsPanel } from "./components/ShortcutsPanel";
import { TransparencyPanel } from "./components/TransparencyPanel";
import { WindowsBuildPanel } from "./components/WindowsBuildPanel";
import { useSkydiveSession } from "./hooks/useSkydiveSession";
import {
  buildDailyBriefingText,
  googleWorkspaceSignIn,
  initWorkspaceAuth,
  setOnWorkspaceUnauthorized,
  workspaceLogout,
} from "./services/googleWorkspace";
import type { User } from "firebase/auth";
import type {
  AppContextRule,
  ClipboardHistoryItem,
  ControlPermissions,
  CrtPhosphorTheme,
  MemoryEntry,
  OverlayCorner,
  OverlaySettings,
  PerAppPermissionProfile,
  PermissionRule,
  ScheduledRoutine,
  ScreenCaptureMode,
  ShortcutActionId,
  ShortcutBinding,
  TaskPlan,
  VoiceMacro,
  WorkflowProfileId,
} from "./types/skydive";
import {
  DEFAULT_SHORTCUTS,
  WORKFLOW_PROFILES,
  matchesShortcutCombo,
} from "./utils/shortcuts";
import { matchOfflineCommand } from "./utils/offlineCommands";
import type { AppPlaybookAction } from "./utils/appPlaybooks";
import { playSynthCue } from "./utils/synthSfx";

type PrefsSection =
  | "transparency"
  | "activity"
  | "god"
  | "office"
  | "google"
  | "hub"
  | "routines"
  | "shortcuts"
  | "windows";

const STORAGE_SHORTCUTS_KEY = "skydive_shortcuts_v1";
const STORAGE_SETTINGS_KEY = "skydive_settings_v1";
const STORAGE_ROUTINES_KEY = "skydive_routines_v1";
const STORAGE_MEMORY_KEY = "skydive_memory_v1";
const STORAGE_VOICE_MACROS_KEY = "skydive_voice_macros_v1";
const STORAGE_APP_CONTEXT_KEY = "skydive_app_context_v1";
const STORAGE_PERMISSIONS_KEY = "skydive_permissions_v1";
const STORAGE_CLIPBOARD_KEY = "skydive_clipboard_v1";

const DEFAULT_SETTINGS: OverlaySettings = {
  alwaysOnTop: true,
  opacity: 0.86,
  backdropBlur: 18,
  matrixDensity: 1.0,
  matrixGlow: 1.05,
  acrylicTint: "obsidian",
  clickThrough: false,
  compactMode: false,
  voiceName: "Zephyr",
  pushToTalk: false,
  autoStartMic: true,
  includeSystemAudio: true,
  autoSendScreenFrames: true,
  captureMode: "auto",
  desktopNotifications: true,
  frameIntervalMs: 1000,
  activeProfile: "general",
  skydiveMode: "god",
  godAutonomy: "confirm_destructive",
  pacing: "balanced",
  modelSpeed: "balanced",
  adaptiveFrameCapture: true,
  ghostTargetPreview: true,
  requireActionApproval: false,
  autoTakeoverOnInput: true,
  wakeWordEnabled: false,
  wakeWord: "hey skydive",
  appContextAutoSwitch: true,
  offlineCommandsEnabled: true,
  diffPreviewBeforeWrite: true,
  healthWatchdogEnabled: true,
  healthCpuThreshold: 90,
  healthRamThreshold: 88,
  healthDiskMinGB: 15,
  quickPaletteShortcut: "Ctrl+K",
  aiCursorEnabled: true,
  aiCursorStyle: "orbital",
  aiCursorAccent: "emerald",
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
  phosphorTheme: "matrix",
  audioReactiveRain: true,
  soundEffectsEnabled: true,
  autoCollapseIdle: false,
  snapCorner: "center",
  toggleActivityShortcut: "Ctrl+Shift+A",
  perAppProfiles: [],
  customRules: [
    {
      id: "rule-1",
      text: "Prefer keyboard shortcuts and concise steps when guiding me.",
      enabled: true,
    },
  ],
  systemInstruction: WORKFLOW_PROFILES[0].systemInstruction,
};

function loadInitialShortcuts(): ShortcutBinding[] {
  try {
    const raw = localStorage.getItem(STORAGE_SHORTCUTS_KEY);
    if (!raw) return DEFAULT_SHORTCUTS;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return DEFAULT_SHORTCUTS;
    const record = parsed as Record<string, unknown>;
    return DEFAULT_SHORTCUTS.map((item) => ({
      ...item,
      combo:
        typeof record[item.id] === "string" && record[item.id]
          ? String(record[item.id])
          : item.defaultCombo,
    }));
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

function loadInitialSettings(): OverlaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<OverlaySettings> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_SETTINGS;

    const validTints = new Set(["obsidian", "slate", "graphite"]);
    const validVoices = new Set(["Zephyr", "Puck", "Charon", "Kore", "Fenrir"]);
    const validProfiles = new Set(["general", "coding", "data", "writing"]);
    const validGodAutonomy = new Set(["full_auto", "confirm_destructive"]);
    const validPacing = new Set(["deliberate", "balanced", "fastest"]);
    const validModelSpeed = new Set(["turbo", "balanced", "deep"]);
    const validCursorStyles = new Set(["orbital", "plasma", "beacon", "prism"]);
    const validCursorAccents = new Set(["cyan", "amber", "emerald", "violet"]);

    const opacityNum = Number(parsed.opacity);
    const blurNum = Number(parsed.backdropBlur);
    const intervalNum = Number(parsed.frameIntervalMs);

    return {
      ...DEFAULT_SETTINGS,
      alwaysOnTop:
        typeof parsed.alwaysOnTop === "boolean"
          ? parsed.alwaysOnTop
          : DEFAULT_SETTINGS.alwaysOnTop,
      opacity: Number.isFinite(opacityNum)
        ? Math.max(0.15, Math.min(1, opacityNum))
        : DEFAULT_SETTINGS.opacity,
      backdropBlur: Number.isFinite(blurNum)
        ? Math.max(0, Math.min(32, blurNum))
        : DEFAULT_SETTINGS.backdropBlur,
      matrixDensity: Number.isFinite(Number(parsed.matrixDensity))
        ? Math.max(0.25, Math.min(1.8, Number(parsed.matrixDensity)))
        : DEFAULT_SETTINGS.matrixDensity,
      matrixGlow: Number.isFinite(Number(parsed.matrixGlow))
        ? Math.max(0, Math.min(1.8, Number(parsed.matrixGlow)))
        : DEFAULT_SETTINGS.matrixGlow,
      acrylicTint: validTints.has(String(parsed.acrylicTint))
        ? (parsed.acrylicTint as OverlaySettings["acrylicTint"])
        : DEFAULT_SETTINGS.acrylicTint,
      clickThrough:
        typeof parsed.clickThrough === "boolean"
          ? parsed.clickThrough
          : DEFAULT_SETTINGS.clickThrough,
      compactMode:
        typeof parsed.compactMode === "boolean"
          ? parsed.compactMode
          : DEFAULT_SETTINGS.compactMode,
      voiceName: validVoices.has(String(parsed.voiceName))
        ? (parsed.voiceName as OverlaySettings["voiceName"])
        : DEFAULT_SETTINGS.voiceName,
      pushToTalk:
        typeof parsed.pushToTalk === "boolean"
          ? parsed.pushToTalk
          : DEFAULT_SETTINGS.pushToTalk,
      autoStartMic:
        typeof parsed.autoStartMic === "boolean"
          ? parsed.autoStartMic
          : DEFAULT_SETTINGS.autoStartMic,
      includeSystemAudio:
        typeof parsed.includeSystemAudio === "boolean"
          ? parsed.includeSystemAudio
          : DEFAULT_SETTINGS.includeSystemAudio,
      autoSendScreenFrames:
        typeof parsed.autoSendScreenFrames === "boolean"
          ? parsed.autoSendScreenFrames
          : DEFAULT_SETTINGS.autoSendScreenFrames,
      captureMode:
        parsed.captureMode === "webrtc" ||
        parsed.captureMode === "snapshot" ||
        parsed.captureMode === "auto"
          ? (parsed.captureMode as ScreenCaptureMode)
          : DEFAULT_SETTINGS.captureMode,
      desktopNotifications:
        typeof parsed.desktopNotifications === "boolean"
          ? parsed.desktopNotifications
          : DEFAULT_SETTINGS.desktopNotifications,
      frameIntervalMs: Number.isFinite(intervalNum)
        ? Math.max(250, Math.min(5000, intervalNum))
        : DEFAULT_SETTINGS.frameIntervalMs,
      activeProfile: validProfiles.has(String(parsed.activeProfile))
        ? (parsed.activeProfile as OverlaySettings["activeProfile"])
        : DEFAULT_SETTINGS.activeProfile,
      skydiveMode: "god",
      godAutonomy: validGodAutonomy.has(String(parsed.godAutonomy))
        ? (parsed.godAutonomy as OverlaySettings["godAutonomy"])
        : DEFAULT_SETTINGS.godAutonomy,
      pacing: validPacing.has(String(parsed.pacing))
        ? (parsed.pacing as OverlaySettings["pacing"])
        : DEFAULT_SETTINGS.pacing,
      modelSpeed: validModelSpeed.has(String(parsed.modelSpeed))
        ? (parsed.modelSpeed as OverlaySettings["modelSpeed"])
        : DEFAULT_SETTINGS.modelSpeed,
      adaptiveFrameCapture:
        typeof parsed.adaptiveFrameCapture === "boolean"
          ? parsed.adaptiveFrameCapture
          : DEFAULT_SETTINGS.adaptiveFrameCapture,
      ghostTargetPreview:
        typeof parsed.ghostTargetPreview === "boolean"
          ? parsed.ghostTargetPreview
          : DEFAULT_SETTINGS.ghostTargetPreview,
      requireActionApproval:
        typeof parsed.requireActionApproval === "boolean"
          ? parsed.requireActionApproval
          : DEFAULT_SETTINGS.requireActionApproval,
      autoTakeoverOnInput:
        typeof parsed.autoTakeoverOnInput === "boolean"
          ? parsed.autoTakeoverOnInput
          : DEFAULT_SETTINGS.autoTakeoverOnInput,
      wakeWordEnabled:
        typeof parsed.wakeWordEnabled === "boolean"
          ? parsed.wakeWordEnabled
          : DEFAULT_SETTINGS.wakeWordEnabled,
      wakeWord:
        typeof parsed.wakeWord === "string" && parsed.wakeWord.trim()
          ? parsed.wakeWord.trim().toLowerCase()
          : DEFAULT_SETTINGS.wakeWord,
      appContextAutoSwitch:
        typeof parsed.appContextAutoSwitch === "boolean"
          ? parsed.appContextAutoSwitch
          : DEFAULT_SETTINGS.appContextAutoSwitch,
      offlineCommandsEnabled:
        typeof parsed.offlineCommandsEnabled === "boolean"
          ? parsed.offlineCommandsEnabled
          : DEFAULT_SETTINGS.offlineCommandsEnabled,
      diffPreviewBeforeWrite:
        typeof parsed.diffPreviewBeforeWrite === "boolean"
          ? parsed.diffPreviewBeforeWrite
          : DEFAULT_SETTINGS.diffPreviewBeforeWrite,
      healthWatchdogEnabled:
        typeof parsed.healthWatchdogEnabled === "boolean"
          ? parsed.healthWatchdogEnabled
          : DEFAULT_SETTINGS.healthWatchdogEnabled,
      healthCpuThreshold: Number.isFinite(Number(parsed.healthCpuThreshold))
        ? Math.max(50, Math.min(99, Number(parsed.healthCpuThreshold)))
        : DEFAULT_SETTINGS.healthCpuThreshold,
      healthRamThreshold: Number.isFinite(Number(parsed.healthRamThreshold))
        ? Math.max(50, Math.min(99, Number(parsed.healthRamThreshold)))
        : DEFAULT_SETTINGS.healthRamThreshold,
      healthDiskMinGB: Number.isFinite(Number(parsed.healthDiskMinGB))
        ? Math.max(1, Math.min(500, Number(parsed.healthDiskMinGB)))
        : DEFAULT_SETTINGS.healthDiskMinGB,
      quickPaletteShortcut:
        typeof parsed.quickPaletteShortcut === "string" && parsed.quickPaletteShortcut.trim()
          ? parsed.quickPaletteShortcut.trim()
          : DEFAULT_SETTINGS.quickPaletteShortcut,
      aiCursorEnabled:
        typeof parsed.aiCursorEnabled === "boolean"
          ? parsed.aiCursorEnabled
          : DEFAULT_SETTINGS.aiCursorEnabled,
      aiCursorStyle: validCursorStyles.has(String(parsed.aiCursorStyle))
        ? (parsed.aiCursorStyle as OverlaySettings["aiCursorStyle"])
        : DEFAULT_SETTINGS.aiCursorStyle,
      aiCursorAccent: validCursorAccents.has(String(parsed.aiCursorAccent))
        ? (parsed.aiCursorAccent as OverlaySettings["aiCursorAccent"])
        : DEFAULT_SETTINGS.aiCursorAccent,
      controlPermissions: (() => {
        const defaults = DEFAULT_SETTINGS.controlPermissions;
        const raw = parsed.controlPermissions as Partial<Record<keyof ControlPermissions, unknown>> | undefined;
        if (!raw || typeof raw !== "object") return defaults;
        return {
          allowMouseKeyboard: typeof raw.allowMouseKeyboard === "boolean" ? raw.allowMouseKeyboard : defaults.allowMouseKeyboard,
          allowShellCommands: typeof raw.allowShellCommands === "boolean" ? raw.allowShellCommands : defaults.allowShellCommands,
          allowFileAccess: typeof raw.allowFileAccess === "boolean" ? raw.allowFileAccess : defaults.allowFileAccess,
          allowProcessControl: typeof raw.allowProcessControl === "boolean" ? raw.allowProcessControl : defaults.allowProcessControl,
          allowClipboardSync: typeof raw.allowClipboardSync === "boolean" ? raw.allowClipboardSync : defaults.allowClipboardSync,
          allowUiAutomation: typeof raw.allowUiAutomation === "boolean" ? raw.allowUiAutomation : defaults.allowUiAutomation,
          allowOfficeControl: typeof raw.allowOfficeControl === "boolean" ? raw.allowOfficeControl : defaults.allowOfficeControl,
          allowSystemPower: typeof raw.allowSystemPower === "boolean" ? raw.allowSystemPower : defaults.allowSystemPower,
          allowWorkspaceControl: typeof raw.allowWorkspaceControl === "boolean" ? raw.allowWorkspaceControl : defaults.allowWorkspaceControl,
          allowWebSearch: typeof raw.allowWebSearch === "boolean" ? raw.allowWebSearch : defaults.allowWebSearch,
          allowDirectAutonomousInput: typeof raw.allowDirectAutonomousInput === "boolean" ? raw.allowDirectAutonomousInput : defaults.allowDirectAutonomousInput,
        };
      })(),
      phosphorTheme:
        parsed.phosphorTheme === "matrix" ||
        parsed.phosphorTheme === "amber" ||
        parsed.phosphorTheme === "bone"
          ? (parsed.phosphorTheme as CrtPhosphorTheme)
          : DEFAULT_SETTINGS.phosphorTheme,
      audioReactiveRain:
        typeof parsed.audioReactiveRain === "boolean"
          ? parsed.audioReactiveRain
          : DEFAULT_SETTINGS.audioReactiveRain,
      soundEffectsEnabled:
        typeof parsed.soundEffectsEnabled === "boolean"
          ? parsed.soundEffectsEnabled
          : DEFAULT_SETTINGS.soundEffectsEnabled,
      autoCollapseIdle:
        typeof parsed.autoCollapseIdle === "boolean"
          ? parsed.autoCollapseIdle
          : DEFAULT_SETTINGS.autoCollapseIdle,
      snapCorner:
        parsed.snapCorner === "center" ||
        parsed.snapCorner === "top-left" ||
        parsed.snapCorner === "top-right" ||
        parsed.snapCorner === "bottom-left" ||
        parsed.snapCorner === "bottom-right"
          ? (parsed.snapCorner as OverlayCorner)
          : DEFAULT_SETTINGS.snapCorner,
      toggleActivityShortcut:
        typeof parsed.toggleActivityShortcut === "string" &&
        parsed.toggleActivityShortcut.trim()
          ? parsed.toggleActivityShortcut.trim()
          : DEFAULT_SETTINGS.toggleActivityShortcut,
      perAppProfiles: Array.isArray(parsed.perAppProfiles)
        ? parsed.perAppProfiles.filter(
            (p): p is PerAppPermissionProfile =>
              Boolean(p) &&
              typeof p === "object" &&
              typeof p.id === "string" &&
              typeof p.appMatch === "string" &&
              (p.mode === "trusted" ||
                p.mode === "confirm_all" ||
                p.mode === "readonly") &&
              typeof p.enabled === "boolean"
          )
        : DEFAULT_SETTINGS.perAppProfiles,
      customRules: Array.isArray(parsed.customRules)
        ? parsed.customRules.filter(
            (r): r is OverlaySettings["customRules"][number] =>
              Boolean(r) &&
              typeof r === "object" &&
              typeof r.id === "string" &&
              typeof r.text === "string" &&
              typeof r.enabled === "boolean"
          )
        : DEFAULT_SETTINGS.customRules,
      systemInstruction:
        typeof parsed.systemInstruction === "string" && parsed.systemInstruction.trim()
          ? parsed.systemInstruction
          : DEFAULT_SETTINGS.systemInstruction,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialRoutines(): ScheduledRoutine[] {
  try {
    const raw = localStorage.getItem(STORAGE_ROUTINES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScheduledRoutine[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsSection, setPrefsSection] = useState<PrefsSection>("transparency");
  const [hubSubTabRequest, setHubSubTabRequest] = useState<{
    tab: HubSubTab;
    nonce: number;
  }>({ tab: "apps", nonce: 0 });
  const [activityDockOpen, setActivityDockOpen] = useState(true);
  const [isDocHidden, setIsDocHidden] = useState(false);
  const [idleCollapsed, setIdleCollapsed] = useState(false);
  const lastInteractionRef = useRef<number>(Date.now());
  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>(loadInitialShortcuts);
  const [settings, setSettings] = useState<OverlaySettings>(loadInitialSettings);
  const [routines, setRoutines] = useState<ScheduledRoutine[]>(loadInitialRoutines);
  const [memories, setMemories] = useState<MemoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MEMORY_KEY);
      const parsed = raw ? (JSON.parse(raw) as MemoryEntry[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [voiceMacros, setVoiceMacros] = useState<VoiceMacro[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_VOICE_MACROS_KEY);
      const parsed = raw ? (JSON.parse(raw) as VoiceMacro[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Ignore
    }
    return [
      {
        id: "vm-morning",
        name: "Morning Kickoff",
        triggerPhrase: "start morning routine",
        steps: [
          { id: "vm-1", kind: "offline", value: "open chrome" },
          { id: "vm-2", kind: "prompt", value: "Check my unread emails and today's calendar events." },
        ],
        createdAt: new Date().toISOString(),
      },
    ];
  });
  const [appContextRules, setAppContextRules] = useState<AppContextRule[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_APP_CONTEXT_KEY);
      const parsed = raw ? (JSON.parse(raw) as AppContextRule[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Ignore
    }
    return [
      { id: "ctx-code", appMatch: "code", profileId: "coding", instructionNote: "Prefer concise code diffs.", enabled: true },
      { id: "ctx-excel", appMatch: "excel", profileId: "data", instructionNote: "Focus on formulas and tables.", enabled: true },
    ];
  });
  const [permissionRules, setPermissionRules] = useState<PermissionRule[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PERMISSIONS_KEY);
      const parsed = raw ? (JSON.parse(raw) as PermissionRule[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [clipboardHistory, setClipboardHistory] = useState<ClipboardHistoryItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CLIPBOARD_KEY);
      const parsed = raw ? (JSON.parse(raw) as ClipboardHistoryItem[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeForegroundApp, setActiveForegroundApp] = useState<{ title: string; processName: string } | null>(null);
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [isSnipping, setIsSnipping] = useState(false);
  const [isElectron, setIsElectron] = useState(false);
  const [isElevated, setIsElevated] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(true);
  const [openAtLogin, setOpenAtLogin] = useState(false);
  const [runtimeLabel, setRuntimeLabel] = useState("Windows Web Runtime (Browser)");
  const [lastTriggeredId, setLastTriggeredId] = useState<ShortcutActionId | null>(null);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [demoCursorCount, setDemoCursorCount] = useState(0);

  // Google Workspace Auth state (token kept strictly in memory in googleWorkspace service)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [wsUser, setWsUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastEscTimeRef = useRef<number>(0);
  const registeredGlobalIdsRef = useRef<Set<string>>(new Set());
  const lastHealthAlertRef = useRef<number>(0);
  const lastVoiceMacroRunRef = useRef<number>(0);
  const lastAppContextMatchRef = useRef<string>("");

  const persistMemories = useCallback(
    (nextOrUpdater: MemoryEntry[] | ((prev: MemoryEntry[]) => MemoryEntry[])) => {
      setMemories((prev) => {
        const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
        try {
          localStorage.setItem(STORAGE_MEMORY_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    []
  );

  const handleMemoryTool = useCallback(
    (args: Record<string, unknown>) => {
      const op = String(args.operation || "list").toLowerCase();
      if (op === "list") {
        if (memories.length === 0) return { ok: true, message: "Long-term memory is empty." };
        return {
          ok: true,
          message: memories.map((m) => `[${m.category}] ${m.key}: ${m.value}`).join("\n"),
        };
      }
      if (op === "save") {
        const key = String(args.key || "").trim();
        const value = String(args.value || "").trim();
        const catRaw = String(args.category || "fact").toLowerCase();
        const category: MemoryEntry["category"] =
          catRaw === "contact" || catRaw === "preference" || catRaw === "project"
            ? catRaw
            : "fact";
        if (!key || !value) return { ok: false, message: "Memory key and value are required." };
        persistMemories((prev) => [
          { id: `mem-${Date.now()}`, category, key, value, updatedAt: new Date().toISOString() },
          ...prev.filter((m) => m.key.toLowerCase() !== key.toLowerCase()),
        ]);
        return { ok: true, message: `Saved memory "${key}": ${value}` };
      }
      if (op === "delete") {
        const key = String(args.key || "").trim().toLowerCase();
        persistMemories((prev) => prev.filter((m) => m.key.toLowerCase() !== key));
        return { ok: true, message: `Deleted memory "${key}".` };
      }
      return { ok: false, message: `Unknown memory operation: ${op}` };
    },
    [memories, persistMemories]
  );

  const session = useSkydiveSession(settings, {
    memories,
    onMemoryTool: handleMemoryTool,
    onVoiceTranscript: (spokenText) => {
      const norm = spokenText.toLowerCase();
      if (Date.now() - lastVoiceMacroRunRef.current < 4000) return;
      const hit = voiceMacros.find(
        (m) => m.triggerPhrase && norm.includes(m.triggerPhrase.toLowerCase())
      );
      if (hit) {
        lastVoiceMacroRunRef.current = Date.now();
        void runVoiceMacroRef.current?.(hit);
      }
    },
  });
  const runVoiceMacroRef = useRef<((macro: VoiceMacro) => Promise<void>) | null>(null);

  const showDesktopNotification = useCallback(
    async (title: string, body: string) => {
      if (!settings.desktopNotifications) return;
      if (window.skydiveDesktop?.showNotification) {
        const shown = await window.skydiveDesktop.showNotification(title, body).catch(() => false);
        if (shown) return;
      }
      if (typeof Notification !== "undefined") {
        if (Notification.permission === "granted") {
          new Notification(title, { body });
        } else if (Notification.permission !== "denied") {
          const perm = await Notification.requestPermission().catch(() => "denied");
          if (perm === "granted") new Notification(title, { body });
        }
      }
    },
    [settings.desktopNotifications]
  );

  useEffect(() => {
    setOnWorkspaceUnauthorized(() => {
      setNeedsAuth(true);
      setWsUser(null);
      setAuthNotice("Your Google session expired. Please sign in again.");
    });
    const unsub = initWorkspaceAuth(
      (signedInUser) => {
        setWsUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setWsUser(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return () => {
      setOnWorkspaceUnauthorized(null);
      unsub();
    };
  }, []);

  const handleWorkspaceSignIn = useCallback(async (loginHint?: string) => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const res = await googleWorkspaceSignIn(loginHint);
      if (res) {
        setWsUser(res.user);
        setNeedsAuth(false);
      }
    } catch {
      setAuthNotice("Sign-in was cancelled or blocked. Please allow pop-ups and try again.");
    } finally {
      setIsLoggingIn(false);
    }
  }, []);

  const handleWorkspaceSignOut = useCallback(() => {
    void workspaceLogout();
    setWsUser(null);
    setNeedsAuth(true);
  }, []);

  const persistRoutines = useCallback(
    (nextOrUpdater: ScheduledRoutine[] | ((prev: ScheduledRoutine[]) => ScheduledRoutine[])) => {
      setRoutines((prev) => {
        const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
        try {
          localStorage.setItem(STORAGE_ROUTINES_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    []
  );

  const sendAskQueryForRoutineRef = useRef(session.sendAskQuery);
  sendAskQueryForRoutineRef.current = session.sendAskQuery;
  const routinesRef = useRef(routines);
  routinesRef.current = routines;

  const handleRunRoutine = useCallback(
    async (routine: ScheduledRoutine) => {
      if (routine.kind === "briefing" && !needsAuth) {
        try {
          const b = await buildDailyBriefingText();
          if (routine.notify) {
            void showDesktopNotification(
              routine.name,
              `${b.unreadCount} unread · ${b.todayEventCount} events · ${b.openTaskCount} tasks`
            );
          }
          void sendAskQueryForRoutineRef.current(
            `Give me a brief spoken-style summary of this live briefing:\n${b.summary}`,
            { includeScreen: false }
          );
          return;
        } catch {
          // Fall through to prompt
        }
      }
      if (routine.notify) {
        void showDesktopNotification(routine.name, routine.prompt);
      }
      void sendAskQueryForRoutineRef.current(routine.prompt, { includeScreen: false });
    },
    [needsAuth, showDesktopNotification]
  );
  const handleRunRoutineRef = useRef(handleRunRoutine);
  handleRunRoutineRef.current = handleRunRoutine;

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const currentTime = `${hh}:${mm}`;
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
        now.getDate()
      ).padStart(2, "0")}`;
      const dayOfWeek = now.getDay();

      const due: ScheduledRoutine[] = [];
      for (const r of routinesRef.current) {
        if (
          r.enabled &&
          r.days.includes(dayOfWeek) &&
          r.time === currentTime &&
          r.lastRunDate !== todayKey
        ) {
          due.push(r);
        }
      }
      if (due.length === 0) return;
      const dueIds = new Set(due.map((r) => r.id));
      persistRoutines((prev) =>
        prev.map((r) => (dueIds.has(r.id) ? { ...r, lastRunDate: todayKey } : r))
      );
      for (const r of due) {
        void handleRunRoutineRef.current(r);
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [persistRoutines]);

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    window.skydiveDesktop
      .getRuntime()
      .then((info) => {
        if (info.isElectron) {
          setIsElectron(true);
          setIsElevated(Boolean(info.isElevated));
          setOpenAtLogin(Boolean(info.openAtLogin));
          if (typeof info.hasApiKey === "boolean") {
            setHasApiKey(info.hasApiKey);
          }
          setRuntimeLabel(
            `Windows Electron ${info.electronVersion} (${info.platform} ${info.arch})`
          );
        }
      })
      .catch(() => {});
  }, []);

  const updateSettings = useCallback(
    (patchOrUpdater: Partial<OverlaySettings> | ((prev: OverlaySettings) => Partial<OverlaySettings>)) => {
      setSettings((prev) => {
        const patch = typeof patchOrUpdater === "function" ? patchOrUpdater(prev) : patchOrUpdater;
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    []
  );

  const handleSelectProfile = useCallback(
    (profileId: WorkflowProfileId) => {
      const profile = WORKFLOW_PROFILES.find((p) => p.id === profileId);
      if (!profile) return;
      updateSettings({
        activeProfile: profile.id,
        systemInstruction: profile.systemInstruction,
        opacity: profile.suggestedOpacity,
      });
    },
    [updateSettings]
  );

  const handleToggleOpenAtLogin = useCallback(async () => {
    if (!window.skydiveDesktop) return;
    const next = await window.skydiveDesktop.setLaunchOnStartup(!openAtLogin);
    setOpenAtLogin(next);
  }, [openAtLogin]);

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    window.skydiveDesktop.setAlwaysOnTop(settings.alwaysOnTop).catch(() => {});
  }, [settings.alwaysOnTop]);

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    window.skydiveDesktop.setOpacity(settings.opacity).catch(() => {});
  }, [settings.opacity]);

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    window.skydiveDesktop.setClickThrough(settings.clickThrough).catch(() => {});
  }, [settings.clickThrough]);

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    window.skydiveDesktop.setCompactMode(settings.compactMode).catch(() => {});
  }, [settings.compactMode]);

  useEffect(() => {
    if (!window.skydiveDesktop?.setAiCursorConfig) return;
    window.skydiveDesktop
      .setAiCursorConfig({
        enabled: settings.aiCursorEnabled !== false,
        style: settings.aiCursorStyle || "orbital",
        accent: settings.aiCursorAccent || "cyan",
      })
      .catch(() => {});
  }, [settings.aiCursorAccent, settings.aiCursorEnabled, settings.aiCursorStyle]);

  useEffect(() => {
    const map = shortcuts.reduce<Record<string, string>>((acc, s) => {
      acc[s.id] = s.combo;
      return acc;
    }, {});
    try {
      localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(map));
    } catch {
      // Ignore
    }
    if (window.skydiveDesktop) {
      window.skydiveDesktop
        .registerShortcuts(map)
        .then((res) => {
          const failedSet = new Set((res?.failed || []).map((f) => f.actionId));
          const registered = new Set<string>();
          for (const s of shortcuts) {
            if (!failedSet.has(s.id)) registered.add(s.id);
          }
          registeredGlobalIdsRef.current = registered;
        })
        .catch(() => {
          registeredGlobalIdsRef.current = new Set();
        });
    }
  }, [shortcuts]);

  const {
    voiceState: sessionVoiceState,
    isScreenSharing: sessionIsScreenSharing,
    startVoiceSession: sessionStartVoice,
    stopVoiceSession: sessionStopVoice,
    startScreenShare: sessionStartScreenShare,
    stopScreenShare: sessionStopScreenShare,
    sendAskQuery: sessionSendAskQuery,
  } = session;

  const handleToggleVoice = useCallback(() => {
    if (sessionVoiceState === "live" || sessionVoiceState === "connecting") {
      sessionStopVoice();
    } else {
      void sessionStartVoice();
    }
  }, [sessionStartVoice, sessionStopVoice, sessionVoiceState]);

  const handleToggleScreenShare = useCallback(() => {
    if (sessionIsScreenSharing) {
      setIsSnipping(false);
      sessionStopScreenShare();
    } else {
      void sessionStartScreenShare();
    }
  }, [sessionIsScreenSharing, sessionStartScreenShare, sessionStopScreenShare]);

  const toggleVoiceRef = useRef(handleToggleVoice);
  toggleVoiceRef.current = handleToggleVoice;
  const toggleScreenShareRef = useRef(handleToggleScreenShare);
  toggleScreenShareRef.current = handleToggleScreenShare;
  const sendAskQueryRef = useRef(sessionSendAskQuery);
  sendAskQueryRef.current = sessionSendAskQuery;

  const handleStartSnipRegion = useCallback(() => {
    if (!sessionIsScreenSharing) return;
    setPrefsOpen(false);
    setIsSnipping(true);
  }, [sessionIsScreenSharing]);

  const handleCaptureAndAsk = useCallback(() => {
    void sessionSendAskQuery(
      "Inspect my current screen and point out what to do next.",
      { includeScreen: true }
    );
  }, [sessionSendAskQuery]);

  const handleSavePlanAsMacro = useCallback(
    (plan: TaskPlan) => {
      const steps = plan.steps.map((s, idx) => ({
        id: `st-${Date.now()}-${idx}`,
        kind: "prompt" as const,
        value: s.title,
      }));
      const nextMacro: VoiceMacro = {
        id: `vm-${Date.now()}`,
        name: plan.title,
        triggerPhrase: plan.title.toLowerCase().slice(0, 48),
        steps:
          steps.length > 0
            ? steps
            : [{ id: `st-${Date.now()}-0`, kind: "prompt", value: plan.title }],
        createdAt: new Date().toISOString(),
      };
      setVoiceMacros((prev) => {
        const next = [nextMacro, ...prev];
        try {
          localStorage.setItem(STORAGE_VOICE_MACROS_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
      setHubSubTabRequest((prev) => ({ tab: "macros", nonce: prev.nonce + 1 }));
      setPrefsSection("hub");
      setPrefsOpen(true);
    },
    []
  );

  const executeShortcutAction = useCallback(
    (actionId: ShortcutActionId | "unlockClickThrough", fromNativeGlobal = false) => {
      if (actionId === "unlockClickThrough") {
        updateSettings({ clickThrough: false });
        return;
      }

      setLastTriggeredId(actionId);
      window.setTimeout(() => {
        setLastTriggeredId((cur) => (cur === actionId ? null : cur));
      }, 1100);

      switch (actionId) {
        case "toggleOverlay":
          // In Electron, native globalShortcut already hides/shows the OS BrowserWindow.
          if (!(isElectron && fromNativeGlobal)) {
            setOverlayVisible((v) => !v);
          } else {
            setOverlayVisible(true);
          }
          break;
        case "toggleVoice":
          handleToggleVoice();
          break;
        case "toggleScreenShare":
          handleToggleScreenShare();
          break;
        case "snipRegion":
          handleStartSnipRegion();
          break;
        case "captureAndAsk":
          handleCaptureAndAsk();
          break;
        case "toggleCompactMode":
          updateSettings((prev) => ({ compactMode: !prev.compactMode }));
          break;
        case "toggleClickThrough":
          updateSettings((prev) => ({ clickThrough: !prev.clickThrough }));
          break;
        case "opacityUp":
          updateSettings((prev) => ({
            opacity: Math.min(1, Math.round((prev.opacity + 0.1) * 100) / 100),
          }));
          break;
        case "opacityDown":
          updateSettings((prev) => ({
            opacity: Math.max(0.15, Math.round((prev.opacity - 0.1) * 100) / 100),
          }));
          break;
      }
    },
    [
      handleCaptureAndAsk,
      handleStartSnipRegion,
      handleToggleScreenShare,
      handleToggleVoice,
      isElectron,
      updateSettings,
    ]
  );

  useEffect(() => {
    if (!window.skydiveDesktop) return;
    return window.skydiveDesktop.onShortcutTriggered((actionId) => {
      executeShortcutAction(actionId, true);
    });
  }, [executeShortcutAction]);

  useEffect(() => {
    if (!window.skydiveDesktop?.onWindowStateSync) return;
    return window.skydiveDesktop.onWindowStateSync((patch) => {
      updateSettings(patch);
    });
  }, [updateSettings]);

  // Listen for native Windows physical cursor takeover — pause automation, keep mic active when autoStartMic is on
  const { emergencyHalt, setMicMuted, startVoiceSession, voiceState } = session;
  useEffect(() => {
    if (!window.skydiveDesktop?.onPhysicalTakeover) return;
    return window.skydiveDesktop.onPhysicalTakeover(() => {
      const keepMic = settings.autoStartMic;
      emergencyHalt(
        keepMic
          ? "Physical mouse movement detected — automation paused, mic stayed active."
          : "Physical mouse movement detected — Skydive paused.",
        { keepMicActive: keepMic }
      );
      if (keepMic && voiceState !== "live" && voiceState !== "connecting") {
        void startVoiceSession();
      }
    });
  }, [emergencyHalt, settings.autoStartMic, startVoiceSession, voiceState]);

  // Sync Per-App/Folder Permission Rules & global controlPermissions mirror to Electron main process
  useEffect(() => {
    void window.skydiveDesktop?.setPermissionRules?.(permissionRules);
    try {
      localStorage.setItem(STORAGE_PERMISSIONS_KEY, JSON.stringify(permissionRules));
    } catch {
      // Ignore
    }
  }, [permissionRules]);

  useEffect(() => {
    void window.skydiveDesktop?.setControlPermissions?.(settings.controlPermissions);
  }, [settings.controlPermissions]);

  // Track document visibility to pause Matrix canvas and save battery when hidden/minimized
  useEffect(() => {
    const onVis = () => setIsDocHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Auto-collapse into a tiny pulsing phosphor dot after 45s of inactivity
  useEffect(() => {
    const bump = () => {
      lastInteractionRef.current = Date.now();
    };
    window.addEventListener("pointerdown", bump, { passive: true });
    window.addEventListener("keydown", bump, { passive: true });
    window.addEventListener("mousemove", bump, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      window.removeEventListener("mousemove", bump);
    };
  }, []);

  useEffect(() => {
    if (!settings.autoCollapseIdle) {
      setIdleCollapsed(false);
      return;
    }
    const timer = window.setInterval(() => {
      const busy =
        prefsOpen ||
        session.voiceState === "live" ||
        session.runningCount > 0 ||
        session.pendingApprovalCount > 0 ||
        Boolean(session.pendingAction) ||
        Boolean(session.pendingFileDiff);
      if (busy) {
        lastInteractionRef.current = Date.now();
        setIdleCollapsed(false);
        return;
      }
      if (Date.now() - lastInteractionRef.current > 45000) {
        setIdleCollapsed(true);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [
    prefsOpen,
    session.pendingAction,
    session.pendingApprovalCount,
    session.pendingFileDiff,
    session.runningCount,
    session.voiceState,
    settings.autoCollapseIdle,
  ]);

  const refreshClipboardHistory = useCallback(async () => {
    if (window.skydiveDesktop?.getClipboardHistory) {
      const list = await window.skydiveDesktop.getClipboardHistory().catch(() => []);
      setClipboardHistory(list);
    }
  }, []);

  useEffect(() => {
    if (!window.skydiveDesktop?.getClipboardHistory) return;
    void refreshClipboardHistory();
    const t = window.setInterval(() => {
      void refreshClipboardHistory();
    }, 5000);
    return () => window.clearInterval(t);
  }, [refreshClipboardHistory]);

  const runVoiceMacro = useCallback(
    async (macro: VoiceMacro) => {
      for (const step of macro.steps) {
        if (step.kind === "offline") {
          const hit = matchOfflineCommand(step.value);
          if (hit) await hit.run();
        } else if (step.kind === "hotkey" && window.skydiveDesktop) {
          await window.skydiveDesktop.executeDesktopAction({
            actionType: "hotkey",
            textOrKeys: step.value,
          });
        } else {
          await sessionSendAskQuery(step.value, { includeScreen: false });
        }
      }
    },
    [sessionSendAskQuery]
  );
  runVoiceMacroRef.current = runVoiceMacro;

  const handleCopyClipboardItem = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      await window.skydiveDesktop?.writeClipboardText(text).catch(() => {});
    }
    setClipboardHistory((prev) => {
      const next = [
        { id: `${Date.now()}`, text, copiedAt: new Date().toISOString() },
        ...prev.filter((c) => c.text !== text),
      ].slice(0, 30);
      try {
        localStorage.setItem(STORAGE_CLIPBOARD_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  // Listen for Electron tray Quick Command Palette trigger
  useEffect(() => {
    if (!window.skydiveDesktop?.onQuickPaletteToggle) return;
    return window.skydiveDesktop.onQuickPaletteToggle(() => {
      setPaletteOpen((v) => !v);
    });
  }, []);

  // System Health Watchdog Alerts (Electron only)
  useEffect(() => {
    if (!settings.healthWatchdogEnabled || !window.skydiveDesktop?.getSystemHealth) return;
    const poll = async () => {
      const snap = await window.skydiveDesktop!.getSystemHealth!().catch(() => null);
      if (!snap) return;
      const now = Date.now();
      if (now - lastHealthAlertRef.current < 180000) return;
      const warnings: string[] = [];
      if (snap.cpuPercent >= settings.healthCpuThreshold) {
        warnings.push(`CPU ${snap.cpuPercent}%`);
      }
      if (snap.ramUsedPercent >= settings.healthRamThreshold) {
        warnings.push(`RAM ${snap.ramUsedPercent}%`);
      }
      if (snap.diskFreeGB !== null && snap.diskFreeGB <= settings.healthDiskMinGB) {
        warnings.push(`Disk ${snap.diskFreeGB} GB free`);
      }
      if (warnings.length > 0) {
        lastHealthAlertRef.current = now;
        void showDesktopNotification(
          "Skydive System Health Alert",
          warnings.join(" · ")
        );
      }
    };
    const timer = window.setInterval(() => void poll(), 30000);
    return () => window.clearInterval(timer);
  }, [
    settings.healthCpuThreshold,
    settings.healthDiskMinGB,
    settings.healthRamThreshold,
    settings.healthWatchdogEnabled,
    showDesktopNotification,
  ]);

  // App-Specific Context Auto-Switch (Electron foreground window detection)
  useEffect(() => {
    if (!window.skydiveDesktop?.getForegroundWindowInfo) return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      const info = await window.skydiveDesktop!.getForegroundWindowInfo!().catch(() => null);
      if (!info || !info.ok) return;
      setActiveForegroundApp({ title: info.title, processName: info.processName });
      if (!settings.appContextAutoSwitch) return;
      const haystack = `${info.processName} ${info.title}`.toLowerCase();
      if (!haystack.trim()) return;
      const matched = appContextRules.find(
        (r) => r.enabled && r.appMatch.trim() && haystack.includes(r.appMatch.trim().toLowerCase())
      );
      if (matched && lastAppContextMatchRef.current !== matched.id) {
        lastAppContextMatchRef.current = matched.id;
        const prof = WORKFLOW_PROFILES.find((p) => p.id === matched.profileId);
        if (prof) {
          updateSettings({
            activeProfile: prof.id,
            systemInstruction: matched.instructionNote
              ? `${prof.systemInstruction}\nContext note (${matched.appMatch}): ${matched.instructionNote}`
              : prof.systemInstruction,
          });
        }
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [appContextRules, settings.appContextAutoSwitch, updateSettings]);

  // Custom Wake Word Listener (browser Web Speech API when mic session is idle)
  useEffect(() => {
    if (!settings.wakeWordEnabled || voiceState === "live" || voiceState === "connecting") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) return;

    let cancelled = false;
    let restartTimer: number | null = null;
    const rec = new SpeechRec() as {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    const phrase = (settings.wakeWord || "hey skydive").toLowerCase().trim();
    rec.onresult = (ev) => {
      if (cancelled) return;
      const len = ev.results.length;
      if (len === 0) return;
      const latest = ev.results[len - 1]?.[0]?.transcript?.toLowerCase() || "";
      if (phrase && latest.includes(phrase)) {
        cancelled = true;
        try {
          rec.stop();
        } catch {
          // Ignore
        }
        void startVoiceSession();
      }
    };
    rec.onerror = (ev) => {
      const errCode = ev?.error || "";
      if (
        errCode === "not-allowed" ||
        errCode === "service-not-allowed" ||
        errCode === "audio-capture"
      ) {
        cancelled = true;
      }
    };
    rec.onend = () => {
      if (!cancelled) {
        restartTimer = window.setTimeout(() => {
          if (!cancelled) {
            try {
              rec.start();
            } catch {
              // Ignore
            }
          }
        }, 1500);
      }
    };
    try {
      rec.start();
    } catch {
      // Ignore permission denied or unsupported state
    }
    return () => {
      cancelled = true;
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    };
  }, [settings.wakeWord, settings.wakeWordEnabled, startVoiceSession, voiceState]);

  // Global keyboard shortcuts, Ctrl+K Quick Palette, Push-to-Talk Spacebar, and Skydive Double-Escape Halt
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (
        matchesShortcutCombo(e, settings.toggleActivityShortcut || "Ctrl+Shift+A")
      ) {
        e.preventDefault();
        setIdleCollapsed(false);
        setActivityDockOpen((v) => !v);
        playSynthCue("toggleTab", settings.soundEffectsEnabled);
        return;
      }
      if (e.key === "Escape") {
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (isSnipping) {
          setIsSnipping(false);
          return;
        }
        if (prefsOpen) {
          setPrefsOpen(false);
          return;
        }
        const now = Date.now();
        if (now - lastEscTimeRef.current <= 900) {
          lastEscTimeRef.current = 0;
          emergencyHalt();
          return;
        }
        lastEscTimeRef.current = now;
      }

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (
        e.key === " " &&
        !inInput &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        settings.pushToTalk &&
        voiceState === "live"
      ) {
        e.preventDefault();
        setMicMuted(false);
        return;
      }

      for (const s of shortcuts) {
        if (matchesShortcutCombo(e, s.combo)) {
          if (inInput && !e.ctrlKey && !e.altKey && !e.metaKey) continue;
          // Skip combos already registered natively via Electron globalShortcut to avoid double-triggering
          if (isElectron && registeredGlobalIdsRef.current.has(s.id)) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          executeShortcutAction(s.id, false);
          return;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && settings.pushToTalk && voiceState === "live") {
        setMicMuted(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    emergencyHalt,
    executeShortcutAction,
    isElectron,
    isSnipping,
    paletteOpen,
    prefsOpen,
    setMicMuted,
    settings.pushToTalk,
    settings.soundEffectsEnabled,
    settings.toggleActivityShortcut,
    shortcuts,
    voiceState,
  ]);

  const handleUpdateShortcut = useCallback(
    (id: ShortcutActionId, combo: string) => {
      setShortcuts((prev) =>
        prev.map((s) => (s.id === id ? { ...s, combo } : s))
      );
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    setShortcuts(DEFAULT_SHORTCUTS);
  }, []);

  const pipSupported = typeof window !== "undefined" && "documentPictureInPicture" in window;

  const launchPipOverlay = useCallback(async () => {
    if (!window.documentPictureInPicture) return;
    if (pipWindow && !pipWindow.closed) {
      pipWindow.focus();
      return;
    }

    try {
      const win = await window.documentPictureInPicture.requestWindow({
        width: 420,
        height: 360,
      });

      const doc = win.document;
      doc.title = "Skydive Always-On-Top";
      doc.body.style.margin = "0";
      doc.body.style.background = "#0b0f17";
      doc.body.style.color = "#f1f5f9";
      doc.body.style.fontFamily = '"Plus Jakarta Sans", system-ui, sans-serif';
      doc.body.style.padding = "14px";
      doc.body.style.boxSizing = "border-box";

      const container = doc.createElement("div");
      container.style.display = "flex";
      container.style.flexDirection = "column";
      container.style.gap = "10px";
      container.style.height = "100%";

      const header = doc.createElement("div");
      header.style.display = "flex";
      header.style.justifyContent = "space-between";
      header.style.alignItems = "center";
      header.style.borderBottom = "1px solid rgba(255,255,255,0.1)";
      header.style.paddingBottom = "8px";
      const headerTitle = doc.createElement("span");
      headerTitle.style.cssText = "font-size:13px;font-weight:600;";
      headerTitle.textContent = "Skydive · Always On Top";
      const headerBadge = doc.createElement("span");
      headerBadge.style.cssText = "font-size:11px;color:#34d399;";
      headerBadge.textContent = "Desktop Float";
      header.appendChild(headerTitle);
      header.appendChild(headerBadge);

      const controls = doc.createElement("div");
      controls.style.display = "flex";
      controls.style.gap = "8px";

      const voiceBtn = doc.createElement("button");
      voiceBtn.id = "skydive-pip-voice";
      voiceBtn.textContent = session.voiceState === "live" ? "End Voice" : "Start Voice";
      voiceBtn.style.cssText =
        "flex:1;padding:8px 10px;border-radius:8px;border:none;background:#10b981;color:#022c14;font-weight:600;font-size:12px;cursor:pointer;";
      voiceBtn.onclick = () => {
        toggleVoiceRef.current();
      };

      const shareBtn = doc.createElement("button");
      shareBtn.id = "skydive-pip-share";
      shareBtn.textContent = session.isScreenSharing ? "Stop Share" : "Share Screen";
      shareBtn.style.cssText =
        "flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:#131924;color:#f1f5f9;font-weight:500;font-size:12px;cursor:pointer;";
      shareBtn.onclick = () => {
        toggleScreenShareRef.current();
      };

      controls.appendChild(voiceBtn);
      controls.appendChild(shareBtn);

      const form = doc.createElement("form");
      form.style.display = "flex";
      form.style.gap = "6px";
      const input = doc.createElement("input");
      input.placeholder = "Ask about your screen...";
      input.style.cssText =
        "flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:#131924;color:#f1f5f9;font-size:12px;";
      const sendBtn = doc.createElement("button");
      sendBtn.type = "submit";
      sendBtn.textContent = "Ask";
      sendBtn.style.cssText =
        "padding:8px 12px;border-radius:8px;border:none;background:#e2e8f0;color:#0f172a;font-weight:600;font-size:12px;cursor:pointer;";
      form.appendChild(input);
      form.appendChild(sendBtn);
      form.onsubmit = (ev) => {
        ev.preventDefault();
        if (!input.value.trim()) return;
        void sendAskQueryRef.current(input.value.trim(), { includeScreen: true });
        input.value = "";
      };

      const logBox = doc.createElement("div");
      logBox.id = "skydive-pip-log";
      logBox.style.cssText =
        "flex:1;overflow-y:auto;font-size:12px;line-height:1.5;background:#131924;border:1px solid rgba(255,255,255,0.1);border-radius:8px;padding:10px;color:#cbd5e1;";
      logBox.textContent = "Ready. Use Voice or Share Screen while working in any Windows app.";

      container.appendChild(header);
      container.appendChild(controls);
      container.appendChild(form);
      container.appendChild(logBox);
      doc.body.appendChild(container);

      win.addEventListener("pagehide", () => {
        setPipWindow(null);
      });
      setPipWindow(win);
    } catch {
      // Ignore user cancellation
    }
  }, [pipWindow, session.isScreenSharing, session.voiceState]);

  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    const voiceBtn = pipWindow.document.getElementById("skydive-pip-voice");
    if (voiceBtn) {
      voiceBtn.textContent =
        session.voiceState === "live"
          ? "End Voice"
          : session.voiceState === "connecting"
          ? "Connecting..."
          : "Start Voice";
    }
    const shareBtn = pipWindow.document.getElementById("skydive-pip-share");
    if (shareBtn) {
      shareBtn.textContent = session.isScreenSharing ? "Stop Share" : "Share Screen";
    }
    const logEl = pipWindow.document.getElementById("skydive-pip-log");
    if (!logEl) return;
    const recent = session.transcripts.slice(-6);
    logEl.replaceChildren();
    if (recent.length === 0) {
      logEl.textContent = "Ready. Use Voice or Share Screen while working in any Windows app.";
      return;
    }
    const pipDoc = pipWindow.document;
    for (const m of recent) {
      const row = pipDoc.createElement("div");
      row.style.marginBottom = "8px";
      const label = pipDoc.createElement("strong");
      label.style.color = m.role === "user" ? "#34d399" : "#ecfdf5";
      label.textContent = `${m.role === "user" ? "You" : "Skydive"}: `;
      row.appendChild(label);
      row.appendChild(pipDoc.createTextNode(m.text));
      logEl.appendChild(row);
    }
    logEl.scrollTop = logEl.scrollHeight;
  }, [pipWindow, session.isScreenSharing, session.transcripts, session.voiceState]);

  const toggleOverlayShortcut = useMemo(
    () => shortcuts.find((s) => s.id === "toggleOverlay")?.combo || "Ctrl+Shift+Space",
    [shortcuts]
  );

  const openPreferences = useCallback((section: PrefsSection = "transparency") => {
    setPrefsSection(section);
    setPrefsOpen(true);
  }, []);

  const handleOpenTool = useCallback(
    (target: QuickToolTarget) => {
      if (target === "apps") {
        setHubSubTabRequest((prev) => ({ tab: "apps", nonce: prev.nonce + 1 }));
        openPreferences("hub");
        return;
      }
      openPreferences(target);
    },
    [openPreferences]
  );

  const handleRunPlaybookAction = useCallback(
    (action: AppPlaybookAction) => {
      if (action.kind === "offline") {
        const hit = matchOfflineCommand(action.value);
        if (hit) {
          void hit.run().then((res) => {
            if (!res.ok) {
              void showDesktopNotification(action.label, res.message);
            }
          });
          return;
        }
      }
      if (action.kind === "hotkey") {
        if (!window.skydiveDesktop) {
          void showDesktopNotification(
            action.label,
            "Sending native hotkeys requires the Skydive Windows desktop app."
          );
          return;
        }
        void window.skydiveDesktop.executeDesktopAction({
          actionType: "hotkey",
          textOrKeys: action.value,
        });
        return;
      }
      setPrefsOpen(false);
      void sessionSendAskQuery(action.value, { includeScreen: true });
    },
    [sessionSendAskQuery, showDesktopNotification]
  );

  const prefsNavItems: Array<{
    id: PrefsSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "transparency", label: "General", icon: SlidersHorizontal },
    {
      id: "activity",
      label: "Activity",
      icon: Activity,
      badge: session.runningCount + session.pendingApprovalCount,
    },
    { id: "god", label: "God Mode", icon: Zap },
    { id: "hub", label: "Apps & Hub", icon: Layers },
    { id: "office", label: "Office & Files", icon: FileText },
    { id: "google", label: "Google", icon: Globe },
    { id: "routines", label: "Routines", icon: CalendarClock },
    { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
    { id: "windows", label: "Windows", icon: Monitor },
  ];

  const activePrefsMeta =
    prefsNavItems.find((item) => item.id === prefsSection) ?? prefsNavItems[0];

  const handleMiniCmdSubmit = useCallback(
    (cmd: string) => {
      if (isElectron && window.skydiveDesktop?.executeGodAction) {
        void session.runDirectGodTool(
          "runShell",
          { command: cmd, shell: "powershell", reason: cmd.slice(0, 60) },
          cmd.slice(0, 72)
        );
      } else {
        void session.sendAskQuery(cmd, { includeScreen: session.isScreenSharing });
      }
    },
    [isElectron, session]
  );

  const visualsPaused = prefsOpen || isDocHidden || idleCollapsed;
  const rainEnergyBoost = settings.audioReactiveRain
    ? Math.min(
        1,
        (session.voiceState === "live" && !session.isMicMuted ? session.micLevel * 0.95 : 0) +
          (session.activityPhase === "speaking" ? 0.42 : 0) +
          (session.activityPhase === "running" || session.runningCount > 0 ? 0.35 : 0) +
          (session.activityPhase === "thinking" ? 0.16 : 0)
      )
    : 0;

  const snapAlignClass =
    settings.snapCorner === "top-left"
      ? "items-start justify-start"
      : settings.snapCorner === "top-right"
      ? "items-end justify-start"
      : settings.snapCorner === "bottom-left"
      ? "items-start justify-end"
      : settings.snapCorner === "bottom-right"
      ? "items-end justify-end"
      : "items-center justify-center";

  const handleCycleSnapCorner = useCallback(() => {
    const order: OverlayCorner[] = [
      "center",
      "top-left",
      "top-right",
      "bottom-right",
      "bottom-left",
    ];
    const idx = order.indexOf(settings.snapCorner);
    const next = order[(idx + 1) % order.length];
    updateSettings({ snapCorner: next });
    playSynthCue("toggleTab", settings.soundEffectsEnabled);
  }, [settings.snapCorner, settings.soundEffectsEnabled, updateSettings]);

  // Dynamic transparent-area click-through so only the floating overlay captures mouse events on Windows
  const lastIgnoreMouseRef = useRef<boolean | null>(null);
  useEffect(() => {
    const fn = window.skydiveDesktop?.setIgnoreMouseDynamic;
    if (!isElectron || !fn) return;
    if (settings.clickThrough) {
      lastIgnoreMouseRef.current = true;
      return;
    }
    const modalOpen =
      prefsOpen || isSnipping || paletteOpen || Boolean(session.pendingFileDiff);
    if (modalOpen) {
      if (lastIgnoreMouseRef.current !== false) {
        lastIgnoreMouseRef.current = false;
        fn(false);
      }
      return;
    }
    const setIgnore = (ignore: boolean) => {
      if (lastIgnoreMouseRef.current === ignore) return;
      lastIgnoreMouseRef.current = ignore;
      fn(ignore);
    };
    const onMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const hitOverlay = Boolean(target?.closest?.('[data-interactive-surface="true"]'));
      setIgnore(!hitOverlay);
    };
    const onLeave = () => setIgnore(true);
    window.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [isElectron, isSnipping, paletteOpen, prefsOpen, session.pendingFileDiff, settings.clickThrough]);

  const overlaySurfaceRef = useRef<HTMLDivElement | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const orbRef = useRef<HTMLButtonElement | null>(null);
  const restoreBtnRef = useRef<HTMLButtonElement | null>(null);

  // Dynamic native window sizing so the Electron desktop app hugs ONLY the floating overlay
  useEffect(() => {
    const fit = window.skydiveDesktop?.fitOverlayBounds;
    if (!isElectron || !fit) return;
    const expanded =
      prefsOpen || isSnipping || paletteOpen || Boolean(session.pendingFileDiff);
    if (expanded) {
      fit({ width: 1200, height: 800, expanded: true });
      return;
    }
    const measureAndFit = () => {
      const bRect = bannerRef.current?.getBoundingClientRect();
      const extraH = bRect && bRect.height > 0 ? bRect.height + 10 : 0;
      const minW = bRect && bRect.width > 0 ? bRect.width : 0;
      if (!overlayVisible) {
        const rect = restoreBtnRef.current?.getBoundingClientRect();
        fit({
          width: Math.max(minW, rect ? rect.width : 260),
          height: (rect ? rect.height : 48) + extraH,
          expanded: false,
        });
        return;
      }
      if (idleCollapsed) {
        const rect = orbRef.current?.getBoundingClientRect();
        fit({
          width: Math.max(minW, rect ? rect.width : 56),
          height: (rect ? rect.height : 56) + extraH,
          expanded: false,
        });
        return;
      }
      const rect = overlaySurfaceRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        fit({
          width: Math.max(minW, rect.width),
          height: rect.height + extraH,
          expanded: false,
        });
      }
    };
    const raf = requestAnimationFrame(measureAndFit);
    const target = !overlayVisible
      ? restoreBtnRef.current
      : idleCollapsed
      ? orbRef.current
      : overlaySurfaceRef.current;
    let observer: ResizeObserver | null = null;
    if (target && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => measureAndFit());
      observer.observe(target);
    }
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [
    activityDockOpen,
    idleCollapsed,
    isElectron,
    isSnipping,
    overlayVisible,
    paletteOpen,
    prefsOpen,
    session.pendingFileDiff,
    session.pendingAction,
    session.errorMessage,
    session.haltedBanner,
    settings.clickThrough,
  ]);

  return (
    <div
      data-phosphor={settings.phosphorTheme}
      className="min-h-screen flex flex-col hud-shell-bg text-emerald-50 relative overflow-hidden"
    >
      <QuantumGlassDefs />

      {/* Transparent Stage (no full-window background wallpaper or rain) */}
      <div
        ref={stageRef}
        className="relative z-10 flex-1 flex flex-col min-h-screen w-full"
      >
        <video
          ref={session.screenVideoRef}
          autoPlay
          muted
          playsInline
          className="fixed top-0 left-0 w-px h-px opacity-0 pointer-events-none"
        />

        <AnnotationOverlay
          annotations={session.annotations}
          onRemoveAnnotation={session.removeAnnotation}
          onClearAnnotations={session.clearAnnotations}
        />

        {isSnipping && session.isScreenSharing && (
          <RegionSnipper
            videoRef={session.screenVideoRef}
            onCancel={() => setIsSnipping(false)}
            onConfirmRegion={(cropRect, prompt) => {
              setIsSnipping(false);
              void session.sendAskQuery(prompt, {
                includeScreen: true,
                cropRect,
              });
            }}
          />
        )}

        {/* Main Minimal Stage: Single Matrix Overlay Shell with Activity Tab Stuck on Right */}
        <main
          className={`relative z-20 flex-1 flex flex-col ${
            isElectron && !prefsOpen && !paletteOpen && !isSnipping
              ? "items-center justify-center p-1.5"
              : `${snapAlignClass} p-4 lg:p-6`
          } gap-2 transition-all duration-200 ${
            prefsOpen ? "opacity-20 pointer-events-none scale-[0.985]" : "opacity-100"
          }`}
        >
          {/* Transient Halt / Error Notices (only shown when triggered) */}
          {(session.haltedBanner || session.errorMessage || settings.clickThrough) && (
            <div ref={bannerRef} data-interactive-surface="true" className="w-full max-w-[532px] flex flex-col gap-2">
              {session.haltedBanner && (
                <div className="rounded-xl bg-amber-950/80 border border-amber-500/35 px-4 py-2 flex items-center gap-2 text-xs text-amber-200 backdrop-blur-md">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{session.haltedBanner}</span>
                </div>
              )}

              {session.errorMessage && (
                <div className="rounded-xl bg-rose-950/80 border border-rose-500/35 px-4 py-2 flex items-center justify-between gap-3 text-xs text-rose-200 backdrop-blur-md">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span className="truncate">{session.errorMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={session.dismissError}
                    className="p-1 rounded hover:bg-rose-500/20 text-rose-300 shrink-0"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {settings.clickThrough && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => updateSettings({ clickThrough: false })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-amber-500/20 backdrop-blur-md border border-amber-300/45 text-amber-100 hover:bg-amber-500/30 transition-colors"
                  >
                    Unlock Click-Through
                  </button>
                </div>
              )}
            </div>
          )}

          {overlayVisible && !isSnipping ? (
            idleCollapsed ? (
              <button
                ref={orbRef}
                type="button"
                data-interactive-surface="true"
                onClick={() => {
                  lastInteractionRef.current = Date.now();
                  setIdleCollapsed(false);
                }}
                onMouseEnter={() => {
                  lastInteractionRef.current = Date.now();
                  setIdleCollapsed(false);
                }}
                title="Wake Skydive overlay"
                aria-label="Wake Skydive overlay"
                className="hud-orb-idle w-10 h-10 rounded-full bg-emerald-400/85 hover:bg-emerald-300 text-[#021208] flex items-center justify-center transition-transform hover:scale-110"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#e2fff0]" />
              </button>
            ) : (
            <div ref={overlaySurfaceRef} data-interactive-surface="true" className="max-w-full overflow-x-auto p-1 flex flex-col items-start gap-2">
              {/* Dedicated Focused App Monitor Dock sitting above the overlay */}
              {(() => {
                const focusedProcess = (session.activeWindowInfo?.processName || "").trim();
                const focusedTitle = (session.activeWindowInfo?.title || "").trim();
                const focusedLabel = focusedProcess || focusedTitle || "Desktop Monitor";
                const haystack = `${focusedProcess} ${focusedTitle}`.toLowerCase();
                const matchedProfile = (settings.perAppProfiles || []).find(
                  (p) => p.enabled && p.appMatch.trim() && haystack.includes(p.appMatch.trim().toLowerCase())
                );
                const modeLabel = matchedProfile
                  ? matchedProfile.mode === "trusted"
                    ? "Trusted"
                    : matchedProfile.mode === "confirm_all"
                    ? "Confirm"
                    : "Read-Only"
                  : settings.godAutonomy === "full_auto"
                  ? "Full Auto"
                  : "Safe";
                const modeBadgeClass = matchedProfile
                  ? matchedProfile.mode === "readonly"
                    ? "bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                    : matchedProfile.mode === "confirm_all"
                    ? "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                    : "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                  : "bg-emerald-400/20 text-emerald-200 hover:bg-emerald-400/30";
                const failedRecent = session.activityFeed.slice(0, 3).some((i) => i.status === "failed");

                const cycleFocusedMode = () => {
                  const appKey = (focusedProcess || focusedTitle.split(" - ").pop() || "").trim().toLowerCase();
                  if (!appKey) {
                    updateSettings({
                      godAutonomy: settings.godAutonomy === "full_auto" ? "confirm_destructive" : "full_auto",
                    });
                    return;
                  }
                  const list = settings.perAppProfiles || [];
                  const existing = list.find((p) => p.appMatch.toLowerCase() === appKey);
                  if (!existing) {
                    updateSettings({
                      perAppProfiles: [
                        { id: `app-${Date.now()}`, appMatch: appKey, mode: "confirm_all", enabled: true },
                        ...list,
                      ],
                    });
                  } else {
                    const nextMode: PerAppPermissionProfile["mode"] =
                      existing.mode === "trusted"
                        ? "confirm_all"
                        : existing.mode === "confirm_all"
                        ? "readonly"
                        : "trusted";
                    updateSettings({
                      perAppProfiles: list.map((p) =>
                        p.id === existing.id ? { ...p, mode: nextMode, enabled: true } : p
                      ),
                    });
                  }
                  playSynthCue("toggleTab", settings.soundEffectsEnabled);
                };

                return (
                  <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                    <div
                      role="status"
                      aria-label="Focused app monitor dock"
                      className="electron-drag inline-flex items-center gap-2 max-w-full px-2.5 py-1 rounded-full bg-[#020c06]/80 backdrop-blur-md text-[10px] font-mono shadow-[0_6px_22px_-8px_rgba(0,0,0,0.85)]"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          failedRecent
                            ? "bg-amber-400 animate-ping"
                            : session.runningCount > 0
                            ? "bg-emerald-300 animate-pulse shadow-[0_0_8px_rgba(52,255,152,0.9)]"
                            : "bg-emerald-400/80"
                        }`}
                      />
                      <span className="text-emerald-400/75 uppercase tracking-wider shrink-0">
                        Focus
                      </span>
                      <span
                        title={focusedTitle || focusedLabel}
                        className="text-emerald-50 font-medium truncate max-w-[180px] sm:max-w-[260px]"
                      >
                        {focusedLabel}
                      </span>
                      {failedRecent && (
                        <span className="text-amber-300 shrink-0">· retrying</span>
                      )}
                      <button
                        type="button"
                        onClick={cycleFocusedMode}
                        title="Click to cycle permission mode for the focused app"
                        className={`electron-no-drag px-2 py-0.5 rounded-full font-semibold transition-colors shrink-0 ${modeBadgeClass}`}
                      >
                        {modeLabel}
                      </button>
                    </div>

                    {isElectron && window.skydiveDesktop && (
                      <div className="electron-no-drag inline-flex items-center gap-0.5 rounded-full bg-[#020c06]/80 backdrop-blur-md px-1.5 py-1 shadow-[0_6px_22px_-8px_rgba(0,0,0,0.85)]">
                        {session.annotations.length > 0 && (
                          <button
                            type="button"
                            onClick={session.clearAnnotations}
                            title="Clear full-desktop annotation pointers"
                            className="px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:text-sky-100 rounded-full bg-sky-500/20 hover:bg-sky-500/30 transition-colors"
                          >
                            Clear ({session.annotations.length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => window.skydiveDesktop?.windowControl("hide")}
                          className="px-2 py-0.5 text-[10px] text-emerald-300/75 hover:text-emerald-100 rounded-full hover:bg-emerald-500/15 transition-colors"
                        >
                          Tray
                        </button>
                        <button
                          type="button"
                          onClick={() => window.skydiveDesktop?.windowControl("minimize")}
                          className="px-2 py-0.5 text-[10px] text-emerald-300/75 hover:text-emerald-100 rounded-full hover:bg-emerald-500/15 transition-colors"
                        >
                          Min
                        </button>
                        <button
                          type="button"
                          onClick={() => window.skydiveDesktop?.windowControl("close")}
                          className="px-2 py-0.5 text-[10px] text-emerald-300/75 hover:text-rose-200 rounded-full hover:bg-rose-500/20 transition-colors"
                        >
                          Quit
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div
                style={{
                  backdropFilter: `blur(${Math.max(8, Math.round(settings.backdropBlur * 0.6))}px) saturate(155%)`,
                  WebkitBackdropFilter: `blur(${Math.max(8, Math.round(settings.backdropBlur * 0.6))}px) saturate(155%)`,
                }}
                className={`liquid-overlay-window relative inline-flex flex-row flex-nowrap items-stretch rounded-[18px] overflow-hidden bg-[#010904]/45 ${
                  session.activityPhase === "awaiting_approval" || Boolean(session.pendingAction)
                    ? "hud-state-approval"
                    : session.voiceState === "live" && !session.isMicMuted
                    ? "hud-state-voice"
                    : ""
                }`}
              >
                {/* Surreal Falling Matrix Rain dissolving to zero at the bottom line */}
                <MatrixRainCanvas
                  variant="overlay"
                  density={settings.matrixDensity}
                  glow={settings.matrixGlow}
                  energyBoost={rainEnergyBoost}
                  paused={visualsPaused}
                  className="absolute inset-0 w-full h-full z-0 opacity-95"
                />

                <FloatingOverlay
                  docked
                  settings={settings}
                  shortcuts={shortcuts}
                  voiceState={session.voiceState}
                  isMicMuted={session.isMicMuted}
                  isScreenSharing={session.isScreenSharing}
                  isSystemAudioActive={session.isSystemAudioActive}
                  isSendingQuery={session.isSendingQuery}
                  micLevel={session.micLevel}
                  audioBandsRef={session.audioBandsRef}
                  visualsPaused={visualsPaused}
                  transcripts={session.transcripts}
                  pendingAction={session.pendingAction}
                  taskPlan={session.taskPlan}
                  activityPhase={session.activityPhase}
                  runningCount={session.runningCount}
                  pendingApprovalCount={session.pendingApprovalCount}
                  activeCommandSummary={
                    session.activityFeed.find((i) => i.status === "running")?.summary
                  }
                  activityDockOpen={activityDockOpen}
                  onCycleSnapCorner={handleCycleSnapCorner}
                  onCollapseToOrb={() => setIdleCollapsed(true)}
                  onOpenPreferences={() => openPreferences("transparency")}
                  onOpenActivity={() => setActivityDockOpen(true)}
                  onApproveAction={() => void session.approvePendingAction()}
                  onDenyAction={session.denyPendingAction}
                  onTogglePlanPause={session.toggleTaskPlanPause}
                  onToggleTaskStep={session.toggleTaskStepStatus}
                  onClearTaskPlan={session.clearTaskPlan}
                  onSavePlanAsMacro={handleSavePlanAsMacro}
                  onSteerTask={session.steerActiveTask}
                  onToggleVoice={handleToggleVoice}
                  onToggleMute={session.toggleMicMute}
                  onPushToTalkChange={(talking) => session.setMicMuted(!talking)}
                  onToggleScreenShare={handleToggleScreenShare}
                  onStartSnipRegion={handleStartSnipRegion}
                  onCaptureAndAsk={handleCaptureAndAsk}
                  onSendPrompt={(text, customImage) =>
                    void session.sendAskQuery(text, {
                      includeScreen: true,
                      customImage,
                    })
                  }
                  activeForegroundApp={activeForegroundApp}
                  onOpenTool={handleOpenTool}
                  onOpenPalette={() => setPaletteOpen(true)}
                  onRunPlaybookAction={handleRunPlaybookAction}
                  onUpdateSettings={updateSettings}
                  onSelectProfile={handleSelectProfile}
                  containerRef={stageRef}
                />

                {activityDockOpen ? (
                  <MiniActivityCmdline
                    items={session.activityFeed}
                    phase={session.activityPhase}
                    liveThoughtText={session.liveThoughtText}
                    runningCount={session.runningCount}
                    pendingApprovalCount={session.pendingApprovalCount}
                    pendingAction={session.pendingAction}
                    pendingFileDiff={session.pendingFileDiff}
                    settings={settings}
                    isElectron={isElectron}
                    onRunCommand={handleMiniCmdSubmit}
                    onCancelItem={session.cancelActivityItem}
                    onApproveAction={() => void session.approvePendingAction()}
                    onDenyAction={session.denyPendingAction}
                    onApproveFileDiff={() => void session.approvePendingFileDiff()}
                    onRejectFileDiff={session.rejectPendingFileDiff}
                    onClearFeed={session.clearActivityFeed}
                    onExpandFull={() => openPreferences("activity")}
                    onClose={() => {
                      setActivityDockOpen(false);
                      playSynthCue("toggleTab", settings.soundEffectsEnabled);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActivityDockOpen(true);
                      playSynthCue("toggleTab", settings.soundEffectsEnabled);
                    }}
                    title={`Open Activity side tab (${settings.toggleActivityShortcut || "Ctrl+Shift+A"})`}
                    aria-label="Open Activity side tab"
                    className="relative z-10 w-6 shrink-0 bg-black/20 hover:bg-emerald-500/20 text-emerald-300 flex flex-col items-center justify-center gap-1.5 transition-colors"
                  >
                    <Activity className="w-3 h-3 shrink-0" />
                    <span className="font-mono text-[9px] tracking-[0.2em] uppercase [writing-mode:vertical-rl] rotate-180 select-none">
                      Activity
                    </span>
                    {session.runningCount + session.pendingApprovalCount > 0 && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                          session.pendingApprovalCount > 0 ? "bg-amber-400" : "bg-emerald-400"
                        }`}
                      />
                    )}
                  </button>
                )}
              </div>
            </div>
            )
          ) : (
            !isSnipping && (
              <button
                ref={restoreBtnRef}
                type="button"
                data-interactive-surface="true"
                onClick={() => setOverlayVisible(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium text-emerald-50 bg-[#020e07]/80 backdrop-blur-md hover:bg-emerald-500/25 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.8),0_0_24px_-8px_rgba(34,245,130,0.4)] transition-colors"
              >
                <Pin className="w-3.5 h-3.5 text-emerald-300" />
                Show Skydive Overlay ({toggleOverlayShortcut})
              </button>
            )
          )}
        </main>

        {/* Preferences Modal (only opens when requested) */}
        {prefsOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPrefsOpen(false);
            }}
          >
            <div className="w-full max-w-[1160px] h-[min(88vh,800px)] rounded-[24px] border border-emerald-400/25 bg-[#031008]/95 shadow-[0_32px_96px_-16px_rgba(0,0,0,0.9),0_0_48px_-18px_rgba(16,185,129,0.28)] overflow-hidden flex flex-col">
              {/* Preferences Header */}
              <div className="electron-drag px-5 py-3.5 border-b border-emerald-400/15 flex items-center justify-between gap-4 shrink-0 bg-emerald-500/[0.04]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-sm font-semibold text-emerald-50 whitespace-nowrap">
                    Skydive Preferences
                  </span>
                  <span className="text-xs text-emerald-300/60 hidden sm:inline">
                    · {activePrefsMeta.label}
                  </span>
                </div>

                <div className="electron-no-drag flex items-center gap-2 shrink-0">
                  {pipSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrefsOpen(false);
                        void launchPipOverlay();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-black/40 border border-emerald-400/20 text-emerald-100 hover:bg-emerald-500/15 transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Pop Out
                    </button>
                  )}

                  {isElectron && window.skydiveDesktop && (
                    <div className="hidden sm:flex items-center gap-1 border-r border-emerald-400/15 pr-2 mr-1">
                      <button
                        type="button"
                        onClick={() => window.skydiveDesktop?.windowControl("hide")}
                        className="px-2 py-1 text-[11px] text-emerald-300/70 hover:text-emerald-100 rounded-md hover:bg-emerald-500/15"
                      >
                        Tray
                      </button>
                      <button
                        type="button"
                        onClick={() => window.skydiveDesktop?.windowControl("minimize")}
                        className="px-2 py-1 text-[11px] text-emerald-300/70 hover:text-emerald-100 rounded-md hover:bg-emerald-500/15"
                      >
                        Min
                      </button>
                      <button
                        type="button"
                        onClick={() => window.skydiveDesktop?.windowControl("close")}
                        className="px-2 py-1 text-[11px] text-emerald-300/70 hover:text-rose-200 rounded-md hover:bg-rose-500/20"
                      >
                        Quit
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setPrefsOpen(false)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-400 text-[#021409] hover:bg-emerald-300 transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>

              {/* Preferences Body: Sidebar + Panel Content */}
              <div className="flex-1 flex flex-col md:flex-row min-h-0">
                <aside className="md:w-52 border-b md:border-b-0 md:border-r border-emerald-400/15 p-2.5 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0 bg-black/30">
                  {prefsNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = prefsSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPrefsSection(item.id)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? item.id === "god"
                              ? "bg-amber-400/15 text-amber-200 border border-amber-400/30"
                              : "bg-emerald-500/18 text-emerald-100 border border-emerald-400/35"
                            : "text-emerald-300/65 border border-transparent hover:text-emerald-50 hover:bg-emerald-500/10"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge !== undefined && item.badge > 0 && (
                          <span
                            className={`px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                              session.pendingApprovalCount > 0
                                ? "bg-amber-400 text-slate-950"
                                : "bg-emerald-400 text-[#021208]"
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </aside>

                <div className="flex-1 overflow-y-auto min-w-0">
                  {prefsSection === "transparency" && (
                    <TransparencyPanel
                      settings={settings}
                      isElectron={isElectron}
                      openAtLogin={openAtLogin}
                      onToggleOpenAtLogin={() => void handleToggleOpenAtLogin()}
                      onUpdateSettings={updateSettings}
                      onSelectProfile={handleSelectProfile}
                    />
                  )}

                  {prefsSection === "activity" && (
                    <ExecutionViewer
                      items={session.activityFeed}
                      phase={session.activityPhase}
                      liveThoughtText={session.liveThoughtText}
                      runningCount={session.runningCount}
                      pendingApprovalCount={session.pendingApprovalCount}
                      pendingAction={session.pendingAction}
                      pendingFileDiff={session.pendingFileDiff}
                      voiceState={session.voiceState}
                      onApproveAction={() => void session.approvePendingAction()}
                      onDenyAction={session.denyPendingAction}
                      onApproveFileDiff={() => void session.approvePendingFileDiff()}
                      onRejectFileDiff={session.rejectPendingFileDiff}
                      onEmergencyHalt={() =>
                        session.emergencyHalt("Halted manually from Activity viewer.")
                      }
                      onClearFeed={session.clearActivityFeed}
                    />
                  )}

                  {prefsSection === "god" && (
                    <GodModePanel
                      settings={settings}
                      isElectron={isElectron}
                      isElevated={isElevated}
                      actionLog={session.godActionLog}
                      onUpdateSettings={updateSettings}
                      onRunGodTool={session.runDirectGodTool}
                      onClearLog={session.clearGodActionLog}
                      onEmergencyHalt={() =>
                        session.emergencyHalt("God Mode halted manually from Command Deck.")
                      }
                      onRelaunchAsAdmin={() => {
                        void window.skydiveDesktop?.relaunchAsAdmin();
                      }}
                      onPreviewCursor={() => {
                        setPrefsOpen(false);
                        setDemoCursorCount((c) => c + 1);
                      }}
                    />
                  )}

                  {prefsSection === "office" && (
                    <OfficeAndFilesPanel
                      onSendToChat={(prompt) => {
                        setPrefsOpen(false);
                        void session.sendAskQuery(prompt, { includeScreen: false });
                      }}
                      onNotify={(title, body) => void showDesktopNotification(title, body)}
                    />
                  )}

                  {prefsSection === "google" && (
                    <GoogleWorkspacePanel
                      isCheckingAuth={isCheckingAuth}
                      needsAuth={needsAuth}
                      user={wsUser}
                      isLoggingIn={isLoggingIn}
                      authNotice={authNotice}
                      onSignIn={(hint) => void handleWorkspaceSignIn(hint)}
                      onSignOut={handleWorkspaceSignOut}
                      onSendBriefingToChat={(text) => {
                        setPrefsOpen(false);
                        void session.sendAskQuery(
                          `Summarize this live Google Workspace briefing concisely:\n${text}`,
                          { includeScreen: false }
                        );
                      }}
                      onNotify={(title, body) => void showDesktopNotification(title, body)}
                    />
                  )}

                  {prefsSection === "hub" && (
                    <div className="max-w-5xl mx-auto w-full px-6 py-6">
                      <div className="mb-5 space-y-1">
                        <h2 className="text-lg font-semibold tracking-tight text-slate-100">
                          Automation &amp; Memory Hub
                        </h2>
                        <p className="text-xs text-slate-400">
                          Manage persistent memory, chained voice macros, app-specific modes, permission rules, and clipboard history.
                        </p>
                      </div>
                      <AutomationHubPanel
                        memories={memories}
                        onAddMemory={(entry) =>
                          persistMemories((prev) => [
                            { ...entry, id: `mem-${Date.now()}`, updatedAt: new Date().toISOString() },
                            ...prev,
                          ])
                        }
                        onDeleteMemory={(id) =>
                          persistMemories((prev) => prev.filter((m) => m.id !== id))
                        }
                        voiceMacros={voiceMacros}
                        onAddVoiceMacro={(macro) => {
                          setVoiceMacros((prev) => {
                            const next = [
                              { ...macro, id: `vm-${Date.now()}`, createdAt: new Date().toISOString() },
                              ...prev,
                            ];
                            try {
                              localStorage.setItem(STORAGE_VOICE_MACROS_KEY, JSON.stringify(next));
                            } catch {
                              // Ignore
                            }
                            return next;
                          });
                        }}
                        onDeleteVoiceMacro={(id) => {
                          setVoiceMacros((prev) => {
                            const next = prev.filter((m) => m.id !== id);
                            try {
                              localStorage.setItem(STORAGE_VOICE_MACROS_KEY, JSON.stringify(next));
                            } catch {
                              // Ignore
                            }
                            return next;
                          });
                        }}
                        onRunVoiceMacro={(macro) => {
                          setPrefsOpen(false);
                          void runVoiceMacro(macro);
                        }}
                        appContextRules={appContextRules}
                        onAddAppContextRule={(rule) => {
                          setAppContextRules((prev) => {
                            const next = [{ ...rule, id: `ctx-${Date.now()}` }, ...prev];
                            try {
                              localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                            } catch {
                              // Ignore
                            }
                            return next;
                          });
                        }}
                        onToggleAppContextRule={(id) => {
                          setAppContextRules((prev) => {
                            const next = prev.map((r) =>
                              r.id === id ? { ...r, enabled: !r.enabled } : r
                            );
                            try {
                              localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                            } catch {
                              // Ignore
                            }
                            return next;
                          });
                        }}
                        onDeleteAppContextRule={(id) => {
                          setAppContextRules((prev) => {
                            const next = prev.filter((r) => r.id !== id);
                            try {
                              localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                            } catch {
                              // Ignore
                            }
                            return next;
                          });
                        }}
                        activeForegroundApp={activeForegroundApp}
                        permissionRules={permissionRules}
                        onAddPermissionRule={(rule) =>
                          setPermissionRules((prev) => [{ ...rule, id: `perm-${Date.now()}` }, ...prev])
                        }
                        onTogglePermissionRule={(id) =>
                          setPermissionRules((prev) =>
                            prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
                          )
                        }
                        onDeletePermissionRule={(id) =>
                          setPermissionRules((prev) => prev.filter((r) => r.id !== id))
                        }
                        clipboardHistory={clipboardHistory}
                        onCopyClipboardItem={(text) => void handleCopyClipboardItem(text)}
                        onClearClipboardHistory={() => {
                          setClipboardHistory([]);
                          void window.skydiveDesktop?.clearClipboardHistory?.();
                          try {
                            localStorage.setItem(STORAGE_CLIPBOARD_KEY, "[]");
                          } catch {
                            // Ignore
                          }
                        }}
                        onRefreshClipboardHistory={() => void refreshClipboardHistory()}
                        requestedSubTab={hubSubTabRequest.tab}
                        requestNonce={hubSubTabRequest.nonce}
                      />
                    </div>
                  )}

                  {prefsSection === "routines" && (
                    <RoutinesPanel
                      routines={routines}
                      desktopNotifications={settings.desktopNotifications}
                      onToggleNotifications={() =>
                        updateSettings((prev) => ({ desktopNotifications: !prev.desktopNotifications }))
                      }
                      onAddRoutine={(r) =>
                        persistRoutines((prev) => [{ ...r, id: `rt-${Date.now()}` }, ...prev])
                      }
                      onToggleRoutine={(id) =>
                        persistRoutines((prev) =>
                          prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
                        )
                      }
                      onDeleteRoutine={(id) =>
                        persistRoutines((prev) => prev.filter((r) => r.id !== id))
                      }
                      onRunRoutineNow={(r) => {
                        setPrefsOpen(false);
                        void handleRunRoutine(r);
                      }}
                      onTestNotification={() =>
                        void showDesktopNotification(
                          "Skydive Notification Test",
                          "Desktop routine alerts and briefings are working."
                        )
                      }
                    />
                  )}

                  {prefsSection === "shortcuts" && (
                    <ShortcutsPanel
                      shortcuts={shortcuts}
                      isElectron={isElectron}
                      onUpdateShortcut={handleUpdateShortcut}
                      onResetDefaults={handleResetShortcuts}
                      lastTriggeredId={lastTriggeredId}
                    />
                  )}

                  {prefsSection === "windows" && (
                    <WindowsBuildPanel
                      isElectron={isElectron}
                      isElevated={isElevated}
                      hasApiKey={hasApiKey}
                      runtimeLabel={runtimeLabel}
                      pipSupported={pipSupported}
                      pipActive={Boolean(pipWindow && !pipWindow.closed)}
                      captureMode={settings.captureMode}
                      onChangeCaptureMode={(mode) => updateSettings({ captureMode: mode })}
                      onLaunchPip={() => {
                        setPrefsOpen(false);
                        void launchPipOverlay();
                      }}
                      onRelaunchAsAdmin={() => {
                        void window.skydiveDesktop?.relaunchAsAdmin();
                      }}
                      onSelectElectronSource={(sourceId, displayId) => {
                        setPrefsOpen(false);
                        void session.startScreenShare(sourceId, displayId);
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <QuickCommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          activeForegroundApp={activeForegroundApp}
          voiceMacros={voiceMacros}
          clipboardHistory={clipboardHistory}
          onRunPrompt={(prompt) => {
            setPrefsOpen(false);
            void session.sendAskQuery(prompt, { includeScreen: session.isScreenSharing });
          }}
          onRunOffline={async (cmdText) => {
            setPrefsOpen(false);
            await session.sendAskQuery(cmdText, { includeScreen: false });
          }}
          onRunPlaybookAction={handleRunPlaybookAction}
          onOpenTool={handleOpenTool}
          onRunVoiceMacro={(macro) => {
            setPrefsOpen(false);
            void runVoiceMacro(macro);
          }}
          onToggleVoice={handleToggleVoice}
          onCopyClipboardItem={(text) => void handleCopyClipboardItem(text)}
          onOcrActiveWindow={async () => {
            setPrefsOpen(false);
            if (!window.skydiveDesktop?.ocrActiveWindow) {
              void showDesktopNotification(
                "OCR Unavailable",
                "Active window OCR requires the Windows desktop app."
              );
              return;
            }
            const res = await window.skydiveDesktop.ocrActiveWindow();
            if (res.ok && res.text) {
              void session.sendAskQuery(
                `Summarize this text extracted from "${res.windowTitle || "active window"}":\n${res.text.slice(0, 2500)}`,
                { includeScreen: false }
              );
            } else {
              void showDesktopNotification("Active Window OCR", res.message || "No text found.");
            }
          }}
        />

        <DiffPreviewModal
          diff={session.pendingFileDiff}
          onApprove={() => void session.approvePendingFileDiff()}
          onReject={session.rejectPendingFileDiff}
        />

        <AiCursorOverlay
          enabled={settings.aiCursorEnabled !== false}
          style={settings.aiCursorStyle || "orbital"}
          accent={settings.aiCursorAccent || "cyan"}
          demoTriggerCount={demoCursorCount}
        />
      </div>
    </div>
  );
}
