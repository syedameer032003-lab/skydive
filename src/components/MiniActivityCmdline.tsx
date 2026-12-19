import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Maximize2,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type {
  ActivityPhase,
  ExecutionActivityItem,
  OverlaySettings,
  PendingDesktopAction,
  PendingFileDiff,
} from "../types/skydive";

interface MiniActivityCmdlineProps {
  items: ExecutionActivityItem[];
  phase: ActivityPhase;
  liveThoughtText: string;
  runningCount: number;
  pendingApprovalCount: number;
  pendingAction: PendingDesktopAction | null;
  pendingFileDiff: PendingFileDiff | null;
  settings: OverlaySettings;
  isElectron: boolean;
  onRunCommand: (cmd: string) => void;
  onCancelItem?: (id: string) => void;
  onApproveAction: () => void;
  onDenyAction: () => void;
  onApproveFileDiff: () => void;
  onRejectFileDiff: () => void;
  onClearFeed: () => void;
  onExpandFull: () => void;
  onClose: () => void;
}

const TINT_RGBA: Record<OverlaySettings["acrylicTint"], string> = {
  obsidian: "2, 12, 6",
  slate: "4, 18, 10",
  graphite: "6, 16, 12",
};

type MiniFilter = "all" | "active" | "failed";

const HISTORY_KEY = "skydive_mini_cmd_history_v1";

function formatMs(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function MiniActivityCmdline({
  items,
  phase,
  liveThoughtText,
  runningCount,
  pendingApprovalCount,
  pendingAction,
  pendingFileDiff,
  settings,
  isElectron,
  onRunCommand,
  onCancelItem,
  onApproveAction,
  onDenyAction,
  onApproveFileDiff,
  onRejectFileDiff,
  onClearFeed,
  onExpandFull,
  onClose,
}: MiniActivityCmdlineProps) {
  const [filter, setFilter] = useState<MiniFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [cmdInput, setCmdInput] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === "string").slice(0, 40)
        : [];
    } catch {
      return [];
    }
  });
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [restoreStatus, setRestoreStatus] = useState<Record<string, string>>({});
  const [nowTick, setNowTick] = useState(() => Date.now());
  const streamRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (runningCount === 0) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [runningCount]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (filter === "active") {
        return (
          item.status === "running" ||
          item.status === "awaiting_approval" ||
          item.status === "queued"
        );
      }
      if (filter === "failed") return item.status === "failed";
      return true;
    });
  }, [filter, items]);

  const toggleRow = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const cycleFilter = () => {
    setFilter((prev) =>
      prev === "all" ? "active" : prev === "active" ? "failed" : "all"
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = cmdInput.trim();
    if (!trimmed) return;
    setCmdHistory((prev) => {
      const next = [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 40);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
    setHistoryIdx(-1);
    setCmdInput("");
    onRunCommand(trimmed);
  };

  const handleHistoryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      if (cmdHistory.length === 0) return;
      e.preventDefault();
      const nextIdx = Math.min(cmdHistory.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setCmdInput(cmdHistory[nextIdx] ?? "");
    } else if (e.key === "ArrowDown") {
      if (historyIdx < 0) return;
      e.preventDefault();
      const nextIdx = historyIdx - 1;
      setHistoryIdx(nextIdx);
      setCmdInput(nextIdx >= 0 ? (cmdHistory[nextIdx] ?? "") : "");
    }
  };

  const handleUndoFileWrite = async (item: ExecutionActivityItem) => {
    const listFn = window.skydiveDesktop?.listFileBackups;
    const restoreFn = window.skydiveDesktop?.restoreFileBackup;
    if (!listFn || !restoreFn) {
      setRestoreStatus((p) => ({ ...p, [item.id]: "no backup api" }));
      return;
    }
    setRestoreStatus((p) => ({ ...p, [item.id]: "restoring..." }));
    try {
      const backups = await listFn();
      const targetNorm = (item.target || "").trim().toLowerCase();
      const match =
        backups.find(
          (b) =>
            targetNorm &&
            b.originalPath.toLowerCase().includes(targetNorm.replace(/^.*[\\/]/, ""))
        ) || backups[0];
      if (!match) {
        setRestoreStatus((p) => ({ ...p, [item.id]: "no backup" }));
        return;
      }
      const res = await restoreFn(match.id);
      setRestoreStatus((p) => ({
        ...p,
        [item.id]: res.ok ? "restored" : res.message || "failed",
      }));
    } catch {
      setRestoreStatus((p) => ({ ...p, [item.id]: "failed" }));
    }
  };

  const rgb = TINT_RGBA[settings.acrylicTint];
  const surfaceOpacity = Math.max(0.08, Math.min(0.56, settings.opacity * 0.42));

  const statusColor =
    phase === "awaiting_approval"
      ? "bg-amber-400"
      : phase === "running"
      ? "bg-emerald-300"
      : phase === "thinking"
      ? "bg-emerald-400"
      : phase === "speaking"
      ? "bg-lime-300"
      : "bg-emerald-900";

  const statusLabel =
    phase === "awaiting_approval"
      ? `approve (${pendingApprovalCount})`
      : phase === "running"
      ? `run (${runningCount})`
      : phase === "thinking"
      ? "thinking"
      : phase === "speaking"
      ? "speaking"
      : "idle";

  const latestThought = liveThoughtText.trim().split("\n").slice(-2).join(" ").trim();

  return (
    <section
      aria-label="Activity side panel"
      style={{
        backgroundColor: `rgba(${rgb}, ${surfaceOpacity.toFixed(2)})`,
      }}
      className="relative z-10 w-[268px] sm:w-[288px] flex flex-col overflow-hidden self-stretch shrink-0 min-h-[196px] max-h-[268px] border-l border-emerald-400/10"
    >
      {/* Clean Matrix Terminal Header */}
      <div className="electron-no-drag relative z-10 px-2.5 py-2 bg-[#020c06]/80 border-b border-emerald-400/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-mono text-[11.5px] font-semibold leading-none text-emerald-50 whitespace-nowrap">
            Activity
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] leading-none text-emerald-300/80 whitespace-nowrap pl-1">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                phase !== "idle" ? `${statusColor} animate-pulse` : "bg-emerald-500/45"
              }`}
            />
            {statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 pl-2 border-l border-emerald-400/15">
          <button
            type="button"
            onClick={cycleFilter}
            title="Cycle filter: all / active / failed"
            className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] font-medium leading-tight transition-colors whitespace-nowrap ${
              filter === "all"
                ? "bg-black/30 text-emerald-200 hover:text-emerald-50 hover:bg-emerald-500/20"
                : filter === "active"
                ? "text-emerald-100 bg-emerald-500/25"
                : "text-rose-200 bg-rose-500/25"
            }`}
          >
            {filter}
          </button>
          <button
            type="button"
            onClick={onClearFeed}
            title="Clear completed entries"
            className="p-1 rounded-md text-emerald-300/70 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onExpandFull}
            title="Expand full Activity console in Preferences"
            className="p-1 rounded-md text-emerald-300/70 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Collapse Activity tab"
            className="p-1 rounded-md text-emerald-300/70 hover:text-emerald-100 hover:bg-emerald-500/15 transition-colors"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Live Thinking Line */}
      {(phase === "thinking" || latestThought) && (
        <div className="px-2.5 py-1 bg-emerald-950/30 font-mono text-[10px] text-emerald-200/95 leading-snug shrink-0 line-clamp-2">
          <span className="text-emerald-400 mr-1">~</span>
          {latestThought || "planning next step..."}
        </div>
      )}

      {/* Inline Compact Approval Prompt */}
      {(pendingAction || pendingFileDiff) && (
        <div className="px-2.5 py-1.5 bg-amber-950/35 space-y-1 shrink-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 font-mono text-[10px] text-amber-300 font-semibold truncate">
              <ShieldAlert className="w-3 h-3 shrink-0" />
              {pendingAction ? pendingAction.actionType : "fileWrite"}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={pendingAction ? onDenyAction : onRejectFileDiff}
                className="px-2 py-0.5 rounded font-mono text-[10px] bg-white/10 text-slate-200 hover:bg-white/20"
              >
                deny
              </button>
              <button
                type="button"
                onClick={pendingAction ? onApproveAction : onApproveFileDiff}
                className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 inline-flex items-center gap-0.5"
              >
                <Check className="w-2.5 h-2.5" />
                run
              </button>
            </div>
          </div>
          <div className="font-mono text-[10px] text-amber-100/90 truncate">
            {pendingAction ? pendingAction.summary : pendingFileDiff?.filePath}
          </div>
        </div>
      )}

      {/* Monospaced Execution Stream */}
      <div
        ref={streamRef}
        className="relative z-0 flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-2 space-y-1.5 font-mono text-[10.5px]"
      >
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 py-6 text-emerald-300/75 space-y-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
            <span className="text-[11px] text-emerald-300 font-semibold">$ ready</span>
            <span className="text-[10px] leading-relaxed">
              live commands &amp; thoughts
            </span>
          </div>
        ) : (
          filtered.map((item) => {
            const isExpanded = Boolean(expandedIds[item.id]);
            const elapsed =
              item.status === "running"
                ? nowTick - item.startedAt
                : item.durationMs;
            const glyphColor =
              item.status === "running"
                ? "text-emerald-300"
                : item.status === "completed"
                ? "text-emerald-400"
                : item.status === "failed"
                ? "text-rose-400"
                : item.status === "awaiting_approval"
                ? "text-amber-400"
                : "text-emerald-600";
            const glyph =
              item.status === "completed"
                ? "✓"
                : item.status === "failed"
                ? "!"
                : item.status === "awaiting_approval"
                ? "?"
                : item.status === "cancelled"
                ? "×"
                : "›";

            return (
              <div
                key={item.id}
                className={`rounded-md overflow-hidden shrink-0 transition-colors ${
                  item.status === "running"
                    ? "bg-emerald-500/[0.18]"
                    : item.status === "failed"
                    ? "bg-rose-500/[0.14]"
                    : item.status === "awaiting_approval"
                    ? "bg-amber-500/[0.14]"
                    : "bg-black/25 hover:bg-emerald-500/[0.1]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleRow(item.id)}
                  className="w-full px-1.5 py-1 flex items-center gap-1 text-left"
                >
                  <span className={`w-3 shrink-0 text-center font-bold ${glyphColor}`}>
                    {item.status === "running" ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin inline" />
                    ) : (
                      glyph
                    )}
                  </span>
                  <span className="text-[10px] text-emerald-400/65 shrink-0 tabular-nums">
                    {item.startedTime.replace(/\s?(AM|PM)$/i, "")}
                  </span>
                  <span className="text-[10.5px] text-emerald-50 truncate flex-1">
                    {item.summary}
                  </span>
                  {elapsed !== undefined && (
                    <span className="text-[10px] text-emerald-400/65 shrink-0 tabular-nums">
                      {formatMs(elapsed)}
                    </span>
                  )}
                  <span className="text-emerald-400/60 shrink-0">
                    {isExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </span>
                </button>

                {onCancelItem &&
                  (item.status === "running" ||
                    item.status === "queued" ||
                    item.status === "awaiting_approval") && (
                    <div className="px-2 pb-1.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onCancelItem(item.id)}
                        title="Cancel / kill this operation"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 hover:bg-rose-500/35 text-[10px] font-mono transition-colors"
                      >
                        <Square className="w-2 h-2 fill-current" />
                        kill
                      </button>
                    </div>
                  )}

                {item.status === "completed" &&
                  (item.tool === "fileSystemOp" || item.tool === "universalFile") &&
                  /\bwrite\b/i.test(`${item.summary} ${item.commandOrArgs}`) &&
                  isElectron && (
                    <div className="px-2 pb-1.5 flex items-center justify-end gap-1.5">
                      {restoreStatus[item.id] && (
                        <span className="text-[10px] text-emerald-300/80 font-mono">
                          {restoreStatus[item.id]}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUndoFileWrite(item)}
                        title="Restore previous backup snapshot"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/30 text-[10px] font-mono transition-colors"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        undo
                      </button>
                    </div>
                  )}

                {isExpanded && (
                  <div className="px-2 pb-2 pt-0.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-emerald-400/75">
                      <span>{item.tool}</span>
                      {typeof item.exitCode === "number" && (
                        <span
                          className={
                            item.exitCode === 0 ? "text-emerald-300" : "text-rose-400"
                          }
                        >
                          exit {item.exitCode}
                        </span>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap break-words text-[10px] text-emerald-200 bg-black/50 rounded p-1.5 max-h-24 overflow-y-auto">
                      $ {item.commandOrArgs}
                    </pre>
                    {(item.stdout || item.output) && (
                      <pre className="whitespace-pre-wrap break-words text-[10px] text-emerald-100/90 bg-emerald-950/35 rounded p-1.5 max-h-24 overflow-y-auto">
                        {item.stdout || item.output}
                      </pre>
                    )}
                    {item.stderr && (
                      <pre className="whitespace-pre-wrap break-words text-[10px] text-rose-200/90 bg-rose-950/35 rounded p-1.5 max-h-20 overflow-y-auto">
                        {item.stderr}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Minimal Command Input Line with ↑/↓ History */}
      <form
        onSubmit={handleSubmit}
        className="relative z-10 px-2 py-1.5 bg-[#020c06]/90 border-t border-emerald-400/15 backdrop-blur-sm flex items-center gap-1 shrink-0"
      >
        <span className="font-mono text-[10px] text-emerald-400 pl-0.5 shrink-0">$</span>
        <input
          type="text"
          value={cmdInput}
          onChange={(e) => {
            setCmdInput(e.target.value);
            if (historyIdx !== -1) setHistoryIdx(-1);
          }}
          onKeyDown={handleHistoryKeyDown}
          placeholder={isElectron ? "cmd (↑/↓ history)" : "cmd (↑/↓ history)"}
          className="flex-1 min-w-0 bg-transparent font-mono text-[10px] text-emerald-50 placeholder:text-emerald-400/55 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!cmdInput.trim()}
          aria-label="Execute command"
          className="p-1 rounded text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-30 transition-colors shrink-0"
        >
          <Send className="w-2.5 h-2.5" />
        </button>
      </form>
    </section>
  );
}
