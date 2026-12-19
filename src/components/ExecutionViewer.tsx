import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Clipboard,
  FileCode2,
  FolderOpen,
  Globe,
  Loader2,
  MousePointerClick,
  OctagonAlert,
  Search,
  ShieldAlert,
  SquareTerminal,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import type {
  ActivityCategory,
  ActivityPhase,
  ActivityStatus,
  ExecutionActivityItem,
  PendingDesktopAction,
  PendingFileDiff,
} from "../types/skydive";

interface ExecutionViewerProps {
  items: ExecutionActivityItem[];
  phase: ActivityPhase;
  liveThoughtText: string;
  runningCount: number;
  pendingApprovalCount: number;
  pendingAction: PendingDesktopAction | null;
  pendingFileDiff: PendingFileDiff | null;
  voiceState: string;
  onApproveAction: () => void;
  onDenyAction: () => void;
  onApproveFileDiff: () => void;
  onRejectFileDiff: () => void;
  onEmergencyHalt: () => void;
  onClearFeed: () => void;
}

type FilterKey =
  | "all"
  | "active"
  | "shell"
  | "desktop"
  | "clipboard"
  | "file"
  | "workspace"
  | "search"
  | "failed";

function formatDuration(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.round((ms % 60000) / 1000);
  return `${mins}m ${secs}s`;
}

function CategoryIcon({ category, className = "w-3.5 h-3.5" }: { category: ActivityCategory; className?: string }) {
  switch (category) {
    case "shell":
      return <SquareTerminal className={className} />;
    case "process":
      return <Zap className={className} />;
    case "file":
      return <FolderOpen className={className} />;
    case "clipboard":
      return <Clipboard className={className} />;
    case "office":
      return <FileCode2 className={className} />;
    case "workspace":
      return <Globe className={className} />;
    case "search":
      return <Search className={className} />;
    case "ui":
      return <Activity className={className} />;
    default:
      return <MousePointerClick className={className} />;
  }
}

function StatusBadge({ status }: { status: ActivityStatus }) {
  switch (status) {
    case "running":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
          <Loader2 className="w-3 h-3 animate-spin" />
          Running
        </span>
      );
    case "awaiting_approval":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-400/35">
          <ShieldAlert className="w-3 h-3" />
          Needs Approval
        </span>
      );
    case "queued":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-500/20 text-slate-300 border border-white/10">
          <Clock className="w-3 h-3" />
          Queued
        </span>
      );
    case "completed":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
          <CheckCircle2 className="w-3 h-3" />
          Done
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/15 text-rose-300 border border-rose-400/30">
          <XCircle className="w-3 h-3" />
          Failed
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-500/15 text-slate-400 border border-white/10">
          <X className="w-3 h-3" />
          Cancelled
        </span>
      );
  }
}

function PhaseHeadline({
  phase,
  runningCount,
  pendingApprovalCount,
  voiceState,
}: {
  phase: ActivityPhase;
  runningCount: number;
  pendingApprovalCount: number;
  voiceState: string;
}) {
  if (phase === "awaiting_approval") {
    return (
      <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
        <ShieldAlert className="w-4 h-4 animate-pulse shrink-0" />
        <span>
          Waiting for your approval ({pendingApprovalCount} pending)
        </span>
      </div>
    );
  }
  if (phase === "running") {
    return (
      <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        <span>
          Executing {runningCount} {runningCount === 1 ? "command" : "commands"} live
        </span>
      </div>
    );
  }
  if (phase === "thinking") {
    return (
      <div className="flex items-center gap-2 text-emerald-200 font-semibold text-sm">
        <Brain className="w-4 h-4 animate-pulse shrink-0" />
        <span>Thinking through your request...</span>
      </div>
    );
  }
  if (phase === "speaking") {
    return (
      <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
        <Activity className="w-4 h-4 shrink-0" />
        <span>Responding via voice</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-slate-300 font-medium text-sm">
      <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0" />
      <span>
        {voiceState === "live"
          ? "Ready and listening — no background commands running"
          : "Idle — commands and thoughts will stream here automatically"}
      </span>
    </div>
  );
}

export function ExecutionViewer({
  items,
  phase,
  liveThoughtText,
  runningCount,
  pendingApprovalCount,
  pendingAction,
  pendingFileDiff,
  voiceState,
  onApproveAction,
  onDenyAction,
  onApproveFileDiff,
  onRejectFileDiff,
  onEmergencyHalt,
  onClearFeed,
}: ExecutionViewerProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Tick every 500ms only while at least one command is running so elapsed timers stay live.
  useEffect(() => {
    if (runningCount === 0) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [runningCount]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activeItems = useMemo(
    () => items.filter((i) => i.status === "running" || i.status === "awaiting_approval" || i.status === "queued"),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "active") {
        if (item.status !== "running" && item.status !== "awaiting_approval" && item.status !== "queued") {
          return false;
        }
      } else if (filter === "failed") {
        if (item.status !== "failed") return false;
      } else if (filter === "desktop") {
        if (item.category !== "desktop" && item.category !== "ui") return false;
      } else if (filter === "file") {
        if (item.category !== "file" && item.category !== "office") return false;
      } else if (filter === "shell") {
        if (item.category !== "shell" && item.category !== "process") return false;
      } else if (filter !== "all" && item.category !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        item.summary.toLowerCase().includes(q) ||
        item.tool.toLowerCase().includes(q) ||
        item.commandOrArgs.toLowerCase().includes(q) ||
        (item.target || "").toLowerCase().includes(q) ||
        (item.output || "").toLowerCase().includes(q)
      );
    });
  }, [filter, items, query]);

  const stats = useMemo(() => {
    const completed = items.filter((i) => i.status === "completed").length;
    const failed = items.filter((i) => i.status === "failed").length;
    return { total: items.length, completed, failed };
  }, [items]);

  const filterButtons: Array<{ key: FilterKey; label: string }> = [
    { key: "all", label: `All (${stats.total})` },
    { key: "active", label: `Active (${activeItems.length})` },
    { key: "shell", label: "Shell / Proc" },
    { key: "desktop", label: "Mouse / Keys" },
    { key: "clipboard", label: "Clipboard" },
    { key: "file", label: "Files / Office" },
    { key: "workspace", label: "Workspace" },
    { key: "search", label: "Web Search" },
    { key: "failed", label: `Failed (${stats.failed})` },
  ];

  return (
    <div className="flex-1 max-w-[1440px] w-full mx-auto p-4 lg:p-6 flex flex-col gap-4 min-h-0">
      {/* Header Status Console */}
      <div className="rounded-2xl border border-white/12 bg-slate-950/75 backdrop-blur-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-400 font-semibold">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span>Live Thinking &amp; Execution Monitor</span>
          </div>
          <PhaseHeadline
            phase={phase}
            runningCount={runningCount}
            pendingApprovalCount={pendingApprovalCount}
            voiceState={voiceState}
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-slate-300 tabular-nums">
            <span className="text-emerald-300 font-semibold">{stats.completed}</span> done ·{" "}
            <span className="text-rose-300 font-semibold">{stats.failed}</span> failed
          </div>

          <button
            type="button"
            onClick={onClearFeed}
            disabled={items.length === 0 && !liveThoughtText}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Completed
          </button>

          <button
            type="button"
            onClick={onEmergencyHalt}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/20 border border-rose-400/40 text-rose-200 hover:bg-rose-500/30 transition-colors"
          >
            <OctagonAlert className="w-3.5 h-3.5" />
            Halt Active (Esc × 2)
          </button>
        </div>
      </div>

      {/* Live Thinking Panel */}
      {(phase === "thinking" || liveThoughtText.trim().length > 0) && (
        <div className="rounded-2xl border border-emerald-400/30 bg-[#02140a]/75 backdrop-blur-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
            <Brain className={`w-4 h-4 text-emerald-400 ${phase === "thinking" ? "animate-pulse" : ""}`} />
            <span>{phase === "thinking" ? "Live Reasoning" : "Latest Reasoning"}</span>
          </div>
          {liveThoughtText.trim() ? (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs text-emerald-100/90 leading-relaxed max-h-40 overflow-y-auto">
              {liveThoughtText}
            </pre>
          ) : (
            <p className="text-xs text-emerald-200/75">
              Processing your voice or screen request and planning the next step...
            </p>
          )}
        </div>
      )}

      {/* Pending Action / File Diff Inline Approval */}
      {pendingAction && (
        <div className="rounded-2xl border border-amber-400/45 bg-amber-950/25 backdrop-blur-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Approval Required: {pendingAction.actionType}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onDenyAction}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
              >
                <X className="w-3.5 h-3.5" />
                Deny
              </button>
              <button
                type="button"
                onClick={onApproveAction}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
              >
                <Check className="w-3.5 h-3.5" />
                Approve &amp; Execute
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-100">{pendingAction.summary}</div>
          <div className="text-[11px] text-amber-200/80">
            Target: {pendingAction.targetDescription}
          </div>
          {(pendingAction.clipboardText || pendingAction.textOrKeys) && (
            <pre className="whitespace-pre-wrap break-words font-mono text-[11px] text-slate-200 bg-black/45 border border-white/10 rounded-lg p-3 max-h-44 overflow-y-auto">
              {pendingAction.clipboardText || pendingAction.textOrKeys}
            </pre>
          )}
        </div>
      )}

      {pendingFileDiff && (
        <div className="rounded-2xl border border-amber-400/45 bg-amber-950/25 backdrop-blur-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-sm font-semibold text-amber-200 flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span>File write awaiting diff review</span>
            </div>
            <div className="font-mono text-xs text-slate-300 truncate">
              {pendingFileDiff.filePath}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRejectFileDiff}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onApproveFileDiff}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
            >
              Apply File Write
            </button>
          </div>
        </div>
      )}

      {/* Search & Category Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setFilter(btn.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === btn.key
                  ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                  : "bg-white/[0.04] text-slate-400 border border-white/10 hover:text-emerald-100 hover:bg-emerald-500/10"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-emerald-400/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter commands, args, output..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg text-xs bg-[#020b05]/80 border border-emerald-400/20 text-emerald-50 placeholder:text-emerald-300/35 focus:outline-none focus:border-emerald-400/60"
          />
        </div>
      </div>

      {/* Live Execution Stream */}
      <div className="flex-1 rounded-2xl border border-white/12 bg-slate-950/70 backdrop-blur-xl overflow-hidden flex flex-col min-h-[340px]">
        {filteredItems.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-2 text-slate-400">
            <SquareTerminal className="w-8 h-8 text-slate-600" />
            <div className="text-sm font-medium text-slate-300">
              {items.length === 0 ? "No commands executed yet" : "No matching activity entries"}
            </div>
            <p className="text-xs max-w-md text-slate-500">
              Every shell command, process action, clipboard request, file operation, and desktop input appears here in real time with status, exact command text, duration, and output.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07] flex-1 overflow-y-auto min-h-0">
            {filteredItems.map((item) => {
              const isActive = item.status === "running" || item.status === "awaiting_approval";
              const isExpanded = expandedIds[item.id] ?? isActive;
              const elapsed =
                item.status === "running"
                  ? nowTick - item.startedAt
                  : item.durationMs;

              return (
                <div
                  key={item.id}
                  className={`transition-colors ${
                    item.status === "running"
                      ? "bg-emerald-500/[0.08]"
                      : item.status === "awaiting_approval"
                      ? "bg-amber-500/[0.05]"
                      : item.status === "failed"
                      ? "bg-rose-500/[0.04]"
                      : "hover:bg-emerald-500/[0.03]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item.id)}
                    className="w-full px-4 py-3 flex items-start justify-between gap-3 text-left"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="mt-0.5 text-emerald-400/60 shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>
                      <span className="mt-0.5 text-emerald-300 shrink-0">
                        <CategoryIcon category={item.category} />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-slate-100 break-words">
                            {item.summary}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {item.tool}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap tabular-nums">
                          <span>{item.startedTime}</span>
                          {item.target && <span>Target: {item.target}</span>}
                          <span>Duration: {formatDuration(elapsed)}</span>
                          {typeof item.exitCode === "number" && (
                            <span
                              className={
                                item.exitCode === 0 ? "text-emerald-400" : "text-rose-400"
                              }
                            >
                              Exit {item.exitCode}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <StatusBadge status={item.status} />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-4 pb-4 pl-14 space-y-2.5">
                      <div>
                        <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500 font-semibold mb-1">
                          Command / Parameters
                        </div>
                        <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] text-emerald-100 bg-[#010a04]/80 border border-emerald-400/20 rounded-lg p-3 max-h-52 overflow-y-auto">
                          {item.commandOrArgs}
                        </pre>
                      </div>

                      {item.stdout && (
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.14em] text-emerald-400/80 font-semibold mb-1">
                            Output (stdout)
                          </div>
                          <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] text-emerald-100/90 bg-emerald-950/20 border border-emerald-500/20 rounded-lg p-3 max-h-60 overflow-y-auto">
                            {item.stdout}
                          </pre>
                        </div>
                      )}

                      {item.stderr && (
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.14em] text-rose-400/85 font-semibold mb-1">
                            Errors (stderr)
                          </div>
                          <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] text-rose-100/90 bg-rose-950/25 border border-rose-500/25 rounded-lg p-3 max-h-60 overflow-y-auto">
                            {item.stderr}
                          </pre>
                        </div>
                      )}

                      {!item.stdout && !item.stderr && item.output && (
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500 font-semibold mb-1">
                            Result
                          </div>
                          <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] text-slate-200 bg-black/45 border border-white/10 rounded-lg p-3 max-h-60 overflow-y-auto">
                            {item.output}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
