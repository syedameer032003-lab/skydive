export type ShortcutActionId =
  | "toggleOverlay"
  | "toggleVoice"
  | "toggleScreenShare"
  | "captureAndAsk"
  | "snipRegion"
  | "opacityUp"
  | "opacityDown"
  | "toggleClickThrough"
  | "toggleCompactMode";

export interface ShortcutBinding {
  id: ShortcutActionId;
  label: string;
  description: string;
  combo: string;
  defaultCombo: string;
  category: "Overlay" | "Capture" | "Transparency";
}

export type WorkflowProfileId = "general" | "coding" | "data" | "writing";

export type SkydiveMode = "god";

export type GodAutonomyLevel = "full_auto" | "confirm_destructive";

export type GodToolName =
  | "runShell"
  | "manageProcess"
  | "fileSystemOp"
  | "systemControl"
  | "uiAutomation";

export type WorkspaceToolName =
  | "workspaceGmail"
  | "workspaceCalendar"
  | "workspaceTasks"
  | "workspaceDrive"
  | "workspaceDocs"
  | "workspaceSheets"
  | "outlookAction"
  | "ocrActiveWindow"
  | "memoryAction"
  | "officeContext"
  | "officeWord"
  | "officeExcel"
  | "officePowerPoint"
  | "universalFile";

export type ScreenCaptureMode = "auto" | "webrtc" | "snapshot";

export type SkydivePacing = "deliberate" | "balanced" | "fastest";
export type SkydiveModelSpeed = "turbo" | "balanced" | "deep";

export type DesktopActionType =
  | "move"
  | "hover"
  | "click"
  | "doubleClick"
  | "tripleClick"
  | "rightClick"
  | "middleClick"
  | "drag"
  | "scroll"
  | "scrollHorizontal"
  | "type"
  | "hotkey"
  | "launch"
  | "focusWindow"
  | "releaseAll";

export type AiCursorStyle = "orbital" | "plasma" | "beacon" | "prism";
export type AiCursorAccent = "cyan" | "amber" | "emerald" | "violet";

export interface AiCursorEvent {
  active: boolean;
  x: number;
  y: number;
  action?: string;
  clicked?: boolean;
  style?: AiCursorStyle;
  accent?: AiCursorAccent;
}

export type MouseEasingCurve =
  | "linear"
  | "ease_in_out"
  | "cubic"
  | "bezier_arc"
  | "quintic";

export interface MouseCalibrationSample {
  label: string;
  targetX: number;
  targetY: number;
  actualX: number;
  actualY: number;
  driftPx: number;
}

export interface MouseCalibrationResult {
  ok: boolean;
  message: string;
  isWindows?: boolean;
  dpiScale?: number;
  maxDriftPx?: number;
  avgDriftPx?: number;
  samples?: number;
  points?: MouseCalibrationSample[];
  suggestedOffsetX?: number;
  suggestedOffsetY?: number;
  measuredAt?: string;
}

export interface InputIntegrityConfig {
  profile: "fast" | "balanced" | "compatible";
  typingMode: "auto" | "unicode" | "clipboard";
  clipboardThreshold: number;
  restoreClipboard: boolean;
  takeoverThresholdPx: number;
  smoothInterpolation: boolean;
  interpolationCurve: MouseEasingCurve;
  glideSteps: number;
  glideStepMs: number;
  glideArcIntensity: number; // 0..100 %
  precisionSnapPx: number; // 0..8 px
  settleDelayMs: number; // 0..60 ms
  calibrationOffsetX: number; // -50..50 px
  calibrationOffsetY: number; // -50..50 px
}

export interface InputDiagnosticsSnapshot {
  ok: boolean;
  isWindows: boolean;
  cursorX: number;
  cursorY: number;
  dpiScale: number;
  displayLabel: string;
  virtualBounds?: { x: number; y: number; width: number; height: number };
  foregroundTitle?: string;
  underTitle?: string;
  underIsSelf?: boolean;
  held?: {
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
    win: boolean;
    mouseLeft: boolean;
    mouseRight: boolean;
    mouseMiddle: boolean;
    escape: boolean;
  };
  idleMs?: number;
  message?: string;
  config: InputIntegrityConfig;
}

export interface WorkflowProfile {
  id: WorkflowProfileId;
  name: string;
  description: string;
  suggestedOpacity: number;
  systemInstruction: string;
  quickPrompts: string[];
}

export interface CustomRule {
  id: string;
  text: string;
  enabled: boolean;
}

export interface ScreenAnnotation {
  id: string;
  shape: "circle" | "box" | "arrow" | "pin" | "callout" | "freehand";
  x: number; // 0..1000 normalized screen space
  y: number; // 0..1000
  width: number; // 0..1000
  height: number; // 0..1000
  label: string;
  color?: "sky" | "amber" | "emerald" | "rose";
  stepNumber?: number;
  points?: Array<{ x: number; y: number }>;
  displayId?: string;
  createdAt: number;
}

export interface PendingDesktopAction {
  id: string;
  callId: string;
  actionType: DesktopActionType | GodToolName | WorkspaceToolName | "clipboardAction";
  summary: string;
  targetDescription: string;
  x?: number; // 0..1000
  y?: number; // 0..1000
  endX?: number; // 0..1000 (for drag)
  endY?: number; // 0..1000 (for drag)
  scrollDelta?: number; // positive up/right, negative down/left
  horizontal?: boolean;
  clickModifiers?: string[];
  typingMode?: "auto" | "unicode" | "clipboard";
  fallbackTargetName?: string;
  textOrKeys?: string;
  requiresApproval: boolean;
  highStakes: boolean;
  godToolName?: GodToolName;
  godArgs?: Record<string, unknown>;
  workspaceToolName?: WorkspaceToolName;
  workspaceArgs?: Record<string, unknown>;
  clipboardText?: string;
}

export interface GodActionLogEntry {
  id: string;
  timestamp: string;
  tool: string;
  summary: string;
  ok: boolean;
  output: string;
}

export type ActivityPhase =
  | "idle"
  | "thinking"
  | "awaiting_approval"
  | "running"
  | "speaking";

export type ActivityCategory =
  | "shell"
  | "process"
  | "file"
  | "desktop"
  | "clipboard"
  | "office"
  | "workspace"
  | "search"
  | "ui";

export type ActivityStatus =
  | "queued"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface ExecutionActivityItem {
  id: string;
  callId?: string;
  tool: string;
  category: ActivityCategory;
  status: ActivityStatus;
  summary: string;
  commandOrArgs: string;
  target?: string;
  startedAt: number;
  startedTime: string;
  endedAt?: number;
  durationMs?: number;
  output?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}

export interface WindowsProcessInfo {
  Id: number;
  ProcessName: string;
  MainWindowTitle?: string;
  MemoryMB: number;
  CpuSec?: number;
}

export interface WindowsSystemSnapshot {
  hostname: string;
  platform: string;
  release: string;
  arch: string;
  cpus: number;
  totalMemMB: number;
  freeMemMB: number;
  uptimeMinutes: number;
  isElevated: boolean;
  processes: WindowsProcessInfo[];
}

export interface TaskStepItem {
  id: string;
  title: string;
  status: "pending" | "done" | "skipped";
}

export interface TaskPlan {
  id: string;
  title: string;
  paused: boolean;
  steps: TaskStepItem[];
}

export interface SavedMacro {
  id: string;
  name: string;
  prompt: string;
  profileId: WorkflowProfileId;
  createdAt: string;
}

export interface ScheduledRoutine {
  id: string;
  name: string;
  time: string; // HH:MM 24h local time
  days: number[]; // 0=Sun .. 6=Sat
  prompt: string;
  kind: "briefing" | "prompt";
  notify: boolean;
  enabled: boolean;
  lastRunDate?: string; // YYYY-MM-DD
}

export interface FileBackupEntry {
  id: string;
  originalPath: string;
  backupPath: string;
  operation: string;
  sizeBytes: number;
  createdAt: string;
}

export interface UiElementInfo {
  name: string;
  controlType: string;
  automationId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MemoryEntry {
  id: string;
  category: "fact" | "contact" | "preference" | "project";
  key: string;
  value: string;
  updatedAt: string;
}

export interface VoiceMacroStep {
  id: string;
  kind: "prompt" | "offline" | "hotkey";
  value: string;
}

export interface VoiceMacro {
  id: string;
  name: string;
  triggerPhrase: string;
  steps: VoiceMacroStep[];
  createdAt: string;
}

export interface AppContextRule {
  id: string;
  appMatch: string; // process name or window title substring
  profileId: WorkflowProfileId;
  instructionNote: string;
  enabled: boolean;
}

export interface ClipboardHistoryItem {
  id: string;
  text: string;
  copiedAt: string;
}

export interface PermissionRule {
  id: string;
  kind: "app" | "folder";
  pattern: string;
  mode: "allow" | "block";
  enabled: boolean;
}

export interface SystemHealthSnapshot {
  cpuPercent: number;
  ramUsedPercent: number;
  totalMemMB: number;
  freeMemMB: number;
  diskFreeGB: number | null;
  diskTotalGB: number | null;
  driveLabel?: string;
  sampledAt: string;
}

export interface WorkspaceAccountHint {
  email: string;
  label?: string;
  addedAt: string;
}

export interface GmailAttachmentInfo {
  filename: string;
  mimeType: string;
  attachmentId: string;
  size: number;
}

export interface GmailFullMessage {
  id: string;
  threadId: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  bodyText: string;
  attachments: GmailAttachmentInfo[];
}

export interface FreeBusySlot {
  start: string;
  end: string;
  durationMinutes: number;
}

export interface PendingFileDiff {
  id: string;
  callId: string;
  filePath: string;
  beforeContent: string;
  afterContent: string;
  reason: string;
  godArgs: Record<string, unknown>;
}

export interface OfficeContextSnapshot {
  word: {
    document: string;
    path: string;
    selection: string;
    trackRevisions: boolean;
  } | null;
  excel: {
    workbook: string;
    path: string;
    sheet: string;
    selectedAddress: string;
    selectedPreview: string[][];
  } | null;
  powerpoint: {
    presentation: string;
    path: string;
    slideCount: number;
    activeSlide: number;
  } | null;
  explorerSelection: string[];
}

export interface FileEngineActionPayload {
  operation:
    | "detectTools"
    | "inspect"
    | "docxFindReplace"
    | "listArchive"
    | "extractArchive"
    | "createArchive"
    | "convertFile"
    | "organizeFolder";
  path?: string;
  destination?: string;
  toFormat?: string;
  find?: string;
  replace?: string;
  dryRun?: boolean;
}

export interface FileEngineResponse {
  ok: boolean;
  message?: string;
  isDirectory?: boolean;
  path?: string;
  name?: string;
  ext?: string;
  category?: string;
  sizeBytes?: number;
  modifiedAt?: string;
  preview?: string;
  truncated?: boolean;
  validation?: { valid: boolean; summary: string } | null;
  entries?: Array<string | { name: string; isDirectory: boolean; ext: string }>;
  tools?: {
    pandoc: boolean;
    ffmpeg: boolean;
    pdftotext: boolean;
    libreOffice: boolean;
  };
  plan?: Array<{ file: string; category: string; from: string; to: string }>;
  dryRun?: boolean;
}

export type CrtPhosphorTheme = "matrix" | "amber" | "bone";
export type OverlayCorner = "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface PerAppPermissionProfile {
  id: string;
  appMatch: string;
  mode: "trusted" | "confirm_all" | "readonly";
  enabled: boolean;
}

export interface ControlPermissions {
  allowMouseKeyboard: boolean;
  allowShellCommands: boolean;
  allowFileAccess: boolean;
  allowProcessControl: boolean;
  allowClipboardSync: boolean;
  allowUiAutomation: boolean;
  allowOfficeControl: boolean;
  allowSystemPower: boolean;
  allowWorkspaceControl: boolean;
  allowWebSearch: boolean;
  allowDirectAutonomousInput: boolean;
}

export interface OverlaySettings {
  alwaysOnTop: boolean;
  opacity: number; // 0.15 - 1.0
  backdropBlur: number; // 0 - 32 px
  matrixDensity: number; // 0.25 - 1.8
  matrixGlow: number; // 0 - 1.8
  phosphorTheme: CrtPhosphorTheme;
  audioReactiveRain: boolean;
  soundEffectsEnabled: boolean;
  autoCollapseIdle: boolean;
  snapCorner: OverlayCorner;
  toggleActivityShortcut: string;
  acrylicTint: "obsidian" | "slate" | "graphite";
  clickThrough: boolean;
  compactMode: boolean;
  voiceName: "Zephyr" | "Puck" | "Charon" | "Kore" | "Fenrir";
  pushToTalk: boolean;
  autoStartMic: boolean;
  includeSystemAudio: boolean;
  autoSendScreenFrames: boolean;
  captureMode: ScreenCaptureMode;
  desktopNotifications: boolean;
  frameIntervalMs: number;
  activeProfile: WorkflowProfileId;
  skydiveMode: SkydiveMode;
  godAutonomy: GodAutonomyLevel;
  pacing: SkydivePacing;
  modelSpeed?: SkydiveModelSpeed;
  adaptiveFrameCapture?: boolean;
  ghostTargetPreview?: boolean;
  requireActionApproval: boolean;
  autoTakeoverOnInput: boolean;
  wakeWordEnabled: boolean;
  wakeWord: string;
  appContextAutoSwitch: boolean;
  offlineCommandsEnabled: boolean;
  diffPreviewBeforeWrite: boolean;
  healthWatchdogEnabled: boolean;
  healthCpuThreshold: number;
  healthRamThreshold: number;
  healthDiskMinGB: number;
  quickPaletteShortcut: string;
  aiCursorEnabled?: boolean;
  aiCursorStyle?: AiCursorStyle;
  aiCursorAccent?: AiCursorAccent;
  controlPermissions: ControlPermissions;
  perAppProfiles: PerAppPermissionProfile[];
  customRules: CustomRule[];
  systemInstruction: string;
}

export interface SearchSource {
  url: string;
  title?: string;
}

export interface TranscriptItem {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  timestamp: string;
  hasScreenContext?: boolean;
  imagePreviewUrl?: string;
  sources?: SearchSource[];
}

export interface DesktopSourceItem {
  id: string;
  name: string;
  displayId?: string;
  thumbnailDataUrl: string;
  isScreen: boolean;
}

export interface DesktopActionPayload {
  actionType: DesktopActionType;
  x?: number;
  y?: number;
  endX?: number;
  endY?: number;
  scrollDelta?: number;
  horizontal?: boolean;
  clickModifiers?: string[];
  typingMode?: "auto" | "unicode" | "clipboard";
  inputProfile?: "fast" | "balanced" | "compatible";
  fallbackTargetName?: string;
  textOrKeys?: string;
  smooth?: boolean;
  displayId?: string;
}

export interface SkydiveDesktopBridge {
  getRuntime: () => Promise<{
    isElectron: boolean;
    platform: string;
    arch: string;
    electronVersion: string;
    openAtLogin?: boolean;
    isElevated?: boolean;
    serverUrl?: string;
    hasApiKey?: boolean;
  }>;
  relaunchAsAdmin: () => Promise<boolean>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  setOpacity: (opacity: number) => Promise<number>;
  setClickThrough: (enabled: boolean) => Promise<boolean>;
  setCompactMode: (compact: boolean) => Promise<void>;
  setLaunchOnStartup: (enabled: boolean) => Promise<boolean>;
  executeDesktopAction: (
    payload: DesktopActionPayload
  ) => Promise<{ ok: boolean; message: string }>;
  executeGodAction: (payload: {
    toolName: GodToolName;
    args: Record<string, unknown>;
  }) => Promise<{
    ok: boolean;
    message: string;
    stdout?: string;
    stderr?: string;
    exitCode?: number;
    processes?: WindowsProcessInfo[];
    elements?: UiElementInfo[];
  }>;
  getSystemSnapshot: () => Promise<WindowsSystemSnapshot>;
  readClipboardText: () => Promise<string>;
  writeClipboardText: (text: string) => Promise<boolean>;
  showNotification?: (title: string, body: string) => Promise<boolean>;
  listFileBackups?: () => Promise<FileBackupEntry[]>;
  restoreFileBackup?: (backupId: string) => Promise<{ ok: boolean; message: string }>;
  getAuditLog?: () => Promise<GodActionLogEntry[]>;
  appendAuditLog?: (entry: GodActionLogEntry) => Promise<boolean>;
  clearAuditLog?: () => Promise<boolean>;
  checkForUpdates?: () => Promise<{ ok: boolean; message: string; version?: string; updateAvailable?: boolean }>;
  downloadUpdate?: () => Promise<{ ok: boolean; message: string }>;
  installUpdate?: () => Promise<{ ok: boolean; message: string }>;
  getForegroundWindowInfo?: () => Promise<{
    ok: boolean;
    title: string;
    processName: string;
    pid?: number;
  }>;
  ocrActiveWindow?: () => Promise<{
    ok: boolean;
    engine?: string;
    text: string;
    windowTitle?: string;
    message?: string;
  }>;
  outlookAction?: (payload: {
    operation: "listInbox" | "listCalendar" | "draftEmail" | "sendEmail";
    to?: string;
    subject?: string;
    body?: string;
    maxResults?: number;
  }) => Promise<{ ok: boolean; message: string; items?: Array<Record<string, unknown>> }>;
  officeAction?: (payload: {
    target: "context" | "word" | "excel" | "powerpoint";
    op: string;
    args?: Record<string, unknown>;
    timeoutMs?: number;
  }) => Promise<Record<string, unknown> & { ok: boolean; message?: string }>;
  fileEngineAction?: (payload: FileEngineActionPayload) => Promise<FileEngineResponse>;
  getSystemHealth?: () => Promise<SystemHealthSnapshot>;
  readFileText?: (filePath: string) => Promise<{ ok: boolean; exists: boolean; content: string; truncated?: boolean; message?: string }>;
  getClipboardHistory?: () => Promise<ClipboardHistoryItem[]>;
  clearClipboardHistory?: () => Promise<boolean>;
  setPermissionRules?: (rules: PermissionRule[]) => Promise<boolean>;
  setControlPermissions?: (perms: ControlPermissions) => Promise<boolean>;
  setTakeoverMonitor: (enabled: boolean) => Promise<boolean>;
  releaseAllInputs?: () => Promise<{ ok: boolean; message: string }>;
  getInputDiagnostics?: () => Promise<InputDiagnosticsSnapshot>;
  setInputConfig?: (patch: Partial<InputIntegrityConfig>) => Promise<InputIntegrityConfig>;
  setAiCursorConfig?: (cfg: {
    enabled: boolean;
    style: AiCursorStyle;
    accent: AiCursorAccent;
  }) => Promise<boolean>;
  setIgnoreMouseDynamic?: (ignore: boolean) => void;
  fitOverlayBounds?: (opts: {
    width: number;
    height: number;
    expanded?: boolean;
  }) => void;
  calibrateMouse?: (opts?: {
    gridPoints?: 5 | 9;
    autoApplyOffset?: boolean;
  }) => Promise<MouseCalibrationResult>;
  listInstalledApps?: (opts?: { forceRefresh?: boolean }) => Promise<{
    ok: boolean;
    isWindows: boolean;
    apps: Array<{
      id: string;
      name: string;
      category: string;
      launchTarget: string;
      running: boolean;
      installed?: boolean;
      processHint?: string;
      source: "catalog" | "startmenu";
    }>;
  }>;
  launchApp?: (opts: {
    target: string;
    args?: string;
    focusIfRunning?: boolean;
    forceNew?: boolean;
  }) => Promise<{ ok: boolean; method?: string; message: string }>;
  setDesktopAnnotations?: (annotations: ScreenAnnotation[]) => Promise<{ ok: boolean; count: number }>;
  setGhostTarget?: (ghost: {
    active: boolean;
    x?: number;
    y?: number;
    endX?: number;
    endY?: number;
    label?: string;
    actionType?: string;
    displayId?: string;
  } | null) => Promise<{ ok: boolean }>;
  clearDesktopOverlay?: () => Promise<{ ok: boolean }>;
  onAiCursorEvent?: (callback: (event: AiCursorEvent) => void) => () => void;
  registerShortcuts: (
    shortcutMap: Record<string, string>
  ) => Promise<{ ok: boolean; failed: Array<{ actionId: string; combo: string }> }>;
  setPreferredSource: (sourceId: string | null) => Promise<string | null>;
  setCaptureLoopbackDisabled?: (disabled: boolean) => Promise<boolean>;
  getDesktopSources: (opts?: { includeThumbnails?: boolean }) => Promise<DesktopSourceItem[]>;
  captureScreenFrame?: (sourceId?: string) => Promise<{
    ok: boolean;
    dataUrl?: string;
    width?: number;
    height?: number;
    displayId?: string;
    message?: string;
  }>;
  windowControl: (action: "minimize" | "hide" | "maximize" | "close") => Promise<void>;
  onShortcutTriggered: (
    callback: (actionId: ShortcutActionId | "unlockClickThrough") => void
  ) => () => void;
  onPhysicalTakeover: (callback: () => void) => () => void;
  onQuickPaletteToggle?: (callback: () => void) => () => void;
  onWindowStateSync?: (
    callback: (statePatch: {
      alwaysOnTop?: boolean;
      opacity?: number;
      clickThrough?: boolean;
    }) => void
  ) => () => void;
}

declare global {
  interface Window {
    skydiveDesktop?: SkydiveDesktopBridge;
  }
}
