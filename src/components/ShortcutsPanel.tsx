import { useEffect, useMemo, useState } from "react";
import { Download, Keyboard, RotateCcw } from "lucide-react";
import type { ShortcutActionId, ShortcutBinding } from "../types/skydive";
import { formatKeyboardEventCombo } from "../utils/shortcuts";

interface ShortcutsPanelProps {
  shortcuts: ShortcutBinding[];
  isElectron: boolean;
  onUpdateShortcut: (id: ShortcutActionId, combo: string) => void;
  onResetDefaults: () => void;
  lastTriggeredId: ShortcutActionId | null;
}

export function ShortcutsPanel({
  shortcuts,
  isElectron,
  onUpdateShortcut,
  onResetDefaults,
  lastTriggeredId,
}: ShortcutsPanelProps) {
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<"All" | "Overlay" | "Capture" | "Transparency">("All");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!recordingId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecordingId(null);
        return;
      }

      const combo = formatKeyboardEventCombo(e);
      if (combo) {
        onUpdateShortcut(recordingId, combo);
        setRecordingId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recordingId, onUpdateShortcut]);

  const conflictMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of shortcuts) {
      const normalized = s.combo.toLowerCase();
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
    return counts;
  }, [shortcuts]);

  const filteredShortcuts = useMemo(() => {
    return shortcuts.filter((s) => {
      const matchesCat = categoryFilter === "All" || s.category === categoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesText =
        !q ||
        s.label.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.combo.toLowerCase().includes(q);
      return matchesCat && matchesText;
    });
  }, [shortcuts, categoryFilter, searchQuery]);

  const handleExportProfile = () => {
    const payload = JSON.stringify(
      shortcuts.reduce<Record<string, string>>((acc, item) => {
        acc[item.id] = item.combo;
        return acc;
      }, {}),
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "skydive-windows-shortcuts.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Global Keyboard Shortcuts
          </h1>
          <p className="text-sm text-slate-400">
            {isElectron
              ? "Registered natively via Windows globalShortcut so hotkeys work across all desktop apps."
              : "Active inside the workspace and synced automatically to Windows globalShortcut when launched via Electron."}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportProfile}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#131924] border border-white/10 text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#131924] border border-white/10 text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#131924] border border-white/10 rounded-lg">
          {(["All", "Overlay", "Capture", "Transparency"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? "bg-emerald-500 text-[#021409]"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter shortcuts or key combinations..."
          className="w-72 max-w-full bg-[#131924] border border-white/10 rounded-lg px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
        />
      </div>

      {/* High-Density Shortcut Table */}
      <div className="rounded-xl border border-white/10 bg-[#131924] overflow-hidden">
        <div className="grid grid-cols-12 gap-4 px-5 py-3 border-b border-white/10 text-xs font-medium text-slate-400">
          <div className="col-span-5">Action</div>
          <div className="col-span-2">Scope</div>
          <div className="col-span-3">Binding</div>
          <div className="col-span-2 text-right">Customize</div>
        </div>

        <div className="divide-y divide-white/10">
          {filteredShortcuts.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-400">
              No shortcuts match your current filter.
            </div>
          ) : (
            filteredShortcuts.map((item) => {
              const isRecording = recordingId === item.id;
              const isConflict = (conflictMap.get(item.combo.toLowerCase()) ?? 0) > 1;
              const justTriggered = lastTriggeredId === item.id;

              return (
                <div
                  key={item.id}
                  className={`grid grid-cols-12 gap-4 items-center px-5 py-3.5 transition-colors ${
                    justTriggered ? "bg-emerald-500/10" : "hover:bg-white/[0.02]"
                  }`}
                >
                  <div className="col-span-5 min-w-0">
                    <div className="text-sm font-medium text-slate-100 truncate">
                      {item.label}
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">
                      {item.description}
                    </div>
                  </div>

                  <div className="col-span-2 text-xs text-slate-400">
                    {item.category}
                  </div>

                  <div className="col-span-3 flex items-center gap-2">
                    <kbd
                      className={`px-2.5 py-1 rounded-md text-xs font-mono border ${
                        isRecording
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : isConflict
                          ? "border-amber-400/50 bg-amber-500/10 text-amber-200"
                          : "border-white/15 bg-[#0B0F17] text-slate-200"
                      }`}
                    >
                      {isRecording ? "Press keys..." : item.combo}
                    </kbd>
                    {isConflict && (
                      <span className="text-[11px] text-amber-400">Duplicate</span>
                    )}
                    {justTriggered && (
                      <span className="text-[11px] text-emerald-400">Triggered</span>
                    )}
                  </div>

                  <div className="col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setRecordingId(isRecording ? null : item.id)
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isRecording
                          ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                          : "bg-white/5 text-slate-200 border border-white/10 hover:bg-white/10"
                      }`}
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      {isRecording ? "Cancel (Esc)" : "Rebind"}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
