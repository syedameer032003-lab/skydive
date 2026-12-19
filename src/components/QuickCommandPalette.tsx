import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Clipboard,
  Command,
  Mic,
  Play,
  ScanText,
  Search,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import type { ClipboardHistoryItem, VoiceMacro } from "../types/skydive";
import { matchOfflineCommand, OFFLINE_COMMAND_EXAMPLES } from "../utils/offlineCommands";

interface QuickCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  voiceMacros: VoiceMacro[];
  clipboardHistory: ClipboardHistoryItem[];
  onRunPrompt: (prompt: string) => void;
  onRunOffline: (commandText: string) => Promise<void>;
  onRunVoiceMacro: (macro: VoiceMacro) => void;
  onToggleVoice: () => void;
  onCopyClipboardItem: (text: string) => void;
  onOcrActiveWindow: () => void;
}

export const QuickCommandPalette: React.FC<QuickCommandPaletteProps> = ({
  open,
  onClose,
  voiceMacros,
  clipboardHistory,
  onRunPrompt,
  onRunOffline,
  onRunVoiceMacro,
  onToggleVoice,
  onCopyClipboardItem,
  onOcrActiveWindow,
}) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const offlineMatch = useMemo(() => matchOfflineCommand(query), [query]);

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
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-sky-400/30 bg-zinc-950/95 text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 text-sky-300 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "Enter") submitQuery();
            }}
            placeholder="Run offline command, voice macro, paste clipboard, or ask Skydive..."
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

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-2">
          {query.trim() && (
            <button
              type="button"
              onClick={submitQuery}
              className="flex w-full items-center justify-between rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-left text-xs text-sky-100 hover:bg-sky-500/25"
            >
              <span className="flex items-center gap-2 truncate">
                {offlineMatch ? (
                  <Terminal className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                )}
                <span className="truncate">
                  {offlineMatch
                    ? `Run instantly offline: ${offlineMatch.label}`
                    : `Ask Skydive: "${query.trim()}"`}
                </span>
              </span>
              <span className="text-[10px] font-mono text-sky-300 shrink-0 ml-2">Enter</span>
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
                    <Play className="h-3 w-3 text-sky-300 shrink-0" />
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
