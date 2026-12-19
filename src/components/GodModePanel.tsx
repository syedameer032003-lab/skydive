import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Camera,
  FolderOpen,
  Lock,
  Maximize2,
  Minimize2,
  OctagonAlert,
  Play,
  RefreshCw,
  Shield,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  SquareTerminal,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { InputIntegrityPanel } from "./InputIntegrityPanel";
import type {
  FileBackupEntry,
  GodActionLogEntry,
  GodToolName,
  OverlaySettings,
  UiElementInfo,
  WindowsSystemSnapshot,
} from "../types/skydive";

interface GodModePanelProps {
  settings: OverlaySettings;
  isElectron: boolean;
  isElevated: boolean;
  actionLog: GodActionLogEntry[];
  onUpdateSettings: (patch: Partial<OverlaySettings>) => void;
  onRunGodTool: (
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
  onClearLog: () => void;
  onEmergencyHalt: () => void;
  onRelaunchAsAdmin: () => void;
  onPreviewCursor: () => void;
}

const QUICK_PS_COMMANDS = [
  {
    label: "Disk Space",
    cmd: "Get-PSDrive -PSProvider FileSystem | Select-Object Name,@{N='UsedGB';E={[math]::Round($_.Used/1GB,1)}},@{N='FreeGB';E={[math]::Round($_.Free/1GB,1)}} | Format-Table -AutoSize",
  },
  {
    label: "Listening Ports",
    cmd: "Get-NetTCPConnection -State Listen | Select-Object -First 15 LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize",
  },
  {
    label: "System Summary",
    cmd: "Get-ComputerInfo | Select-Object CsName,WindowsProductName,OsVersion,CsNumberOfLogicalProcessors | Format-List",
  },
  {
    label: "Startup Apps",
    cmd: "Get-CimInstance Win32_StartupCommand | Select-Object -First 15 Name,Location | Format-Table -AutoSize",
  },
];

export function GodModePanel({
  settings,
  isElectron,
  isElevated,
  actionLog,
  onUpdateSettings,
  onRunGodTool,
  onClearLog,
  onEmergencyHalt,
  onRelaunchAsAdmin,
  onPreviewCursor,
}: GodModePanelProps) {
  const [snapshot, setSnapshot] = useState<WindowsSystemSnapshot | null>(null);
  const [loadingSnap, setLoadingSnap] = useState(false);
  const [procFilter, setProcFilter] = useState("");
  const [shellKind, setShellKind] = useState<"powershell" | "cmd">("powershell");
  const [shellCommand, setShellCommand] = useState("");
  const [shellRunning, setShellRunning] = useState(false);
  const [shellOutput, setShellOutput] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [uiElements, setUiElements] = useState<UiElementInfo[]>([]);
  const [uiFilter, setUiFilter] = useState("");
  const [backups, setBackups] = useState<FileBackupEntry[]>([]);
  const [confirmRestore, setConfirmRestore] = useState<FileBackupEntry | null>(null);
  const [godView, setGodView] = useState<"deck" | "input">("deck");

  const refreshSnapshot = useCallback(async () => {
    if (!window.skydiveDesktop?.getSystemSnapshot) return;
    setLoadingSnap(true);
    try {
      const snap = await window.skydiveDesktop.getSystemSnapshot();
      setSnapshot(snap);
    } finally {
      setLoadingSnap(false);
    }
  }, []);

  const refreshBackups = useCallback(async () => {
    if (!window.skydiveDesktop?.listFileBackups) return;
    try {
      const list = await window.skydiveDesktop.listFileBackups();
      setBackups(Array.isArray(list) ? list : []);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (isElectron) {
      void refreshSnapshot();
      void refreshBackups();
    }
  }, [isElectron, refreshBackups, refreshSnapshot]);

  const handleScanUiElements = async () => {
    const res = await onRunGodTool(
      "uiAutomation",
      { operation: "findElements", name: uiFilter.trim() },
      `Scan active window UI elements${uiFilter.trim() ? ` (${uiFilter.trim()})` : ""}`
    );
    setStatusFeedback(res.message);
    if (Array.isArray(res.elements)) {
      setUiElements(res.elements);
    }
  };

  const handleRestoreConfirmed = async () => {
    if (!confirmRestore || !window.skydiveDesktop?.restoreFileBackup) return;
    const res = await window.skydiveDesktop.restoreFileBackup(confirmRestore.id);
    setStatusFeedback(res.message);
    setConfirmRestore(null);
    void refreshBackups();
  };

  const triggerTool = async (
    toolName: GodToolName,
    args: Record<string, unknown>,
    summary: string
  ) => {
    const res = await onRunGodTool(toolName, args, summary);
    setStatusFeedback(res.message);
    if (toolName === "manageProcess" && args.operation === "kill") {
      void refreshSnapshot();
    }
  };

  const handleRunShell = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = shellCommand.trim();
    if (!cmd || shellRunning) return;
    setShellRunning(true);
    try {
      const res = await onRunGodTool(
        "runShell",
        { command: cmd, shell: shellKind, reason: "Manual God Mode console command" },
        `${shellKind}: ${cmd}`
      );
      setShellOutput(res.message);
      setStatusFeedback(res.ok ? "Command completed." : "Command returned an error.");
    } finally {
      setShellRunning(false);
    }
  };

  const filteredProcesses = useMemo(() => {
    const list = snapshot?.processes ?? [];
    const q = procFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.ProcessName.toLowerCase().includes(q) ||
        String(p.Id).includes(q) ||
        (p.MainWindowTitle || "").toLowerCase().includes(q)
    );
  }, [procFilter, snapshot]);

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            God Mode Command Deck
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="text-amber-300 font-medium">
              God Mode Active
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {isElectron
                ? isElevated
                  ? "Windows Administrator Privilege"
                  : "Standard User Privilege"
                : "Browser Preview (Admin OS controls unlock in Windows .exe)"}
            </span>
            {snapshot && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {snapshot.hostname} · {snapshot.freeMemMB} / {snapshot.totalMemMB} MB free RAM
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isElectron && !isElevated && (
            <button
              type="button"
              onClick={onRelaunchAsAdmin}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Shield className="w-3.5 h-3.5" />
              Elevate as Admin
            </button>
          )}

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
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              settings.godAutonomy === "full_auto"
                ? "bg-amber-400 border-amber-300 text-slate-950 font-semibold hover:bg-amber-300"
                : "bg-[#131924] border-white/10 text-slate-300 hover:bg-white/10"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            {settings.godAutonomy === "full_auto"
              ? "Autonomy: Full Auto"
              : "Autonomy: Confirm Destructive"}
          </button>

          <button
            type="button"
            onClick={onEmergencyHalt}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30 transition-colors whitespace-nowrap shrink-0"
          >
            <OctagonAlert className="w-3.5 h-3.5" />
            Halt (Esc × 2)
          </button>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex items-center gap-1 border-b border-white/10 text-xs font-medium">
        <button
          type="button"
          onClick={() => setGodView("deck")}
          className={`px-3.5 py-2 border-b-2 transition-colors ${
            godView === "deck"
              ? "text-amber-300 border-amber-400"
              : "text-slate-400 border-transparent hover:text-slate-200"
          }`}
        >
          Command Deck
        </button>
        <button
          type="button"
          onClick={() => setGodView("input")}
          className={`px-3.5 py-2 border-b-2 transition-colors ${
            godView === "input"
              ? "text-emerald-300 border-emerald-400"
              : "text-slate-400 border-transparent hover:text-slate-200"
          }`}
        >
          Input Integrity &amp; Calibration
        </button>
      </div>

      {godView === "input" ? (
        <InputIntegrityPanel
          isElectron={isElectron}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onPreviewCursor={onPreviewCursor}
        />
      ) : (
        <>

      {statusFeedback && (
        <div className="rounded-lg border border-white/10 bg-[#131924] px-4 py-2.5 text-xs text-slate-200 flex items-center justify-between gap-4">
          <span className="truncate font-mono">{statusFeedback}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-slate-400 hover:text-slate-200 text-xs shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Windows Quick Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Windows Admin Launchers
            </h2>
            <SlidersHorizontal className="w-4 h-4 text-amber-400" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "systemControl",
                  { action: "openGodModeFolder" },
                  "Open Windows Master Control Panel"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-amber-400/50 text-left whitespace-nowrap truncate"
            >
              Master GodMode Panel
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "systemControl",
                  { action: "openTaskManager" },
                  "Open Task Manager"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 text-left whitespace-nowrap truncate"
            >
              Task Manager
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "systemControl",
                  { action: "openDeviceManager" },
                  "Open Device Manager"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 text-left whitespace-nowrap truncate"
            >
              Device Manager
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "systemControl",
                  { action: "openSystemSettings" },
                  "Open Windows Settings"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 text-left whitespace-nowrap truncate"
            >
              Windows Settings
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "systemControl",
                  { action: "captureScreenToFile" },
                  "Capture Desktop PNG & Clipboard"
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap truncate"
            >
              <Camera className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Save Screenshot
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "fileSystemOp",
                  { operation: "reveal", path: "%DESKTOP%" },
                  "Open Desktop Folder"
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap truncate"
            >
              <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Open Desktop
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Hardware Audio &amp; Security
            </h2>
            <Volume2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "volumeMute" }, "Toggle Volume Mute")
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              <VolumeX className="w-3.5 h-3.5" />
              Mute
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "volumeDown" }, "Volume Down")
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              Vol -
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "volumeUp" }, "Volume Up")
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              Vol +
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "mediaPrev" }, "Previous Track")
              }
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50"
              aria-label="Previous track"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "mediaPlayPause" }, "Play or Pause Media")
              }
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50"
              aria-label="Play or pause media"
            >
              <Play className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool("systemControl", { action: "mediaNext" }, "Next Track")
              }
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50"
              aria-label="Next track"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              void triggerTool("systemControl", { action: "lockWorkstation" }, "Lock Windows Workstation")
            }
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25 transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Windows PC
          </button>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Active Window Tiling
            </h2>
            <Maximize2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "manageProcess",
                  { operation: "windowState", windowMode: "left" },
                  "Snap Active Window Left"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              Snap Left Half
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "manageProcess",
                  { operation: "windowState", windowMode: "right" },
                  "Snap Active Window Right"
                )
              }
              className="px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              Snap Right Half
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "manageProcess",
                  { operation: "windowState", windowMode: "maximize" },
                  "Maximize Active Window"
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Maximize
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "manageProcess",
                  { operation: "windowState", windowMode: "minimize" },
                  "Minimize Active Window"
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Minimize
            </button>
            <button
              type="button"
              onClick={() =>
                void triggerTool(
                  "manageProcess",
                  { operation: "windowState", windowMode: "center" },
                  "Center Active Window"
                )
              }
              className="col-span-2 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:border-emerald-400/50 whitespace-nowrap"
            >
              Center Active Window (75%)
            </button>
          </div>
        </section>
      </div>

      {/* Elevated Shell Console + Process Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SquareTerminal className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Admin Shell Runner
              </h2>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0F17] border border-white/10">
              {(["powershell", "cmd"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setShellKind(kind)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors uppercase ${
                    shellKind === kind
                      ? "bg-emerald-500 text-[#021409]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {kind}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleRunShell} className="flex items-center gap-2">
            <input
              type="text"
              value={shellCommand}
              onChange={(e) => setShellCommand(e.target.value)}
              placeholder={
                shellKind === "powershell"
                  ? "Enter PowerShell command (e.g. Get-Service | Where Status -eq Running)..."
                  : "Enter CMD command..."
              }
              className="flex-1 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={!shellCommand.trim() || shellRunning}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              {shellRunning ? "Running..." : "Execute"}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PS_COMMANDS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setShellKind("powershell");
                  setShellCommand(preset.cmd);
                }}
                className="px-2.5 py-1 rounded-md bg-[#0B0F17] border border-white/10 text-[11px] text-slate-300 hover:border-emerald-400/50 transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-[180px] max-h-64 overflow-auto rounded-lg bg-[#0B0F17] border border-white/10 p-3 text-xs font-mono text-slate-300 whitespace-pre-wrap">
            {shellOutput
              ? shellOutput
              : isElectron
              ? "Ready. Voice commands in God Mode or manual commands entered above execute directly on Windows."
              : "Install Skydive Desktop (.exe) to execute real PowerShell and CMD commands on your Windows PC."}
          </div>
        </section>

        {/* Live Windows Process Manager */}
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Windows Process Control
            </h2>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={procFilter}
                onChange={(e) => setProcFilter(e.target.value)}
                placeholder="Filter processes..."
                className="w-40 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
              {isElectron && (
                <button
                  type="button"
                  onClick={() => void refreshSnapshot()}
                  disabled={loadingSnap}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  {loadingSnap ? "Refreshing..." : "Refresh"}
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-[220px] max-h-72 overflow-y-auto rounded-lg border border-white/10 bg-[#0B0F17]">
            {!isElectron ? (
              <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                <p className="text-slate-200 font-medium">
                  Live Windows Process Table activates inside the Electron Desktop app.
                </p>
                <p>
                  When installed on Windows with Admin rights, Skydive can inspect, focus, snap, and terminate processes on command.
                </p>
              </div>
            ) : filteredProcesses.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {loadingSnap ? "Loading Windows processes..." : "No matching processes found."}
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="border-b border-white/10 text-[11px] text-slate-400 sticky top-0 bg-[#0B0F17]">
                  <tr>
                    <th className="py-2 px-3 font-medium">PID</th>
                    <th className="py-2 px-3 font-medium">Process</th>
                    <th className="py-2 px-3 font-medium text-right">RAM</th>
                    <th className="py-2 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredProcesses.map((proc) => (
                    <tr key={proc.Id} className="hover:bg-white/[0.03]">
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-400">
                        {proc.Id}
                      </td>
                      <td className="py-2 px-3 max-w-[180px] truncate">
                        <div className="text-slate-200 font-medium truncate">
                          {proc.ProcessName}
                        </div>
                        {proc.MainWindowTitle && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {proc.MainWindowTitle}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-300">
                        {proc.MemoryMB} MB
                      </td>
                      <td className="py-2 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {proc.MainWindowTitle && (
                            <button
                              type="button"
                              onClick={() =>
                                void triggerTool(
                                  "manageProcess",
                                  { operation: "focus", target: proc.MainWindowTitle },
                                  `Focus ${proc.ProcessName}`
                                )
                              }
                              className="px-2 py-0.5 rounded bg-white/10 text-[11px] text-slate-200 hover:bg-emerald-500 hover:text-[#021409]"
                            >
                              Focus
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void triggerTool(
                                "manageProcess",
                                { operation: "kill", target: String(proc.Id) },
                                `Terminate ${proc.ProcessName} (${proc.Id})`
                              )
                            }
                            className="px-2 py-0.5 rounded bg-rose-500/15 text-[11px] text-rose-300 hover:bg-rose-500 hover:text-slate-950"
                          >
                            End
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* UI Automation Targeting & File Backup Rollback */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Windows UI Automation Targeting
              </h2>
              <p className="text-[11px] text-slate-400">
                Target buttons and inputs in the foreground window by accessible name instead of raw coordinates.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={uiFilter}
                onChange={(e) => setUiFilter(e.target.value)}
                placeholder="Filter name..."
                className="w-32 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleScanUiElements()}
                className="px-3 py-1 rounded-lg text-xs font-medium bg-emerald-500 text-[#021409] hover:bg-emerald-400"
              >
                Scan Active App
              </button>
            </div>
          </div>
          {uiElements.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              {isElectron
                ? "Click Scan Active App to list clickable controls by name."
                : "Available in Windows Desktop (.exe) via UIAutomationClient."}
            </p>
          ) : (
            <div className="divide-y divide-white/10 max-h-48 overflow-y-auto">
              {uiElements.map((el, idx) => (
                <div key={`${el.name}-${idx}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] text-emerald-400 mr-2">{el.controlType}</span>
                    <span className="text-slate-200 truncate">{el.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void triggerTool(
                        "uiAutomation",
                        { operation: "invokeByName", name: el.name, controlType: el.controlType },
                        `Invoke "${el.name}"`
                      )
                    }
                    className="px-2 py-0.5 rounded bg-white/10 text-[11px] text-slate-200 hover:bg-emerald-500 hover:text-[#021409] shrink-0"
                  >
                    Click
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                File Backup &amp; Rollback ({backups.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Skydive automatically snapshots files before overwriting or deleting them.
              </p>
            </div>
            {isElectron && (
              <button
                type="button"
                onClick={() => void refreshBackups()}
                className="px-2.5 py-1 rounded-lg text-xs bg-white/10 text-slate-200 hover:bg-white/15"
              >
                Refresh
              </button>
            )}
          </div>
          {backups.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              {isElectron
                ? "No backups recorded yet. Backups appear here automatically after file edits."
                : "Automatic file rollback activates in the Windows Desktop (.exe)."}
            </p>
          ) : (
            <div className="divide-y divide-white/10 max-h-48 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-slate-200 truncate">{b.originalPath}</div>
                    <div className="text-[10px] text-slate-500">
                      {b.operation} · {Math.round(b.sizeBytes / 1024)} KB · {new Date(b.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(b)}
                    className="px-2.5 py-1 rounded bg-amber-400/20 border border-amber-400/40 text-[11px] text-amber-200 hover:bg-amber-400 hover:text-slate-950 shrink-0"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Unified God Mode Audit Log */}
      <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Persistent Execution Audit Trail ({actionLog.length})
          </h2>
          <button
            type="button"
            onClick={onClearLog}
            disabled={actionLog.length === 0}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Log
          </button>
        </div>
        {actionLog.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            No God Mode actions executed yet. Speak a command in the overlay or run a PowerShell action above.
          </p>
        ) : (
          <div className="divide-y divide-white/10 max-h-56 overflow-y-auto">
            {actionLog.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className={entry.ok ? "text-emerald-400 font-medium" : "text-rose-400 font-medium"}>
                      {entry.ok ? "Executed" : "Blocked / Failed"}
                    </span>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="font-mono text-slate-300">{entry.tool}</span>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-slate-200 truncate">{entry.summary}</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 line-clamp-2 whitespace-pre-wrap">
                    {entry.output}
                  </p>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                  {entry.timestamp}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {confirmRestore && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-xl border border-white/15 bg-[#131924] p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">Restore file from backup?</h3>
            <p className="text-xs font-mono text-slate-300 bg-[#0B0F17] border border-white/10 rounded-lg p-3 break-all">
              {confirmRestore.originalPath}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleRestoreConfirmed()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
              >
                Restore File
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
