import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Crop,
  ExternalLink,
  Eye,
  Keyboard,
  Mic,
  Monitor,
  Pin,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AiCursorOverlay } from "./components/AiCursorOverlay";
import { AnnotationOverlay } from "./components/AnnotationOverlay";
import { AutomationHubPanel } from "./components/AutomationHubPanel";
import { DiffPreviewModal } from "./components/DiffPreviewModal";
import { FloatingOverlay } from "./components/FloatingOverlay";
import { GodModePanel } from "./components/GodModePanel";
import { GoogleWorkspacePanel } from "./components/GoogleWorkspacePanel";
import { OfficeAndFilesPanel } from "./components/OfficeAndFilesPanel";
import { QuantumGlassDefs } from "./components/QuantumGlassDefs";
import { QuickCommandPalette } from "./components/QuickCommandPalette";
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
  MemoryEntry,
  OverlaySettings,
  PermissionRule,
  SavedMacro,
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

type ActiveTab = "workspace" | "office" | "google" | "hub" | "routines" | "god" | "shortcuts" | "transparency" | "windows";
type SidebarView = "transcript" | "macros";

const STORAGE_SHORTCUTS_KEY = "skydive_shortcuts_v1";
const STORAGE_SETTINGS_KEY = "skydive_settings_v1";
const STORAGE_MACROS_KEY = "skydive_macros_v1";
const STORAGE_ROUTINES_KEY = "skydive_routines_v1";
const STORAGE_MEMORY_KEY = "skydive_memory_v1";
const STORAGE_VOICE_MACROS_KEY = "skydive_voice_macros_v1";
const STORAGE_APP_CONTEXT_KEY = "skydive_app_context_v1";
const STORAGE_PERMISSIONS_KEY = "skydive_permissions_v1";
const STORAGE_CLIPBOARD_KEY = "skydive_clipboard_v1";

const DEFAULT_MACROS: SavedMacro[] = [
  {
    id: "macro-1",
    name: "Summarize Screen & Copy",
    prompt:
      "Summarize the active window in 3 concise bullet points and copy the summary to my clipboard.",
    profileId: "general",
    createdAt: "Preset",
  },
  {
    id: "macro-2",
    name: "Diagnose Visible Error",
    prompt:
      "Inspect the error or warning visible on my screen, point out the root cause, and suggest the exact fix.",
    profileId: "coding",
    createdAt: "Preset",
  },
];

const DEFAULT_SETTINGS: OverlaySettings = {
  alwaysOnTop: true,
  opacity: 0.86,
  backdropBlur: 18,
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
  requireActionApproval: true,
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
  aiCursorAccent: "cyan",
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

function loadInitialMacros(): SavedMacro[] {
  try {
    const raw = localStorage.getItem(STORAGE_MACROS_KEY);
    if (!raw) return DEFAULT_MACROS;
    const parsed = JSON.parse(raw) as SavedMacro[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_MACROS;
  } catch {
    return DEFAULT_MACROS;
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
  const [activeTab, setActiveTab] = useState<ActiveTab>("workspace");
  const [sidebarView, setSidebarView] = useState<SidebarView>("transcript");
  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>(loadInitialShortcuts);
  const [settings, setSettings] = useState<OverlaySettings>(loadInitialSettings);
  const [macros, setMacros] = useState<SavedMacro[]>(loadInitialMacros);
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
  const [newMacroName, setNewMacroName] = useState("");
  const [newMacroPrompt, setNewMacroPrompt] = useState("");
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [isSnipping, setIsSnipping] = useState(false);
  const [isElectron, setIsElectron] = useState(false);
  const [isElevated, setIsElevated] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(true);
  const [openAtLogin, setOpenAtLogin] = useState(false);
  const [runtimeLabel, setRuntimeLabel] = useState("Windows Web Runtime (Browser)");
  const [lastTriggeredId, setLastTriggeredId] = useState<ShortcutActionId | null>(null);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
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

  const persistMemories = useCallback((next: MemoryEntry[]) => {
    setMemories(next);
    try {
      localStorage.setItem(STORAGE_MEMORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }, []);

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
        const filtered = memories.filter((m) => m.key.toLowerCase() !== key.toLowerCase());
        const next: MemoryEntry[] = [
          { id: `mem-${Date.now()}`, category, key, value, updatedAt: new Date().toISOString() },
          ...filtered,
        ];
        persistMemories(next);
        return { ok: true, message: `Saved memory "${key}": ${value}` };
      }
      if (op === "delete") {
        const key = String(args.key || "").trim().toLowerCase();
        const next = memories.filter((m) => m.key.toLowerCase() !== key);
        persistMemories(next);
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

  const persistRoutines = useCallback((next: ScheduledRoutine[]) => {
    setRoutines(next);
    try {
      localStorage.setItem(STORAGE_ROUTINES_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }, []);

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
          void session.sendAskQuery(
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
      void session.sendAskQuery(routine.prompt, { includeScreen: false });
    },
    [needsAuth, session, showDesktopNotification]
  );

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

      let changed = false;
      const nextList = routines.map((r) => {
        if (
          r.enabled &&
          r.days.includes(dayOfWeek) &&
          r.time === currentTime &&
          r.lastRunDate !== todayKey
        ) {
          changed = true;
          void handleRunRoutine(r);
          return { ...r, lastRunDate: todayKey };
        }
        return r;
      });
      if (changed) persistRoutines(nextList);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [handleRunRoutine, persistRoutines, routines]);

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

  const updateSettings = useCallback((patch: Partial<OverlaySettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const persistMacros = useCallback((next: SavedMacro[]) => {
    setMacros(next);
    try {
      localStorage.setItem(STORAGE_MACROS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }, []);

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

  const handleToggleVoice = useCallback(() => {
    if (session.voiceState === "live" || session.voiceState === "connecting") {
      session.stopVoiceSession();
    } else {
      void session.startVoiceSession();
    }
  }, [session]);

  const handleToggleScreenShare = useCallback(() => {
    if (session.isScreenSharing) {
      setIsSnipping(false);
      session.stopScreenShare();
    } else {
      void session.startScreenShare();
    }
  }, [session]);

  const toggleVoiceRef = useRef(handleToggleVoice);
  toggleVoiceRef.current = handleToggleVoice;
  const toggleScreenShareRef = useRef(handleToggleScreenShare);
  toggleScreenShareRef.current = handleToggleScreenShare;
  const sendAskQueryRef = useRef(session.sendAskQuery);
  sendAskQueryRef.current = session.sendAskQuery;

  const handleStartSnipRegion = useCallback(() => {
    if (!session.isScreenSharing) return;
    setActiveTab("workspace");
    setIsSnipping(true);
  }, [session.isScreenSharing]);

  const handleCaptureAndAsk = useCallback(() => {
    void session.sendAskQuery(
      "Inspect my current screen and point out what to do next.",
      { includeScreen: true }
    );
  }, [session]);

  const handleSavePlanAsMacro = useCallback(
    (plan: TaskPlan) => {
      const stepsSummary = plan.steps.map((s, idx) => `${idx + 1}. ${s.title}`).join("; ");
      const macro: SavedMacro = {
        id: `macro-${Date.now()}`,
        name: plan.title,
        prompt: `Execute or guide me through workflow "${plan.title}": ${stepsSummary}`,
        profileId: settings.activeProfile,
        createdAt: new Date().toLocaleDateString(),
      };
      persistMacros([macro, ...macros]);
      setSidebarView("macros");
    },
    [macros, persistMacros, settings.activeProfile]
  );

  const handleAddCustomMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMacroName.trim() || !newMacroPrompt.trim()) return;
    const macro: SavedMacro = {
      id: `macro-${Date.now()}`,
      name: newMacroName.trim(),
      prompt: newMacroPrompt.trim(),
      profileId: settings.activeProfile,
      createdAt: new Date().toLocaleDateString(),
    };
    persistMacros([macro, ...macros]);
    setNewMacroName("");
    setNewMacroPrompt("");
  };

  const handleRunMacro = (macro: SavedMacro) => {
    handleSelectProfile(macro.profileId);
    const targetProfile = WORKFLOW_PROFILES.find((p) => p.id === macro.profileId);
    void session.sendAskQuery(macro.prompt, {
      includeScreen: true,
      systemInstructionOverride: targetProfile?.systemInstruction,
    });
  };

  const handleDeleteMacro = (id: string) => {
    persistMacros(macros.filter((m) => m.id !== id));
  };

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
          updateSettings({ compactMode: !settings.compactMode });
          break;
        case "toggleClickThrough":
          updateSettings({ clickThrough: !settings.clickThrough });
          break;
        case "opacityUp":
          updateSettings({
            opacity: Math.min(1, Math.round((settings.opacity + 0.1) * 100) / 100),
          });
          break;
        case "opacityDown":
          updateSettings({
            opacity: Math.max(0.15, Math.round((settings.opacity - 0.1) * 100) / 100),
          });
          break;
      }
    },
    [
      handleCaptureAndAsk,
      handleStartSnipRegion,
      handleToggleScreenShare,
      handleToggleVoice,
      isElectron,
      settings.clickThrough,
      settings.compactMode,
      settings.opacity,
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

  // Sync Per-App/Folder Permission Rules to Electron main process
  useEffect(() => {
    void window.skydiveDesktop?.setPermissionRules?.(permissionRules);
    try {
      localStorage.setItem(STORAGE_PERMISSIONS_KEY, JSON.stringify(permissionRules));
    } catch {
      // Ignore
    }
  }, [permissionRules]);

  const refreshClipboardHistory = useCallback(async () => {
    if (window.skydiveDesktop?.getClipboardHistory) {
      const list = await window.skydiveDesktop.getClipboardHistory().catch(() => []);
      setClipboardHistory(list);
    }
  }, []);

  useEffect(() => {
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
          await session.sendAskQuery(step.value, { includeScreen: false });
        }
      }
    },
    [session]
  );
  runVoiceMacroRef.current = runVoiceMacro;

  const handleCopyClipboardItem = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      await window.skydiveDesktop?.writeClipboardText(text).catch(() => {});
    }
    const next = [
      { id: `${Date.now()}`, text, copiedAt: new Date().toISOString() },
      ...clipboardHistory.filter((c) => c.text !== text),
    ].slice(0, 30);
    setClipboardHistory(next);
    try {
      localStorage.setItem(STORAGE_CLIPBOARD_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }, [clipboardHistory]);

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
      if (e.key === "Escape") {
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (isSnipping) {
          setIsSnipping(false);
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
    setMicMuted,
    settings.pushToTalk,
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

  const handleCopyTranscript = async (id: string, text: string) => {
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
      header.innerHTML = `<span style="font-size:13px;font-weight:600;">Skydive · Always On Top</span><span style="font-size:11px;color:#38bdf8;">Desktop Float</span>`;

      const controls = doc.createElement("div");
      controls.style.display = "flex";
      controls.style.gap = "8px";

      const voiceBtn = doc.createElement("button");
      voiceBtn.id = "skydive-pip-voice";
      voiceBtn.textContent = session.voiceState === "live" ? "End Voice" : "Start Voice";
      voiceBtn.style.cssText =
        "flex:1;padding:8px 10px;border-radius:8px;border:none;background:#38bdf8;color:#082f49;font-weight:600;font-size:12px;cursor:pointer;";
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
    if (recent.length === 0) return;
    logEl.innerHTML = recent
      .map(
        (m) =>
          `<div style="margin-bottom:8px;"><strong style="color:${
            m.role === "user" ? "#38bdf8" : "#f8fafc"
          };">${m.role === "user" ? "You" : "Skydive"}:</strong> ${m.text
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")}</div>`
      )
      .join("");
    logEl.scrollTop = logEl.scrollHeight;
  }, [pipWindow, session.isScreenSharing, session.transcripts, session.voiceState]);

  const toggleOverlayShortcut = useMemo(
    () => shortcuts.find((s) => s.id === "toggleOverlay")?.combo || "Ctrl+Shift+Space",
    [shortcuts]
  );

  return (
    <div className="min-h-screen flex flex-col hud-shell-bg text-slate-100 relative overflow-x-hidden">
      <QuantumGlassDefs />

      <div className="relative z-10 flex-1 flex flex-col min-h-0">
      {/* Floating Apple macOS 27 Liquid Glass Top Navigation Bar */}
      <div className="electron-drag px-4 pt-3 pb-1 shrink-0">
        <header className="liquid-nav-shell liquid-refract-micro max-w-[1440px] mx-auto h-[54px] px-5 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab("workspace")}
            className="electron-no-drag font-display text-lg font-bold uppercase tracking-[0.14em] text-white/95 whitespace-nowrap shrink-0 hover:text-cyan-200 transition-colors"
          >
            Skydive
          </button>

          <nav className="electron-no-drag hidden md:flex items-center gap-1 p-1 rounded-full bg-white/[0.04] border border-white/10 text-[12.5px] font-medium tracking-wide overflow-x-auto">
            {(
              [
                { id: "workspace", label: "Workspace" },
                { id: "office", label: "Office" },
                { id: "google", label: "Google" },
                { id: "hub", label: "Hub" },
                { id: "routines", label: "Routines" },
                { id: "god", label: "God Mode" },
                { id: "shortcuts", label: "Shortcuts" },
                { id: "transparency", label: "Prefs" },
                { id: "windows", label: "Windows" },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`whitespace-nowrap shrink-0 px-3 py-1.5 rounded-full transition-all duration-150 ${
                  activeTab === nav.id
                    ? nav.id === "god"
                      ? "liquid-nav-active-god font-semibold"
                      : "liquid-nav-active font-semibold"
                    : "text-slate-300/80 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          <div className="electron-no-drag flex items-center gap-2 shrink-0">
            {isElectron && window.skydiveDesktop ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => window.skydiveDesktop?.windowControl("hide")}
                  className="px-2.5 py-1 text-xs text-slate-300 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                >
                  Tray
                </button>
                <button
                  type="button"
                  onClick={() => window.skydiveDesktop?.windowControl("minimize")}
                  className="px-2.5 py-1 text-xs text-slate-300 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                >
                  Min
                </button>
                <button
                  type="button"
                  onClick={() => window.skydiveDesktop?.windowControl("close")}
                  className="px-2.5 py-1 text-xs text-slate-300 hover:text-rose-200 rounded-full hover:bg-rose-500/20 transition-colors"
                >
                  Quit
                </button>
              </div>
            ) : pipSupported ? (
              <button
                type="button"
                onClick={launchPipOverlay}
                className="hud-btn-primary inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Pop Out Overlay
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleVoice}
                className="hud-btn-primary inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                {session.voiceState === "live" ? "End Voice" : "Start Voice"}
              </button>
            )}
          </div>
        </header>
      </div>

      {/* Mobile Liquid Glass Nav Strip */}
      <div className="flex md:hidden items-center gap-1 overflow-x-auto mx-4 mt-2 mb-1 p-1 rounded-full bg-white/[0.06] backdrop-blur-xl border border-white/15 text-xs">
        {(
          [
            { id: "workspace", label: "Workspace" },
            { id: "office", label: "Office" },
            { id: "google", label: "Google" },
            { id: "hub", label: "Hub" },
            { id: "routines", label: "Routines" },
            { id: "god", label: "God Mode" },
            { id: "shortcuts", label: "Shortcuts" },
            { id: "transparency", label: "Prefs" },
            { id: "windows", label: "Windows" },
          ] as const
        ).map((nav) => (
          <button
            key={nav.id}
            type="button"
            onClick={() => setActiveTab(nav.id)}
            className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-all ${
              activeTab === nav.id
                ? nav.id === "god"
                  ? "liquid-nav-active-god font-semibold"
                  : "liquid-nav-active font-semibold"
                : "text-slate-300/80"
            }`}
          >
            {nav.label}
          </button>
        ))}
      </div>

      {/* Emergency Halt / Takeover Banner */}
      {session.haltedBanner && (
        <div className="bg-amber-950/70 border-b border-amber-500/35 px-6 py-2 flex items-center gap-2 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{session.haltedBanner}</span>
        </div>
      )}

      {/* Error Banner */}
      {session.errorMessage && (
        <div className="bg-rose-950/70 border-b border-rose-500/30 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{session.errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={session.dismissError}
            className="p-1 rounded hover:bg-rose-500/20 text-rose-300"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-h-0">
        {activeTab === "workspace" && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0">
            {/* Left/Center Multitasking Stage + Floating Always-On-Top Overlay */}
            <div className="flex-1 flex flex-col min-w-0 p-4 lg:p-6 gap-4">
              {/* Compact Workspace Control Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="font-medium text-slate-200">
                    {session.isScreenSharing ? "Live Screen Feed" : "Desktop Multitasking Canvas"}
                  </span>
                  {session.screenResolution && (
                    <span>· {session.screenResolution}</span>
                  )}
                  <span className="text-amber-300 font-medium">
                    · God Mode (Admin)
                  </span>
                  {session.isScreenSharing && session.voiceState === "live" && (
                    <span className="text-sky-400 tabular-nums">
                      · {session.framesSentCount} frames synced
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {session.isScreenSharing && (
                    <button
                      type="button"
                      onClick={() => setIsSnipping((s) => !s)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        isSnipping
                          ? "bg-sky-500 text-slate-950 border-sky-400"
                          : "bg-[#131924] border-white/10 text-slate-200 hover:bg-white/10"
                      }`}
                    >
                      <Crop className="w-3.5 h-3.5" />
                      {isSnipping ? "Cancel Snip" : "Snip Region"}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDemoCursorCount((c) => c + 1)}
                    className="liquid-btn-glass inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-cyan-100 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                    Preview AI Cursor
                  </button>

                  <button
                    type="button"
                    onClick={() => setOverlayVisible((v) => !v)}
                    className="liquid-btn-glass inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-slate-100 whitespace-nowrap shrink-0"
                  >
                    <Pin className="w-3.5 h-3.5 text-cyan-300" />
                    {overlayVisible ? "Hide Overlay" : "Show Overlay"}
                  </button>

                  {settings.clickThrough && (
                    <button
                      type="button"
                      onClick={() => updateSettings({ clickThrough: false })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-amber-500/20 backdrop-blur-md border border-amber-300/45 text-amber-100 hover:bg-amber-500/30 transition-colors whitespace-nowrap shrink-0"
                    >
                      Unlock Click-Through
                    </button>
                  )}
                </div>
              </div>

              {/* Stage Viewport (Concentric Outer Shell) */}
              <div
                ref={stageRef}
                className="relative flex-1 min-h-[480px] rounded-[24px] border border-cyan-200/20 desktop-canvas-grid overflow-hidden shadow-[0_24px_64px_-16px_rgba(0,0,0,0.72),inset_0_1px_0.5px_rgba(255,255,255,0.2)]"
              >
                <video
                  ref={session.screenVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-contain bg-black/80 ${
                    session.isScreenSharing ? "block" : "hidden"
                  }`}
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

                {!session.isScreenSharing && (
                  <div className="absolute inset-0 p-6 lg:p-8 flex flex-col justify-between pointer-events-auto">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
                      <div className="quantum-glass hud-reticle-corners rounded-[22px] p-5 space-y-3">
                        <div className="flex items-center justify-between border-b border-white/10 pb-2.5 text-xs text-slate-300/80">
                          <span className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                            Skydive Desktop · Windows
                          </span>
                          <span className="font-mono text-cyan-200/90">Esc × 2 to Halt</span>
                        </div>
                        <div className="space-y-2 text-xs font-mono text-slate-200/90 leading-relaxed">
                          <p>
                            1. God Mode executes elevated PowerShell/CMD commands, process &amp; window tiling, and local file operations.
                          </p>
                          <p>
                            2. Win32 SendInput automates clicks, drags, scroll, Unicode typing, hotkeys, clipboard, and screen pointers.
                          </p>
                          <p>
                            3. Replay recurring workflows with 1-click Macros or capture system meeting audio.
                          </p>
                        </div>
                      </div>

                      <div className="quantum-glass hud-reticle-corners rounded-[22px] p-5 space-y-3">
                        <div className="flex items-center justify-between border-b border-white/10 pb-2.5 text-xs text-slate-300/80">
                          <span className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                            Quick Controls &amp; Hotkeys
                          </span>
                          <span className="font-mono text-cyan-200/90">Windows 10/11</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          {shortcuts.slice(0, 4).map((sc) => (
                            <button
                              key={sc.id}
                              type="button"
                              onClick={() => executeShortcutAction(sc.id)}
                              className="text-left p-2.5 rounded-[14px] bg-[#040a16]/55 backdrop-blur-md border border-white/12 hover:border-cyan-300/55 hover:bg-white/[0.06] transition-all"
                            >
                              <div className="text-slate-100 font-medium truncate">
                                {sc.label}
                              </div>
                              <div className="font-mono text-[11px] text-cyan-300 mt-1">
                                {sc.combo}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="quantum-glass hud-reticle-corners flex flex-wrap items-center justify-between gap-4 rounded-[20px] px-5 py-3.5">
                      <div className="flex items-center gap-3 text-xs text-slate-200/90">
                        <Monitor className="w-4 h-4 text-cyan-300 shrink-0" />
                        <span>
                          Share a monitor or window for live God Mode automation, system audio, and on-screen visual pointers. Press{" "}
                          <kbd className="px-1.5 py-0.5 rounded-md bg-black/40 border border-white/20 font-mono text-[11px] text-cyan-200">
                            {toggleOverlayShortcut}
                          </kbd>{" "}
                          to toggle the overlay.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleScreenShare}
                        className="hud-btn-primary px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Share Window or Screen
                      </button>
                    </div>
                  </div>
                )}

                {overlayVisible && !isSnipping && (
                  <FloatingOverlay
                    settings={settings}
                    shortcuts={shortcuts}
                    voiceState={session.voiceState}
                    isMicMuted={session.isMicMuted}
                    isScreenSharing={session.isScreenSharing}
                    isSystemAudioActive={session.isSystemAudioActive}
                    isSendingQuery={session.isSendingQuery}
                    micLevel={session.micLevel}
                    transcripts={session.transcripts}
                    pendingAction={session.pendingAction}
                    taskPlan={session.taskPlan}
                    onApproveAction={() => void session.approvePendingAction()}
                    onDenyAction={session.denyPendingAction}
                    onTogglePlanPause={session.toggleTaskPlanPause}
                    onToggleTaskStep={session.toggleTaskStepStatus}
                    onClearTaskPlan={session.clearTaskPlan}
                    onSavePlanAsMacro={handleSavePlanAsMacro}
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
                    onUpdateSettings={updateSettings}
                    onSelectProfile={handleSelectProfile}
                    containerRef={stageRef}
                  />
                )}
              </div>
            </div>

            {/* Right Liquid Acrylic Sidebar */}
            <aside className="liquid-sidebar w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-white/12 flex flex-col shrink-0">
              <div className="p-4 border-b border-white/10 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-sky-400" />
                    Overlay Transparency
                  </span>
                  <span className="text-xs font-mono tabular-nums text-sky-400">
                    {Math.round(settings.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={Math.round(settings.opacity * 100)}
                  onChange={(e) =>
                    updateSettings({ opacity: Number(e.target.value) / 100 })
                  }
                  aria-label="Global Overlay Opacity"
                  className="skydive-slider w-full"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <button
                    type="button"
                    onClick={() => updateSettings({ opacity: 0.3 })}
                    className="hover:text-slate-200 transition-colors"
                  >
                    Ghost 30%
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ opacity: 0.75 })}
                    className="hover:text-slate-200 transition-colors"
                  >
                    Balanced 75%
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ opacity: 1 })}
                    className="hover:text-slate-200 transition-colors"
                  >
                    Solid 100%
                  </button>
                </div>
              </div>

              {/* Active Shortcut Quick Reference */}
              <div className="p-4 border-b border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Keyboard className="w-3.5 h-3.5 text-sky-400" />
                    Active Hotkeys
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("shortcuts")}
                    className="text-[11px] text-sky-400 hover:text-sky-300"
                  >
                    Customize
                  </button>
                </div>
                <div className="space-y-1.5 text-xs">
                  {shortcuts.slice(0, 4).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 text-slate-400"
                    >
                      <span className="truncate">{s.label}</span>
                      <kbd className="font-mono text-[11px] text-slate-200 bg-[#0B0F17] border border-white/10 px-1.5 py-0.5 rounded shrink-0">
                        {s.combo}
                      </kbd>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-2 text-slate-400">
                    <span className="truncate">Emergency Halt</span>
                    <kbd className="font-mono text-[11px] text-amber-300 bg-[#0B0F17] border border-amber-400/20 px-1.5 py-0.5 rounded shrink-0">
                      Esc × 2
                    </kbd>
                  </div>
                </div>
              </div>

              {/* Transcript / Macros Liquid Glass Segmented Switcher */}
              <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 rounded-full bg-black/35 border border-white/12 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setSidebarView("transcript")}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                      sidebarView === "transcript"
                        ? "liquid-nav-active font-semibold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Transcript
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarView("macros")}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                      sidebarView === "macros"
                        ? "liquid-nav-active font-semibold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Macros ({macros.length})
                  </button>
                </div>

                {sidebarView === "transcript" && (
                  <button
                    type="button"
                    onClick={session.clearTranscripts}
                    disabled={session.transcripts.length === 0}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>

              {/* Sidebar Body */}
              {sidebarView === "transcript" ? (
                <div className="flex-1 flex flex-col min-h-[220px]">
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
                    {session.transcripts.length === 0 ? (
                      <div className="text-slate-500 text-center py-8 space-y-2">
                        <p>No messages recorded yet.</p>
                        <p className="text-[11px]">
                          Use Start Voice, Snip Region, or run a saved Macro.
                        </p>
                      </div>
                    ) : (
                      session.transcripts.map((item) => (
                        <div key={item.id} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-medium text-slate-300">
                              {item.role === "user"
                                ? "You"
                                : item.role === "assistant"
                                ? "Skydive"
                                : "System"}
                              {item.hasScreenContext ? " · Visual" : ""}
                            </span>
                            <div className="flex items-center gap-2">
                              {item.role === "assistant" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyTranscript(item.id, item.text)
                                  }
                                  title="Copy response"
                                  className="text-slate-400 hover:text-slate-200"
                                >
                                  {copiedId === item.id ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                              <span className="font-mono tabular-nums">
                                {item.timestamp}
                              </span>
                            </div>
                          </div>
                          {item.imagePreviewUrl && (
                            <img
                              src={item.imagePreviewUrl}
                              alt="Visual attachment"
                              referrerPolicy="no-referrer"
                              className="max-h-24 rounded border border-white/10 object-contain"
                            />
                          )}
                          <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                            {item.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  {session.voiceState === "error" && (
                    <div className="p-3 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => void session.startVoiceSession()}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reconnect Voice Stream
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-[220px] overflow-y-auto p-4 space-y-4">
                  <form onSubmit={handleAddCustomMacro} className="space-y-2">
                    <input
                      type="text"
                      value={newMacroName}
                      onChange={(e) => setNewMacroName(e.target.value)}
                      placeholder="Macro name (e.g. Clean Downloads)"
                      className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <textarea
                      rows={2}
                      value={newMacroPrompt}
                      onChange={(e) => setNewMacroPrompt(e.target.value)}
                      placeholder="Steps or prompt to replay..."
                      className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      disabled={!newMacroName.trim() || !newMacroPrompt.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Save Macro
                    </button>
                  </form>

                  <div className="space-y-2">
                    {macros.map((macro) => (
                      <div
                        key={macro.id}
                        className="p-3 rounded-lg bg-[#0B0F17] border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-200 truncate">
                            {macro.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteMacro(macro.id)}
                            className="text-slate-500 hover:text-rose-400"
                            aria-label="Delete macro"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400 line-clamp-2">
                          {macro.prompt}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleRunMacro(macro)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/10 text-slate-200 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                        >
                          <Play className="w-3 h-3" />
                          Run Macro
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}

        {activeTab === "office" && (
          <OfficeAndFilesPanel
            onSendToChat={(prompt) => {
              setActiveTab("workspace");
              void session.sendAskQuery(prompt, { includeScreen: false });
            }}
            onNotify={(title, body) => void showDesktopNotification(title, body)}
          />
        )}

        {activeTab === "google" && (
          <GoogleWorkspacePanel
            isCheckingAuth={isCheckingAuth}
            needsAuth={needsAuth}
            user={wsUser}
            isLoggingIn={isLoggingIn}
            authNotice={authNotice}
            onSignIn={(hint) => void handleWorkspaceSignIn(hint)}
            onSignOut={handleWorkspaceSignOut}
            onSendBriefingToChat={(text) => {
              setActiveTab("workspace");
              void session.sendAskQuery(
                `Summarize this live Google Workspace briefing concisely:\n${text}`,
                { includeScreen: false }
              );
            }}
            onNotify={(title, body) => void showDesktopNotification(title, body)}
          />
        )}

        {activeTab === "hub" && (
          <div className="max-w-5xl mx-auto w-full px-6 py-8">
            <div className="mb-6 space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
                Automation &amp; Memory Hub
              </h1>
              <p className="text-sm text-slate-400">
                Manage persistent memory, chained voice macros, app-specific modes, permission rules, and clipboard history.
              </p>
            </div>
            <AutomationHubPanel
              memories={memories}
              onAddMemory={(entry) =>
                persistMemories([
                  { ...entry, id: `mem-${Date.now()}`, updatedAt: new Date().toISOString() },
                  ...memories,
                ])
              }
              onDeleteMemory={(id) => persistMemories(memories.filter((m) => m.id !== id))}
              voiceMacros={voiceMacros}
              onAddVoiceMacro={(macro) => {
                const next = [
                  { ...macro, id: `vm-${Date.now()}`, createdAt: new Date().toISOString() },
                  ...voiceMacros,
                ];
                setVoiceMacros(next);
                try {
                  localStorage.setItem(STORAGE_VOICE_MACROS_KEY, JSON.stringify(next));
                } catch {
                  // Ignore
                }
              }}
              onDeleteVoiceMacro={(id) => {
                const next = voiceMacros.filter((m) => m.id !== id);
                setVoiceMacros(next);
                try {
                  localStorage.setItem(STORAGE_VOICE_MACROS_KEY, JSON.stringify(next));
                } catch {
                  // Ignore
                }
              }}
              onRunVoiceMacro={(macro) => {
                setActiveTab("workspace");
                void runVoiceMacro(macro);
              }}
              appContextRules={appContextRules}
              onAddAppContextRule={(rule) => {
                const next = [{ ...rule, id: `ctx-${Date.now()}` }, ...appContextRules];
                setAppContextRules(next);
                try {
                  localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                } catch {
                  // Ignore
                }
              }}
              onToggleAppContextRule={(id) => {
                const next = appContextRules.map((r) =>
                  r.id === id ? { ...r, enabled: !r.enabled } : r
                );
                setAppContextRules(next);
                try {
                  localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                } catch {
                  // Ignore
                }
              }}
              onDeleteAppContextRule={(id) => {
                const next = appContextRules.filter((r) => r.id !== id);
                setAppContextRules(next);
                try {
                  localStorage.setItem(STORAGE_APP_CONTEXT_KEY, JSON.stringify(next));
                } catch {
                  // Ignore
                }
              }}
              activeForegroundApp={activeForegroundApp}
              permissionRules={permissionRules}
              onAddPermissionRule={(rule) =>
                setPermissionRules([{ ...rule, id: `perm-${Date.now()}` }, ...permissionRules])
              }
              onTogglePermissionRule={(id) =>
                setPermissionRules(
                  permissionRules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
                )
              }
              onDeletePermissionRule={(id) =>
                setPermissionRules(permissionRules.filter((r) => r.id !== id))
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
            />
          </div>
        )}

        {activeTab === "routines" && (
          <RoutinesPanel
            routines={routines}
            desktopNotifications={settings.desktopNotifications}
            onToggleNotifications={() =>
              updateSettings({ desktopNotifications: !settings.desktopNotifications })
            }
            onAddRoutine={(r) =>
              persistRoutines([{ ...r, id: `rt-${Date.now()}` }, ...routines])
            }
            onToggleRoutine={(id) =>
              persistRoutines(
                routines.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
              )
            }
            onDeleteRoutine={(id) =>
              persistRoutines(routines.filter((r) => r.id !== id))
            }
            onRunRoutineNow={(r) => void handleRunRoutine(r)}
            onTestNotification={() =>
              void showDesktopNotification(
                "Skydive Notification Test",
                "Desktop routine alerts and briefings are working."
              )
            }
          />
        )}

        {activeTab === "god" && (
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
            onPreviewCursor={() => setDemoCursorCount((c) => c + 1)}
          />
        )}

        {activeTab === "shortcuts" && (
          <ShortcutsPanel
            shortcuts={shortcuts}
            isElectron={isElectron}
            onUpdateShortcut={handleUpdateShortcut}
            onResetDefaults={handleResetShortcuts}
            lastTriggeredId={lastTriggeredId}
          />
        )}

        {activeTab === "transparency" && (
          <TransparencyPanel
            settings={settings}
            isElectron={isElectron}
            openAtLogin={openAtLogin}
            onToggleOpenAtLogin={() => void handleToggleOpenAtLogin()}
            onUpdateSettings={updateSettings}
            onSelectProfile={handleSelectProfile}
          />
        )}

        {activeTab === "windows" && (
          <WindowsBuildPanel
            isElectron={isElectron}
            isElevated={isElevated}
            hasApiKey={hasApiKey}
            runtimeLabel={runtimeLabel}
            pipSupported={pipSupported}
            pipActive={Boolean(pipWindow && !pipWindow.closed)}
            captureMode={settings.captureMode}
            onChangeCaptureMode={(mode) => updateSettings({ captureMode: mode })}
            onLaunchPip={launchPipOverlay}
            onRelaunchAsAdmin={() => {
              void window.skydiveDesktop?.relaunchAsAdmin();
            }}
            onSelectElectronSource={(sourceId, displayId) => {
              setActiveTab("workspace");
              void session.startScreenShare(sourceId, displayId);
            }}
          />
        )}
      </main>

      <QuickCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        voiceMacros={voiceMacros}
        clipboardHistory={clipboardHistory}
        onRunPrompt={(prompt) => {
          setActiveTab("workspace");
          void session.sendAskQuery(prompt, { includeScreen: session.isScreenSharing });
        }}
        onRunOffline={async (cmdText) => {
          setActiveTab("workspace");
          await session.sendAskQuery(cmdText, { includeScreen: false });
        }}
        onRunVoiceMacro={(macro) => {
          setActiveTab("workspace");
          void runVoiceMacro(macro);
        }}
        onToggleVoice={handleToggleVoice}
        onCopyClipboardItem={(text) => void handleCopyClipboardItem(text)}
        onOcrActiveWindow={async () => {
          setActiveTab("workspace");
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
