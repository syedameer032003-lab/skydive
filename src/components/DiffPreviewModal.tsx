import React, { useMemo } from "react";
import { Check, FileDiff, X } from "lucide-react";
import type { PendingFileDiff } from "../types/skydive";

interface DiffPreviewModalProps {
  diff: PendingFileDiff | null;
  onApprove: () => void;
  onReject: () => void;
}

interface DiffLine {
  type: "same" | "add" | "del";
  text: string;
}

function computeSimpleDiff(
  beforeText: string,
  afterText: string
): { lines: DiffLine[]; truncatedLines: number } {
  const beforeLines = beforeText ? beforeText.split(/\r?\n/) : [];
  const afterLines = afterText ? afterText.split(/\r?\n/) : [];
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  const cap = 240;
  const lines: DiffLine[] = [];

  for (let i = 0; i < Math.min(maxLen, cap); i++) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a) {
      lines.push({ type: "same", text: b ?? "" });
    } else {
      if (b !== undefined) lines.push({ type: "del", text: b });
      if (a !== undefined) lines.push({ type: "add", text: a });
    }
  }
  return { lines, truncatedLines: Math.max(0, maxLen - cap) };
}

export const DiffPreviewModal: React.FC<DiffPreviewModalProps> = ({
  diff,
  onApprove,
  onReject,
}) => {
  const { lines, truncatedLines } = useMemo(
    () =>
      diff
        ? computeSimpleDiff(diff.beforeContent, diff.afterContent)
        : { lines: [], truncatedLines: 0 },
    [diff]
  );

  if (!diff) return null;

  const added = lines.filter((l) => l.type === "add").length;
  const removed = lines.filter((l) => l.type === "del").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-amber-400/35 bg-zinc-950 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileDiff className="h-4 w-4 shrink-0 text-amber-300" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">Dry-Run File Diff Preview</div>
              <div className="truncate font-mono text-[11px] text-zinc-400">{diff.filePath}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
            <span className="text-emerald-300">+{added}</span>
            <span className="text-rose-300">-{removed}</span>
          </div>
        </div>

        <div className="border-b border-white/10 bg-zinc-900/60 px-4 py-2 text-xs text-zinc-300">
          {diff.reason || "Review the pending changes before overwriting this file."}
          <span className="ml-2 text-zinc-500">(A backup snapshot is also created automatically.)</span>
        </div>

        <div className="flex-1 overflow-auto bg-black/60 p-3 font-mono text-[11px] leading-relaxed">
          {lines.length === 0 ? (
            <div className="text-zinc-500">No text differences detected.</div>
          ) : (
            lines.map((line, idx) => (
              <div
                key={idx}
                className={
                  line.type === "add"
                    ? "bg-emerald-500/15 text-emerald-200 px-2 rounded-sm"
                    : line.type === "del"
                      ? "bg-rose-500/15 text-rose-200 px-2 rounded-sm line-through decoration-rose-400/50"
                      : "text-zinc-400 px-2"
                }
              >
                <span className="mr-2 select-none opacity-60">
                  {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
                </span>
                <span className="whitespace-pre-wrap break-all">{line.text || " "}</span>
              </div>
            ))
          )}
          {truncatedLines > 0 && (
            <div className="mt-2 rounded-sm border border-amber-400/20 bg-amber-500/10 px-2 py-1 text-amber-200">
              ... {truncatedLines} more line{truncatedLines === 1 ? "" : "s"} not shown in preview.
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-zinc-950 px-4 py-3">
          <button
            type="button"
            onClick={onReject}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
          <button
            type="button"
            onClick={onApprove}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30"
          >
            <Check className="h-3.5 w-3.5" />
            Apply Changes
          </button>
        </div>
      </div>
    </div>
  );
};
