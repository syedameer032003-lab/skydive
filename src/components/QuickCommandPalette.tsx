import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AppWindow,
  CalendarClock,
  Clipboard,
  Command,
  FileSpreadsheet,
  Keyboard,
  LayoutGrid,
  Mail,
  Mic,
  Play,
  ScanText,
  Search,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import type { ClipboardHistoryItem, VoiceMacro } from "../types/skydive";
import { matchOfflineCommand, OFFLINE_COMMAND_EXAMPLES } from "../utils/offlineCommands";
import { matchPlaybookForApp, type AppPlaybookAction } from "../utils/appPlaybooks";

export type QuickToolTarget =
  | "apps"
  | "office"
  | "google"
  | "god"
  | "activity"
  | "hub"
  | "routines"
  | "shortcuts"
  | "transparency";

interface QuickCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeForegroundApp?: { title: string; processName: string } | null;
  voiceMacros: VoiceMacro[];
  clipboardHistory: ClipboardHistoryItem[];
  onRunPrompt: (prompt: string) => void;
  onRunOffline: (commandText: string) => Promise<void>;
  onRunPlaybookAction: (action: AppPlaybookAction) => void;
  onOpenTool: (target: QuickToolTarget) => void;
  onRunVoiceMacro: (macro: VoiceMacro) => void;
  onToggleVoice: () => void;
  onCopyClipboardItem: (text: string) => void;
  onOcrActiveWindow: () => void;
}

const TOOL_ITEMS: Array<{
  id: QuickToolTarget;
  label: string;
  keywords: string;
  icon: React.ReactNode;
}> = [
  { id: "apps", label: "Apps Launcher", keywords: "open launch windows store focus", icon: <LayoutGrid className="h-3.5 w-3.5 text-emerald-300" /> },
  { id: "office", label: "Office & Files", keywords: "word excel powerpoint outlook explorer", icon: <FileSpreadsheet className="h-3.5 w-3.5 text-cyan-300" /> },
  { id: "google", label: "Google Workspace", keywords: "gmail calendar drive docs sheets", icon: <Mail className="h-3.5 w-3.5 text-sky-300" /> },
  { id: "god", label: "God Mode", keywords: "powershell shell terminal admin system", icon: <Zap className="h-3.5 w-3.5 text-amber-300" /> },
  { id: "activity", label: "Activity Log", keywords: "console runs approvals diff undo", icon: <Activity className="h-3.5 w-3.5 text-emerald-300" /> },
  { id: "hub", label: "Memory & Hub", keywords: "memory macros permissions clipboard app modes", icon: <AppWindow className="h-3.5 w-3.5 text-violet-300" /> },
  { id: "routines", label: "Routines", keywords: "schedule morning timer briefing", icon: <CalendarClock className="h-3.5 w-3.5 text-emerald-300" /> },
  { id: "shortcuts", label: "Shortcuts", keywords: "hotkeys keybinds", icon: <Keyboard className="h-3.5 w-3.5 text-zinc-300" /> },
];

export const QuickCommandPalette: React.FC<QuickCommandPaletteProps> = ({
  open,
  onClose,
  activeForegroundApp,
  voiceMacros,
  clipboardHistory,
  onRunPrompt,
  onRunOffline,
  onRunPlaybookAction,
  onOpenTool,
  onRunVoiceMacro,
  onToggleVoice,
  onCopyClipboardItem,
  onOcrActiveWindow,
}) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const offlineMatch = useMemo(() => matchOfflineCommand(query), [query]);

  const playbook = useMemo(
    () => matchPlaybookForApp(activeForegroundApp?.processName, activeForegroundApp?.title),
    [activeForegroundApp?.processName, activeForegroundApp?.title]
  );

  const filteredPlaybook = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playbook.actions;
    return playbook.actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.value.toLowerCase().includes(q)
    );
  }, [playbook, query]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOL_ITEMS;
    return TOOL_ITEMS.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.keywords.toLowerCase().includes(q) ||
        t.id.includes(q)
    );
  }, [query]);

  const filteredMacros = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return voiceMacros.slice(0, 5);
    return voiceMacros.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.triggerPhrase.toLowerCase().includes(q)
    );
  }, [query, voiceMacros]);

  const filteredClips = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clipboardHistory.slice(0, 4);
    return clipboardHistory
      .filter((c) => c.text.toLowerCase().includes(q))
      .slice(0, 5);
  }, [query, clipboardHistory]);

  const filteredOffline = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OFFLINE_COMMAND_EXAMPLES.slice(0, 6);
    return OFFLINE_COMMAND_EXAMPLES.filter((cmd) => cmd.includes(q)).slice(0, 6);
  }, [query]);

  if (!open) return null;

  const submitQuery = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    if (offlineMatch) {
      void onRunOffline(trimmed);
    } else {
      onRunPrompt(trimmed);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-emerald-400/25 bg-[#020c06]/95 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 text-emerald-300 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "Enter") submitQuery();
            }}
            placeholder={`Jump to tool, run ${playbook.appName} action, command, or ask Skydive...`}
            className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="Close quick command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[64vh] overflow-y-auto p-2 space-y-2">
          {query.trim() && (
            <button
              type="button"
              onClick={submitQuery}
              className="flex w-full items-center justify-between rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-left text-xs text-emerald-100 hover:bg-emerald-500/25"
            >
              <span className="flex items-center gap-2 truncate">
                {offlineMatch ? (
                  <Terminal className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                )}
                <span className="truncate">
                  {offlineMatch
                    ? `Run instantly offline: ${offlineMatch.label}`
                    : `Ask Skydive: "${query.trim()}"`}
                </span>
              </span>
              <span className="text-[10px] font-mono text-emerald-300 shrink-0 ml-2">Enter</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5 px-1">
            <button
              type="button"
              onClick={() => {
                onToggleVoice();
                onClose();
              }}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/10"
            >
              <Mic className="h-3.5 w-3.5 text-emerald-300" />
              Toggle Live Voice
            </button>
            <button
              type="button"
              onClick={() => {
                onOcrActiveWindow();
                onClose();
              }}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/10"
            >
              <ScanText className="h-3.5 w-3.5 text-amber-300" />
              Read Active Window (OCR)
            </button>
          </div>

          {filteredPlaybook.length > 0 && (
            <div className="pt-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-400/80">
                {playbook.appName} Playbook
              </div>
              <div className="grid grid-cols-2 gap-1.5 px-1">
                {filteredPlaybook.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      onRunPlaybookAction(act);
                      onClose();
                    }}
                    title={act.description}
                    className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1.5 text-left text-xs text-emerald-50 hover:bg-emerald-500/20"
                  >
                    <span className="truncate font-medium">{act.label}</span>
                    {act.combo ? (
                      <span className="shrink-0 font-mono text-[9.5px] text-emerald-300/80">
                        {act.combo}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[9.5px] uppercase text-emerald-300/70">
                        {act.kind}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredTools.length > 0 && (
            <div className="pt-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Switch Tool
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 px-1">
                {filteredTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      onOpenTool(tool.id);
                      onClose();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[11px] text-zinc-200 hover:border-emerald-400/35 hover:bg-emerald-500/10"
                  >
                    {tool.icon}
                    <span className="truncate">{tool.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredMacros.length > 0 && (
            <div className="pt-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Voice Macros
              </div>
              {filteredMacros.map((macro) => (
                <button
                  key={macro.id}
                  type="button"
                  onClick={() => {
                    onRunVoiceMacro(macro);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Play className="h-3 w-3 text-emerald-300 shrink-0" />
                    <span className="truncate font-medium">{macro.name}</span>
                    <span className="truncate text-[10px] text-zinc-500">
                      "{macro.triggerPhrase}"
                    </span>
                  </span>
                  <span className="text-[10px] text-zinc-500 shrink-0">
                    {macro.steps.length} steps
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredOffline.length > 0 && (
            <div className="pt-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Offline Windows Commands
              </div>
              <div className="flex flex-wrap gap-1.5 px-2 pb-1">
                {filteredOffline.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => {
                      void onRunOffline(cmd);
                      onClose();
                    }}
                    className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-mono text-zinc-300 hover:border-emerald-400/40 hover:bg-emerald-500/10 hover:text-emerald-200"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredClips.length > 0 && (
            <div className="pt-1">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Clipboard History
              </div>
              {filteredClips.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    onCopyClipboardItem(clip.text);
                    onClose();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/10"
                >
                  <Clipboard className="h-3 w-3 text-zinc-400 shrink-0" />
                  <span className="truncate font-mono text-[11px]">{clip.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 bg-black/40 px-4 py-2 text-[10px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" /> Ctrl+K anywhere in app or tray menu
          </span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};
