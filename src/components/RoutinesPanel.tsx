import React, { useState } from "react";
import { Bell, Clock, Play, Plus, Trash2 } from "lucide-react";
import type { ScheduledRoutine } from "../types/skydive";

interface RoutinesPanelProps {
  routines: ScheduledRoutine[];
  desktopNotifications: boolean;
  onToggleNotifications: () => void;
  onAddRoutine: (routine: Omit<ScheduledRoutine, "id">) => void;
  onToggleRoutine: (id: string) => void;
  onDeleteRoutine: (id: string) => void;
  onRunRoutineNow: (routine: ScheduledRoutine) => void;
  onTestNotification: () => void;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function RoutinesPanel({
  routines,
  desktopNotifications,
  onToggleNotifications,
  onAddRoutine,
  onToggleRoutine,
  onDeleteRoutine,
  onRunRoutineNow,
  onTestNotification,
}: RoutinesPanelProps) {
  const [name, setName] = useState("");
  const [time, setTime] = useState("09:00");
  const [kind, setKind] = useState<"briefing" | "prompt">("briefing");
  const [prompt, setPrompt] = useState("Summarize my unread mail, today's calendar, and open tasks.");
  const [notify, setNotify] = useState(true);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);

  const toggleDay = (d: number) => {
    setDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || days.length === 0) return;
    onAddRoutine({
      name: name.trim(),
      time,
      days,
      kind,
      prompt: prompt.trim() || "Run scheduled Skydive briefing.",
      notify,
      enabled: true,
    });
    setName("");
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Scheduled Routines &amp; Briefings
          </h1>
          <p className="text-sm text-slate-400">
            Run daily inbox/calendar briefings or custom prompts automatically with Windows toast notifications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTestNotification}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
          >
            <Bell className="w-3.5 h-3.5 text-emerald-400" />
            Test Notification
          </button>
          <button
            type="button"
            onClick={onToggleNotifications}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
              desktopNotifications
                ? "bg-emerald-500 text-[#021409]"
                : "bg-[#131924] border border-white/10 text-slate-300"
            }`}
          >
            {desktopNotifications ? "Toasts On" : "Toasts Off"}
          </button>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4"
      >
        <h2 className="text-sm font-semibold text-slate-100">Add Routine</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Routine name (e.g. Morning Briefing)"
            className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as "briefing" | "prompt")}
            className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
          >
            <option value="briefing">Google Workspace Briefing</option>
            <option value="prompt">Custom Skydive Prompt</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DAY_LABELS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => toggleDay(idx)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
                days.includes(idx)
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                  : "bg-[#0B0F17] border-white/10 text-slate-400"
              }`}
            >
              {label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => setNotify(e.target.checked)}
              className="accent-emerald-400"
            />
            Show Windows toast notification
          </label>
        </div>

        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Instruction or summary prompt..."
          className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
        />

        <button
          type="submit"
          disabled={!name.trim() || days.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] hover:bg-emerald-400 disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
          Schedule Routine
        </button>
      </form>

      <section className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-3">
        <h2 className="text-sm font-semibold text-slate-100">
          Configured Routines ({routines.length})
        </h2>
        {routines.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No routines scheduled yet.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {routines.map((r) => (
              <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="font-mono text-emerald-300">{r.time}</span>
                    <span className="font-semibold text-slate-100">{r.name}</span>
                    <span className="text-[11px] text-slate-400">
                      · {r.days.map((d) => DAY_LABELS[d]).join(", ")}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 truncate max-w-xl">{r.prompt}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRunRoutineNow(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-slate-200 hover:bg-emerald-500 hover:text-[#021409]"
                  >
                    <Play className="w-3 h-3" />
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleRoutine(r.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                      r.enabled
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-[#0B0F17] border border-white/10 text-slate-400"
                    }`}
                  >
                    {r.enabled ? "Active" : "Paused"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRoutine(r.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400"
                    aria-label="Delete routine"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
