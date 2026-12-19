import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppWindow,
  Brain,
  Clipboard,
  Copy,
  ExternalLink,
  LayoutGrid,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
  Trash2,
  Workflow,
} from "lucide-react";
import type {
  AppContextRule,
  ClipboardHistoryItem,
  GodToolName,
  MemoryEntry,
  PermissionRule,
  VoiceMacro,
  VoiceMacroStep,
  WorkflowProfileId,
} from "../types/skydive";

interface AutomationHubPanelProps {
  memories: MemoryEntry[];
  onAddMemory: (entry: Omit<MemoryEntry, "id" | "updatedAt">) => void;
  onDeleteMemory: (id: string) => void;
  voiceMacros: VoiceMacro[];
  onAddVoiceMacro: (macro: Omit<VoiceMacro, "id" | "createdAt">) => void;
  onDeleteVoiceMacro: (id: string) => void;
  onRunVoiceMacro: (macro: VoiceMacro) => void;
  appContextRules: AppContextRule[];
  onAddAppContextRule: (rule: Omit<AppContextRule, "id">) => void;
  onToggleAppContextRule: (id: string) => void;
  onDeleteAppContextRule: (id: string) => void;
  activeForegroundApp?: { title: string; processName: string } | null;
  permissionRules: PermissionRule[];
  onAddPermissionRule: (rule: Omit<PermissionRule, "id">) => void;
  onTogglePermissionRule: (id: string) => void;
  onDeletePermissionRule: (id: string) => void;
  clipboardHistory: ClipboardHistoryItem[];
  onCopyClipboardItem: (text: string) => void;
  onClearClipboardHistory: () => void;
  onRefreshClipboardHistory: () => void;
  requestedSubTab?: HubSubTab;
  requestNonce?: number;
}

export type HubSubTab = "apps" | "memory" | "macros" | "context" | "permissions" | "clipboard";

interface InstalledAppEntry {
  id: string;
  name: string;
  category: string;
  launchTarget: string;
  running: boolean;
  installed?: boolean;
  processHint?: string;
  source: "catalog" | "startmenu";
}

const APP_CATEGORIES = [
  "All",
  "Running",
  "Browsers",
  "Productivity",
  "Dev",
  "Communication",
  "Media",
  "System",
  "Installed",
];

export const AutomationHubPanel: React.FC<AutomationHubPanelProps> = ({
  memories,
  onAddMemory,
  onDeleteMemory,
  voiceMacros,
  onAddVoiceMacro,
  onDeleteVoiceMacro,
  onRunVoiceMacro,
  appContextRules,
  onAddAppContextRule,
  onToggleAppContextRule,
  onDeleteAppContextRule,
  activeForegroundApp,
  permissionRules,
  onAddPermissionRule,
  onTogglePermissionRule,
  onDeletePermissionRule,
  clipboardHistory,
  onCopyClipboardItem,
  onClearClipboardHistory,
  onRefreshClipboardHistory,
  requestedSubTab,
  requestNonce,
}) => {
  const [subTab, setSubTab] = useState<HubSubTab>(requestedSubTab || "apps");

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab, requestNonce]);

  // Installed apps launcher state
  const [apps, setApps] = useState<InstalledAppEntry[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appsQuery, setAppsQuery] = useState("");
  const [appsCategory, setAppsCategory] = useState("All");
  const [appsStatus, setAppsStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [bridgeAvailable, setBridgeAvailable] = useState(true);

  const loadApps = useCallback(async (forceRefresh = false) => {
    const bridge = window.skydiveDesktop;
    if (!bridge?.listInstalledApps) {
      setBridgeAvailable(false);
      setApps([]);
      return;
    }
    setBridgeAvailable(true);
    setAppsLoading(true);
    try {
      const res = await bridge.listInstalledApps({ forceRefresh });
      if (res.ok && Array.isArray(res.apps)) {
        setApps(res.apps);
      } else {
        setAppsStatus({ ok: false, text: "Could not scan installed Windows apps." });
      }
    } catch (err) {
      setAppsStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to load installed apps.",
      });
    } finally {
      setAppsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === "apps") {
      void loadApps(false);
    }
  }, [subTab, loadApps]);

  const handleLaunchApp = async (
    target: string,
    id: string,
    forceNew = false,
    appEntry?: InstalledAppEntry
  ) => {
    const bridge = window.skydiveDesktop;
    if (!bridge) {
      setAppsStatus({ ok: false, text: "Launching apps requires the Skydive Windows desktop app." });
      return;
    }
    setBusyAppId(id);
    setAppsStatus(null);
    try {
      if (!forceNew && appEntry?.running && appEntry.source === "startmenu") {
        const focusRes = await bridge.executeDesktopAction({
          actionType: "focusWindow",
          textOrKeys: appEntry.processHint || appEntry.name,
        });
        if (focusRes.ok) {
          setAppsStatus({ ok: true, text: focusRes.message || `Switched to ${appEntry.name}.` });
          return;
        }
      }
      const res = bridge.launchApp
        ? await bridge.launchApp({ target, focusIfRunning: !forceNew, forceNew })
        : await bridge.executeDesktopAction({ actionType: "launch", textOrKeys: target });
      setAppsStatus({ ok: res.ok, text: res.message || (res.ok ? `Opened ${target}.` : "Launch failed.") });
      if (res.ok) {
        setTimeout(() => void loadApps(true), 1200);
      }
    } catch (err) {
      setAppsStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Launch failed.",
      });
    } finally {
      setBusyAppId(null);
    }
  };

  const handleSnapApp = async (app: InstalledAppEntry, windowMode: "left" | "right" | "maximize") => {
    const bridge = window.skydiveDesktop;
    if (!bridge) return;
    setBusyAppId(`${app.id}:${windowMode}`);
    try {
      const res = await bridge.executeGodAction({
        toolName: "manageProcess" as GodToolName,
        args: {
          operation: "windowState",
          windowMode,
          target: app.processHint || app.name,
        },
      });
      setAppsStatus({ ok: res.ok, text: res.message || `Applied ${windowMode} to ${app.name}.` });
    } catch (err) {
      setAppsStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Window snap failed.",
      });
    } finally {
      setBusyAppId(null);
    }
  };

  const filteredApps = useMemo(() => {
    const q = appsQuery.trim().toLowerCase();
    return apps.filter((a) => {
      if (appsCategory === "Running" && !a.running) return false;
      if (appsCategory !== "All" && appsCategory !== "Running" && a.category !== appsCategory) {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.processHint || "").toLowerCase().includes(q)
      );
    });
  }, [apps, appsCategory, appsQuery]);

  // Memory form
  const [memCat, setMemCat] = useState<MemoryEntry["category"]>("fact");
  const [memKey, setMemKey] = useState("");
  const [memVal, setMemVal] = useState("");

  // Macro form
  const [macroName, setMacroName] = useState("");
  const [macroTrigger, setMacroTrigger] = useState("");
  const [macroStepsText, setMacroStepsText] = useState("");

  // Context rule form
  const [ctxMatch, setCtxMatch] = useState("");
  const [ctxProfile, setCtxProfile] = useState<WorkflowProfileId>("coding");
  const [ctxNote, setCtxNote] = useState("");

  // Permission rule form
  const [permKind, setPermKind] = useState<PermissionRule["kind"]>("folder");
  const [permPattern, setPermPattern] = useState("");
  const [permMode, setPermMode] = useState<PermissionRule["mode"]>("block");

  // Clipboard search
  const [clipSearch, setClipSearch] = useState("");

  const tabs: Array<{ id: HubSubTab; label: string; icon: React.ReactNode }> = [
    { id: "apps", label: "Apps", icon: <LayoutGrid className="h-3.5 w-3.5" /> },
    { id: "memory", label: "Memory", icon: <Brain className="h-3.5 w-3.5" /> },
    { id: "macros", label: "Voice Macros", icon: <Workflow className="h-3.5 w-3.5" /> },
    { id: "context", label: "App Modes", icon: <AppWindow className="h-3.5 w-3.5" /> },
    { id: "permissions", label: "Permissions", icon: <ShieldBan className="h-3.5 w-3.5" /> },
    { id: "clipboard", label: "Clipboard", icon: <Clipboard className="h-3.5 w-3.5" /> },
  ];

  const handleSaveMemory = () => {
    if (!memKey.trim() || !memVal.trim()) return;
    onAddMemory({ category: memCat, key: memKey.trim(), value: memVal.trim() });
    setMemKey("");
    setMemVal("");
  };

  const handleSaveMacro = () => {
    if (!macroName.trim() || !macroTrigger.trim() || !macroStepsText.trim()) return;
    const steps: VoiceMacroStep[] = macroStepsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, i) => {
        if (line.toLowerCase().startsWith("offline:")) {
          return { id: `st-${i}`, kind: "offline", value: line.slice(8).trim() };
        }
        if (line.toLowerCase().startsWith("hotkey:")) {
          return { id: `st-${i}`, kind: "hotkey", value: line.slice(7).trim() };
        }
        return { id: `st-${i}`, kind: "prompt", value: line };
      });
    if (steps.length === 0) return;
    onAddVoiceMacro({
      name: macroName.trim(),
      triggerPhrase: macroTrigger.trim().toLowerCase(),
      steps,
    });
    setMacroName("");
    setMacroTrigger("");
    setMacroStepsText("");
  };

  const filteredClips = clipboardHistory.filter((item) =>
    clipSearch.trim()
      ? item.text.toLowerCase().includes(clipSearch.trim().toLowerCase())
      : true
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === t.id
                ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "apps" && (
        <div className="space-y-3">
          <div className="text-xs text-zinc-400">
            Launch, switch to, or snap any installed Windows desktop or Microsoft Store app. Opening a running app focuses its existing window instead of spawning duplicates.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <input
                value={appsQuery}
                onChange={(e) => setAppsQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && appsQuery.trim()) {
                    void handleLaunchApp(appsQuery.trim(), "__custom__");
                  }
                }}
                placeholder="Search apps or enter app name / path / URL..."
                className="w-full rounded-lg border border-white/15 bg-[#031108] pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>
            {appsQuery.trim() && (
              <button
                type="button"
                disabled={busyAppId === "__custom__"}
                onClick={() => void handleLaunchApp(appsQuery.trim(), "__custom__")}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open
              </button>
            )}
            <button
              type="button"
              disabled={appsLoading}
              onClick={() => void loadApps(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${appsLoading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {APP_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setAppsCategory(cat)}
                className={`rounded-md border px-2 py-1 text-[11px] transition ${
                  appsCategory === cat
                    ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                    : "border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                }`}
              >
                {cat}
                {cat === "Running" && apps.some((a) => a.running)
                  ? ` (${apps.filter((a) => a.running).length})`
                  : ""}
              </button>
            ))}
          </div>

          {appsStatus && (
            <div
              className={`rounded-lg border px-3 py-1.5 text-[11px] ${
                appsStatus.ok
                  ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-400/35 bg-rose-500/10 text-rose-200"
              }`}
            >
              {appsStatus.text}
            </div>
          )}

          {!bridgeAvailable ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">
              Installed app discovery and smart launching require the Skydive Windows desktop app.
            </div>
          ) : appsLoading && apps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-400">
              Scanning installed Start Menu and desktop apps...
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">
              No matching apps found. Press Enter to try launching "{appsQuery.trim()}" directly.
            </div>
          ) : (
            <div className="max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
              {filteredApps.map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        app.running ? "bg-emerald-400" : "bg-zinc-600"
                      }`}
                      title={app.running ? "Running" : "Not running"}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-zinc-100">{app.name}</span>
                        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-300">
                          {app.category}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {app.running && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleSnapApp(app, "left")}
                          disabled={busyAppId === `${app.id}:left`}
                          className="rounded border border-white/15 bg-white/5 px-1.5 py-1 text-[10px] text-zinc-300 hover:bg-white/10 disabled:opacity-50"
                          title="Snap left"
                        >
                          L
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSnapApp(app, "right")}
                          disabled={busyAppId === `${app.id}:right`}
                          className="rounded border border-white/15 bg-white/5 px-1.5 py-1 text-[10px] text-zinc-300 hover:bg-white/10 disabled:opacity-50"
                          title="Snap right"
                        >
                          R
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSnapApp(app, "maximize")}
                          disabled={busyAppId === `${app.id}:maximize`}
                          className="rounded border border-white/15 bg-white/5 px-1.5 py-1 text-[10px] text-zinc-300 hover:bg-white/10 disabled:opacity-50"
                          title="Maximize"
                        >
                          Max
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busyAppId === app.id}
                      onClick={() => void handleLaunchApp(app.launchTarget, app.id, false, app)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                        app.running
                          ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25"
                          : "border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25"
                      }`}
                    >
                      <Play className="h-3 w-3" /> {app.running ? "Focus" : "Open"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === "memory" && (
        <div className="space-y-3">
          <div className="text-xs text-zinc-400">
            Facts, contacts, and preferences saved here are injected into Skydive automatically across restarts.
          </div>
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex gap-2">
              <select
                value={memCat}
                onChange={(e) => setMemCat(e.target.value as MemoryEntry["category"])}
                className="rounded-lg border border-white/15 bg-[#031108] px-2 py-1.5 text-xs text-zinc-100"
              >
                <option value="fact">Fact</option>
                <option value="contact">Contact</option>
                <option value="preference">Preference</option>
                <option value="project">Project</option>
              </select>
              <input
                value={memKey}
                onChange={(e) => setMemKey(e.target.value)}
                placeholder="Label (e.g. Boss Email, Tone)"
                className="flex-1 rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>
            <div className="flex gap-2">
              <input
                value={memVal}
                onChange={(e) => setMemVal(e.target.value)}
                placeholder="Value (e.g. Keep emails short and friendly)"
                className="flex-1 rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
              <button
                type="button"
                onClick={handleSaveMemory}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30"
              >
                <Plus className="h-3.5 w-3.5" /> Save
              </button>
            </div>
          </div>

          {memories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">
              No saved memory entries yet.
            </div>
          ) : (
            <div className="space-y-1.5">
              {memories.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-zinc-300">
                        {m.category}
                      </span>
                      <span className="font-semibold text-zinc-100 truncate">{m.key}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-400 break-words">{m.value}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(m.id)}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                    title="Delete memory"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === "macros" && (
        <div className="space-y-3">
          <div className="text-xs text-zinc-400">
            Chain multi-step workflows triggered by a spoken phrase or 1-click button. Prefix lines with{" "}
            <span className="font-mono text-zinc-200">offline:</span> or{" "}
            <span className="font-mono text-zinc-200">hotkey:</span> for instant local steps.
          </div>
          <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={macroName}
                onChange={(e) => setMacroName(e.target.value)}
                placeholder="Macro name (e.g. Morning Focus)"
                className="rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
              <input
                value={macroTrigger}
                onChange={(e) => setMacroTrigger(e.target.value)}
                placeholder='Voice phrase (e.g. "start morning routine")'
                className="rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>
            <textarea
              rows={3}
              value={macroStepsText}
              onChange={(e) => setMacroStepsText(e.target.value)}
              placeholder={"One step per line, e.g.\noffline: open vscode\noffline: mute\nSummarize my unread emails and today's calendar"}
              className="w-full rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500"
            />
            <button
              type="button"
              onClick={handleSaveMacro}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30"
            >
              <Plus className="h-3.5 w-3.5" /> Save Voice Macro
            </button>
          </div>

          <div className="space-y-2">
            {voiceMacros.map((macro) => (
              <div
                key={macro.id}
                className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-100 truncate">{macro.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      Trigger: <span className="font-mono text-zinc-300">"{macro.triggerPhrase}"</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunVoiceMacro(macro)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <Play className="h-3 w-3" /> Run
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteVoiceMacro(macro.id)}
                      className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <ol className="mt-2 space-y-0.5 pl-4 text-[11px] text-zinc-400 list-decimal">
                  {macro.steps.map((s) => (
                    <li key={s.id} className="font-mono">
                      <span className="text-zinc-500">[{s.kind}]</span> {s.value}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "context" && (
        <div className="space-y-3">
          {activeForegroundApp && (
            <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-300">
              Active app:{" "}
              <span className="font-mono text-emerald-300">
                {activeForegroundApp.processName || "unknown"}
              </span>
              {activeForegroundApp.title ? ` — ${activeForegroundApp.title}` : ""}
            </div>
          )}
          <div className="text-xs text-zinc-400">
            Automatically switch workflow profiles and extra instructions based on the foreground Windows app.
          </div>
          <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex gap-2">
              <input
                value={ctxMatch}
                onChange={(e) => setCtxMatch(e.target.value)}
                placeholder="Match app (e.g. Code, Excel, Outlook)"
                className="flex-1 rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
              <select
                value={ctxProfile}
                onChange={(e) => setCtxProfile(e.target.value as WorkflowProfileId)}
                className="rounded-lg border border-white/15 bg-[#031108] px-2 py-1.5 text-xs text-zinc-100"
              >
                <option value="general">General</option>
                <option value="coding">Coding</option>
                <option value="data">Data</option>
                <option value="writing">Writing</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                value={ctxNote}
                onChange={(e) => setCtxNote(e.target.value)}
                placeholder="Extra hint (e.g. Prefer TypeScript diffs & concise answers)"
                className="flex-1 rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
              <button
                type="button"
                onClick={() => {
                  if (!ctxMatch.trim()) return;
                  onAddAppContextRule({
                    appMatch: ctxMatch.trim(),
                    profileId: ctxProfile,
                    instructionNote: ctxNote.trim(),
                    enabled: true,
                  });
                  setCtxMatch("");
                  setCtxNote("");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {appContextRules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
              >
                <label className="flex items-start gap-2 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={() => onToggleAppContextRule(rule.id)}
                    className="mt-0.5 accent-emerald-400"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-100">
                      <span className="font-mono text-emerald-300">{rule.appMatch}</span> → {rule.profileId}
                    </div>
                    {rule.instructionNote && (
                      <div className="text-[11px] text-zinc-400 truncate">{rule.instructionNote}</div>
                    )}
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => onDeleteAppContextRule(rule.id)}
                  className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "permissions" && (
        <div className="space-y-3">
          <div className="text-xs text-zinc-400">
            Block specific apps or folder paths from automated God Mode file edits or process termination.
          </div>
          <div className="flex flex-wrap gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <select
              value={permKind}
              onChange={(e) => setPermKind(e.target.value as PermissionRule["kind"])}
              className="rounded-lg border border-white/15 bg-[#031108] px-2 py-1.5 text-xs text-zinc-100"
            >
              <option value="folder">Folder Path</option>
              <option value="app">App / Process</option>
            </select>
            <select
              value={permMode}
              onChange={(e) => setPermMode(e.target.value as PermissionRule["mode"])}
              className="rounded-lg border border-white/15 bg-[#031108] px-2 py-1.5 text-xs text-zinc-100"
            >
              <option value="block">Block</option>
              <option value="allow">Allow</option>
            </select>
            <input
              value={permPattern}
              onChange={(e) => setPermPattern(e.target.value)}
              placeholder={permKind === "folder" ? "e.g. .ssh or Finance" : "e.g. keepass"}
              className="flex-1 min-w-[140px] rounded-lg border border-white/15 bg-[#031108] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
            />
            <button
              type="button"
              onClick={() => {
                if (!permPattern.trim()) return;
                onAddPermissionRule({
                  kind: permKind,
                  pattern: permPattern.trim(),
                  mode: permMode,
                  enabled: true,
                });
                setPermPattern("");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25"
            >
              <Plus className="h-3.5 w-3.5" /> Add Rule
            </button>
          </div>

          {permissionRules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">
              No custom allow/block rules yet. Built-in Windows system folder protections remain active.
            </div>
          ) : (
            <div className="space-y-1.5">
              {permissionRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => onTogglePermissionRule(rule.id)}
                      className="accent-amber-400"
                    />
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] uppercase font-semibold ${
                        rule.mode === "block"
                          ? "bg-rose-500/20 text-rose-200"
                          : "bg-emerald-500/20 text-emerald-200"
                      }`}
                    >
                      {rule.mode}
                    </span>
                    <span className="text-zinc-400">{rule.kind}:</span>
                    <span className="font-mono text-zinc-100">{rule.pattern}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeletePermissionRule(rule.id)}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === "clipboard" && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <input
                value={clipSearch}
                onChange={(e) => setClipSearch(e.target.value)}
                placeholder="Search last 30 copied text items..."
                className="w-full rounded-lg border border-white/15 bg-[#031108] pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>
            <button
              type="button"
              onClick={onRefreshClipboardHistory}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={onClearClipboardHistory}
              className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200 hover:bg-rose-500/20"
            >
              Clear
            </button>
          </div>

          {filteredClips.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">
              No clipboard entries recorded yet.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
              {filteredClips.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] text-zinc-200 break-words whitespace-pre-wrap line-clamp-3">
                      {item.text}
                    </div>
                    <div className="mt-1 text-[10px] text-zinc-500">
                      {new Date(item.copiedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopyClipboardItem(item.text)}
                    className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/10 shrink-0"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
