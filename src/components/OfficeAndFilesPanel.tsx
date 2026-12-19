import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderSync,
  Play,
  Presentation,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import type {
  FileEngineActionPayload,
  FileEngineResponse,
  OfficeContextSnapshot,
} from "../types/skydive";

type OfficeSubTab = "word" | "excel" | "powerpoint" | "files" | "pipelines";

interface ConfirmState {
  title: string;
  detail: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

interface DroppedFileState {
  name: string;
  ext: string;
  sizeBytes: number;
  mimeType: string;
  textContent: string;
  imageUrl: string | null;
  validation: { valid: boolean; summary: string } | null;
}

interface OfficeAndFilesPanelProps {
  onSendToChat: (prompt: string) => void;
  onNotify: (title: string, body: string) => void;
}

function parseCsvLine(line: string, delim = ","): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function validateLocalText(
  ext: string,
  content: string
): { valid: boolean; summary: string } | null {
  if (ext === ".json") {
    try {
      const parsed = JSON.parse(content);
      const desc = Array.isArray(parsed)
        ? `Array (${parsed.length} items)`
        : parsed && typeof parsed === "object"
        ? `Object (${Object.keys(parsed).length} keys)`
        : typeof parsed;
      return { valid: true, summary: `Valid JSON — ${desc}` };
    } catch (err) {
      return {
        valid: false,
        summary: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
      };
    }
  }
  if (ext === ".csv" || ext === ".tsv") {
    const delim = ext === ".tsv" ? "\t" : ",";
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { valid: true, summary: "Empty CSV/TSV." };
    const cols = parseCsvLine(lines[0], delim).length;
    const mismatch = lines.filter((l) => parseCsvLine(l, delim).length !== cols).length;
    return {
      valid: mismatch === 0,
      summary: `${lines.length} rows × ${cols} cols${
        mismatch > 0 ? ` (${mismatch} row mismatches)` : " (consistent)"
      }`,
    };
  }
  if (ext === ".xml" || ext === ".svg") {
    const cleaned = content
      .replace(/<\?[\s\S]*?\?>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
      .replace(/<![A-Z]+[\s\S]*?>/g, "");
    const opens = (cleaned.match(/<([a-zA-Z0-9_:-]+)(\s[^>]*)?(?<!\/)>/g) || []).length;
    const closes = (cleaned.match(/<\/[a-zA-Z0-9_:-]+>/g) || []).length;
    return {
      valid: opens === closes,
      summary:
        opens === closes
          ? `Balanced XML tags (${opens})`
          : `XML tag mismatch: ${opens} opens vs ${closes} closes`,
    };
  }
  return null;
}

function convertCsvToJsonBrowser(csvText: string): string {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return "[]";
  const headers = parseCsvLine(lines[0]).map((h, i) => h.trim() || `col${i + 1}`);
  const rows = lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (cols[i] ?? "").trim();
    });
    return obj;
  });
  return JSON.stringify(rows, null, 2);
}

function convertJsonToCsvBrowser(jsonText: string): string {
  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("JSON must be a non-empty array of objects.");
  }
  const headers = Array.from(
    new Set(parsed.flatMap((row) => (row && typeof row === "object" ? Object.keys(row) : [])))
  );
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.map(esc).join(","),
    ...parsed.map((row) =>
      headers.map((h) => esc((row as Record<string, unknown>)?.[h])).join(",")
    ),
  ].join("\n");
}

function downloadTextFile(filename: string, content: string, mime = "text/plain") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parse2DInput(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => parseCsvLine(line).map((c) => c.trim()));
}

export const OfficeAndFilesPanel: React.FC<OfficeAndFilesPanelProps> = ({
  onSendToChat,
  onNotify,
}) => {
  const isElectron = Boolean(window.skydiveDesktop?.officeAction);
  const [subTab, setSubTab] = useState<OfficeSubTab>("word");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  // Live Context
  const [context, setContext] = useState<OfficeContextSnapshot | null>(null);

  // Word state
  const [wordFilePath, setWordFilePath] = useState("");
  const [wordOutput, setWordOutput] = useState("");
  const [wordTitle, setWordTitle] = useState("");
  const [wordInsertText, setWordInsertText] = useState("");
  const [wordInsertPos, setWordInsertPos] = useState<"cursor" | "end">("cursor");
  const [wordFind, setWordFind] = useState("");
  const [wordReplace, setWordReplace] = useState("");
  const [wordTrackChanges, setWordTrackChanges] = useState(true);
  const [wordPdfOut, setWordPdfOut] = useState("");

  // Excel state
  const [excelFilePath, setExcelFilePath] = useState("");
  const [excelSheet, setExcelSheet] = useState("");
  const [excelRange, setExcelRange] = useState("A1:D10");
  const [excelRows, setExcelRows] = useState<string[][]>([]);
  const [excelErrors, setExcelErrors] = useState<string[]>([]);
  const [excelWriteData, setExcelWriteData] = useState("Item,Q1,Q2,Total\nRevenue,1200,1450,=B2+C2");
  const [excelAutoFit, setExcelAutoFit] = useState(true);
  const [excelBold, setExcelBold] = useState(true);
  const [excelNumFormat, setExcelNumFormat] = useState("$#,##0.00");
  const [excelChartTitle, setExcelChartTitle] = useState("Summary Chart");
  const [excelPdfOut, setExcelPdfOut] = useState("");

  // PowerPoint state
  const [pptFilePath, setPptFilePath] = useState("");
  const [pptSlides, setPptSlides] = useState<
    Array<{ index: number; title: string; body: string; notes: string }>
  >([]);
  const [pptSlideIdx, setPptSlideIdx] = useState("1");
  const [pptTitle, setPptTitle] = useState("");
  const [pptBody, setPptBody] = useState("");
  const [pptNotes, setPptNotes] = useState("");
  const [pptFind, setPptFind] = useState("");
  const [pptReplace, setPptReplace] = useState("");
  const [pptPdfOut, setPptPdfOut] = useState("");

  // Files & Convert state (Electron)
  const [filePath, setFilePath] = useState("");
  const [fileDest, setFileDest] = useState("");
  const [fileToFormat, setFileToFormat] = useState("json");
  const [docxFind, setDocxFind] = useState("");
  const [docxReplace, setDocxReplace] = useState("");
  const [cliTools, setCliTools] = useState<{
    pandoc: boolean;
    ffmpeg: boolean;
    pdftotext: boolean;
    libreOffice: boolean;
  } | null>(null);
  const [fileResult, setFileResult] = useState<FileEngineResponse | null>(null);

  // Browser Drag & Drop state (works everywhere!)
  const [isDragging, setIsDragging] = useState(false);
  const [dropped, setDropped] = useState<DroppedFileState | null>(null);

  const showStatus = useCallback(
    (ok: boolean, text: string) => {
      setStatusMsg({ ok, text });
      if (!ok) onNotify("Office & Files", text);
    },
    [onNotify]
  );

  const runOffice = useCallback(
    async (
      target: "context" | "word" | "excel" | "powerpoint",
      op: string,
      args: Record<string, unknown> = {}
    ) => {
      if (!window.skydiveDesktop?.officeAction) {
        showStatus(
          false,
          "Live Microsoft Office COM control runs in the Windows desktop app. Use the Files & Convert drag-and-drop tools here in the browser."
        );
        return null;
      }
      setBusy(true);
      try {
        const res = await window.skydiveDesktop.officeAction({ target, op, args });
        showStatus(Boolean(res.ok), res.message || (res.ok ? "Done." : "Failed."));
        return res;
      } catch (err) {
        showStatus(false, err instanceof Error ? err.message : "Office action failed.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [showStatus]
  );

  const runFileEngine = useCallback(
    async (payload: FileEngineActionPayload) => {
      if (!window.skydiveDesktop?.fileEngineAction) {
        showStatus(
          false,
          "Local file engine runs in the Windows desktop app. Drag-and-drop files above works directly in this browser preview."
        );
        return null;
      }
      setBusy(true);
      try {
        const res = await window.skydiveDesktop.fileEngineAction(payload);
        setFileResult(res);
        showStatus(Boolean(res.ok), res.message || (res.ok ? "Done." : "Failed."));
        return res;
      } catch (err) {
        showStatus(false, err instanceof Error ? err.message : "File operation failed.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [showStatus]
  );

  const refreshContext = useCallback(async () => {
    const res = await runOffice("context", "context", {});
    if (res?.ok && res.data && typeof res.data === "object") {
      setContext(res.data as OfficeContextSnapshot);
    }
  }, [runOffice]);

  const detectTools = useCallback(async () => {
    const res = await runFileEngine({ operation: "detectTools" });
    if (res?.tools) setCliTools(res.tools);
  }, [runFileEngine]);

  useEffect(() => {
    if (isElectron) {
      void refreshContext();
      void detectTools();
    }
  }, [isElectron, refreshContext, detectTools]);

  const requestConfirm = (
    title: string,
    detail: string,
    confirmLabel: string,
    run: () => Promise<void>
  ) => {
    setConfirmState({ title, detail, confirmLabel, run });
  };

  useEffect(() => {
    const currentUrl = dropped?.imageUrl;
    return () => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
    };
  }, [dropped?.imageUrl]);

  const handleDroppedFile = async (file: File) => {
    const dot = file.name.lastIndexOf(".");
    const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      setDropped({
        name: file.name,
        ext,
        sizeBytes: file.size,
        mimeType: file.type,
        textContent: "",
        imageUrl: url,
        validation: null,
      });
      showStatus(true, `Loaded image preview: ${file.name} (${Math.round(file.size / 1024)} KB)`);
      return;
    }
    try {
      const text = await file.text();
      const capped = text.slice(0, 120000);
      setDropped({
        name: file.name,
        ext,
        sizeBytes: file.size,
        mimeType: file.type || "text/plain",
        textContent: capped,
        imageUrl: null,
        validation: validateLocalText(ext, capped),
      });
      showStatus(true, `Loaded ${file.name} (${Math.round(file.size / 1024)} KB) for browser editing.`);
    } catch {
      showStatus(false, `Could not read ${file.name} as text in the browser.`);
    }
  };

  const handleBrowserConvert = (mode: "csv2json" | "json2csv") => {
    if (!dropped) return;
    try {
      if (mode === "csv2json") {
        const json = convertCsvToJsonBrowser(dropped.textContent);
        const outName = dropped.name.replace(/\.[^.]+$/, "") + ".json";
        setDropped({
          ...dropped,
          name: outName,
          ext: ".json",
          textContent: json,
          validation: validateLocalText(".json", json),
        });
        showStatus(true, `Converted CSV to JSON (${outName}).`);
      } else {
        const csv = convertJsonToCsvBrowser(dropped.textContent);
        const outName = dropped.name.replace(/\.[^.]+$/, "") + ".csv";
        setDropped({
          ...dropped,
          name: outName,
          ext: ".csv",
          textContent: csv,
          validation: validateLocalText(".csv", csv),
        });
        showStatus(true, `Converted JSON to CSV (${outName}).`);
      }
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : "Conversion failed.");
    }
  };

  const sendContextToSkydive = () => {
    if (!context) {
      onSendToChat(
        "Use officeContext to check my open Word document, Excel selection, PowerPoint slide, and File Explorer selection, then tell me what I'm working on."
      );
      return;
    }
    onSendToChat(
      `Here is my active Microsoft Office & Explorer context:\n${JSON.stringify(context, null, 2)}\nHow can you help with this?`
    );
  };

  return (
    <div className="max-w-6xl mx-auto w-full px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Office &amp; File Engine
          </h1>
          <p className="text-sm text-slate-400">
            Control Microsoft Word, Excel, and PowerPoint via warm COM automation, verify formulas after writes, and inspect, validate, or convert any file type.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-medium px-2.5 py-1 rounded border ${
              isElectron
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-amber-500/10 border-amber-500/30 text-amber-300"
            }`}
          >
            {isElectron ? "Windows COM Ready" : "Browser Preview Mode"}
          </span>
          <button
            type="button"
            onClick={() => void refreshContext()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
            Refresh Context
          </button>
          <button
            type="button"
            onClick={sendContextToSkydive}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#021409]"
          >
            <Send className="w-3.5 h-3.5" />
            Send to Skydive
          </button>
        </div>
      </div>

      {/* Status Banner */}
      {statusMsg && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs ${
            statusMsg.ok
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
              : "bg-amber-500/10 border-amber-500/30 text-amber-200"
          }`}
        >
          <div className="flex items-start gap-2">
            {statusMsg.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <span className="whitespace-pre-wrap">{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Office & Explorer Context Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <FileText className="w-3.5 h-3.5" />
            Word
          </div>
          {context?.word ? (
            <>
              <div className="text-sm text-slate-100 truncate">{context.word.document}</div>
              <div className="text-[11px] text-slate-400 truncate">
                Track Changes: {context.word.trackRevisions ? "ON" : "OFF"}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">
              {isElectron ? "No active document" : "Connects in Windows app"}
            </div>
          )}
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </div>
          {context?.excel ? (
            <>
              <div className="text-sm text-slate-100 truncate">{context.excel.workbook}</div>
              <div className="text-[11px] text-slate-400 truncate">
                {context.excel.sheet}!{context.excel.selectedAddress || "—"}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">
              {isElectron ? "No active workbook" : "Connects in Windows app"}
            </div>
          )}
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
            <Presentation className="w-3.5 h-3.5" />
            PowerPoint
          </div>
          {context?.powerpoint ? (
            <>
              <div className="text-sm text-slate-100 truncate">
                {context.powerpoint.presentation}
              </div>
              <div className="text-[11px] text-slate-400">
                Slide {context.powerpoint.activeSlide} of {context.powerpoint.slideCount}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">
              {isElectron ? "No active deck" : "Connects in Windows app"}
            </div>
          )}
        </div>

        <div className="bg-[#131924] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <FolderOpen className="w-3.5 h-3.5" />
            Explorer Selection
          </div>
          {context && context.explorerSelection.length > 0 ? (
            <>
              <div className="text-sm text-slate-100">
                {context.explorerSelection.length} file(s) selected
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {context.explorerSelection[0]}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">
              {isElectron ? "Nothing selected" : "Reads Explorer on Windows"}
            </div>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10 text-xs font-medium">
        {(
          [
            { id: "word", label: "Word", icon: FileText },
            { id: "excel", label: "Excel", icon: FileSpreadsheet },
            { id: "powerpoint", label: "PowerPoint", icon: Presentation },
            { id: "files", label: "Files & Convert", icon: FileCode2 },
            { id: "pipelines", label: "Pipelines", icon: Sparkles },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 transition-colors ${
                subTab === tab.id
                  ? "text-emerald-300 border-emerald-400"
                  : "text-slate-400 border-transparent hover:text-slate-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* WORD TAB */}
      {subTab === "word" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Read &amp; Create Document</h2>
            <input
              type="text"
              value={wordFilePath}
              onChange={(e) => setWordFilePath(e.target.value)}
              placeholder="Optional .docx path if Word has none open"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 placeholder:text-slate-500"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await runOffice("word", "readDocument", {
                    filePath: wordFilePath.trim() || undefined,
                  });
                  const d = res?.data as { text?: string; trackRevisions?: boolean } | undefined;
                  if (d?.text !== undefined) setWordOutput(d.text);
                  if (typeof d?.trackRevisions === "boolean") setWordTrackChanges(d.trackRevisions);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30"
              >
                Read Active Doc
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Toggle Track Changes",
                    `Set Track Changes to ${!wordTrackChanges ? "ON" : "OFF"} on the active Word document?`,
                    "Apply",
                    async () => {
                      const nextVal = !wordTrackChanges;
                      const res = await runOffice("word", "setTrackChanges", {
                        enabled: nextVal,
                        filePath: wordFilePath.trim() || undefined,
                      });
                      if (res?.ok) setWordTrackChanges(nextVal);
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
              >
                Track Changes: {wordTrackChanges ? "ON" : "OFF"}
              </button>
            </div>
            <div className="pt-2 border-t border-white/10 space-y-2">
              <input
                type="text"
                value={wordTitle}
                onChange={(e) => setWordTitle(e.target.value)}
                placeholder="New document title"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 placeholder:text-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Create Word Document",
                    `Create a new Word document titled "${wordTitle || "Untitled"}"?`,
                    "Create",
                    async () => {
                      await runOffice("word", "createDocument", {
                        title: wordTitle.trim() || undefined,
                        body: wordInsertText.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30"
              >
                Create New Doc
              </button>
            </div>
            {wordOutput && (
              <textarea
                readOnly
                value={wordOutput}
                rows={8}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-300 font-mono"
              />
            )}
          </div>

          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Edit &amp; Export PDF</h2>
            <textarea
              value={wordInsertText}
              onChange={(e) => setWordInsertText(e.target.value)}
              rows={4}
              placeholder="Text to insert into the active Word document..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 placeholder:text-slate-500"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={wordInsertPos}
                onChange={(e) => setWordInsertPos(e.target.value as "cursor" | "end")}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              >
                <option value="cursor">At cursor</option>
                <option value="end">Append to end</option>
              </select>
              <button
                type="button"
                disabled={busy || !wordInsertText.trim()}
                onClick={() =>
                  requestConfirm(
                    "Insert Text in Word",
                    `Insert ${wordInsertText.length} characters at ${wordInsertPos}?`,
                    "Insert",
                    async () => {
                      await runOffice("word", "insertText", {
                        text: wordInsertText,
                        position: wordInsertPos,
                        filePath: wordFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#021409] disabled:opacity-50"
              >
                Insert Text
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={wordFind}
                onChange={(e) => setWordFind(e.target.value)}
                placeholder="Find text"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={wordReplace}
                onChange={(e) => setWordReplace(e.target.value)}
                placeholder="Replace with"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
            </div>
            <button
              type="button"
              disabled={busy || !wordFind}
              onClick={() =>
                requestConfirm(
                  "Find & Replace in Word",
                  `Replace all occurrences of "${wordFind}" with "${wordReplace}"?`,
                  "Replace All",
                  async () => {
                    await runOffice("word", "replaceText", {
                      find: wordFind,
                      replace: wordReplace,
                      filePath: wordFilePath.trim() || undefined,
                    });
                  }
                )
              }
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 disabled:opacity-50"
            >
              Replace All
            </button>

            <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2">
              <input
                type="text"
                value={wordPdfOut}
                onChange={(e) => setWordPdfOut(e.target.value)}
                placeholder="Optional PDF output path"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Export Word to PDF",
                    `Export the active Word document to ${wordPdfOut || "the same folder as .pdf"}?`,
                    "Export PDF",
                    async () => {
                      await runOffice("word", "exportPdf", {
                        outputPath: wordPdfOut.trim() || undefined,
                        filePath: wordFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-100"
              >
                Export PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXCEL TAB */}
      {subTab === "excel" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Read &amp; Verify Range</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={excelFilePath}
                onChange={(e) => setExcelFilePath(e.target.value)}
                placeholder="Optional .xlsx path"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={excelSheet}
                onChange={(e) => setExcelSheet(e.target.value)}
                placeholder="Sheet (active)"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={excelRange}
                onChange={(e) => setExcelRange(e.target.value)}
                placeholder="Range (e.g. A1:D10)"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runOffice("excel", "status", {
                    filePath: excelFilePath.trim() || undefined,
                  })
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
              >
                Workbook Status
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await runOffice("excel", "readRange", {
                    filePath: excelFilePath.trim() || undefined,
                    sheet: excelSheet.trim() || undefined,
                    range: excelRange.trim() || undefined,
                  });
                  const d = res?.data as { values?: string[][]; errors?: string[] } | undefined;
                  if (Array.isArray(d?.values)) setExcelRows(d.values);
                  if (Array.isArray(d?.errors)) setExcelErrors(d.errors);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30"
              >
                Read &amp; Check Formulas
              </button>
            </div>

            {excelErrors.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                Formula errors detected: {excelErrors.join(", ")}
              </div>
            )}
            {excelRows.length > 0 && (
              <div className="overflow-x-auto border border-white/10 rounded-lg">
                <table className="w-full text-xs text-left">
                  <tbody>
                    {excelRows.slice(0, 20).map((row, ri) => (
                      <tr
                        key={ri}
                        className={ri === 0 ? "bg-white/5 font-semibold text-slate-100" : "border-t border-white/5 text-slate-300"}
                      >
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-2.5 py-1.5 whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Write, Format &amp; Chart</h2>
            <textarea
              value={excelWriteData}
              onChange={(e) => setExcelWriteData(e.target.value)}
              rows={4}
              placeholder="CSV rows to write (formulas like =SUM(B2:B5) supported)"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 font-mono"
            />
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={excelAutoFit}
                  onChange={(e) => setExcelAutoFit(e.target.checked)}
                />
                Auto-fit columns
              </label>
              <button
                type="button"
                disabled={busy || !excelWriteData.trim()}
                onClick={() =>
                  requestConfirm(
                    "Write Excel Range",
                    `Write rows starting at ${excelSheet || "Active Sheet"}!${excelRange || "A1"} and recalculate formulas?`,
                    "Write & Verify",
                    async () => {
                      const res = await runOffice("excel", "writeRange", {
                        filePath: excelFilePath.trim() || undefined,
                        sheet: excelSheet.trim() || undefined,
                        range: excelRange.trim() || "A1",
                        values: parse2DInput(excelWriteData),
                        autoFit: excelAutoFit,
                      });
                      const d = res?.data as { errors?: string[] } | undefined;
                      setExcelErrors(Array.isArray(d?.errors) ? d.errors : []);
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#021409]"
              >
                Write Range &amp; Verify
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-300">
                <input
                  type="checkbox"
                  checked={excelBold}
                  onChange={(e) => setExcelBold(e.target.checked)}
                />
                Bold
              </label>
              <input
                type="text"
                value={excelNumFormat}
                onChange={(e) => setExcelNumFormat(e.target.value)}
                placeholder="Format e.g. $#,##0.00"
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 w-36"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Format Excel Range",
                    `Format ${excelSheet || "Active Sheet"}!${excelRange || "selection"}?`,
                    "Format",
                    async () => {
                      await runOffice("excel", "formatRange", {
                        filePath: excelFilePath.trim() || undefined,
                        sheet: excelSheet.trim() || undefined,
                        range: excelRange.trim() || undefined,
                        bold: excelBold,
                        numberFormat: excelNumFormat.trim() || undefined,
                        autoFit: excelAutoFit,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-100"
              >
                Format Range
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2">
              <input
                type="text"
                value={excelChartTitle}
                onChange={(e) => setExcelChartTitle(e.target.value)}
                placeholder="Chart title"
                className="flex-1 min-w-[140px] px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Create Excel Chart",
                    `Insert chart "${excelChartTitle}" from ${excelRange || "selection"}?`,
                    "Create Chart",
                    async () => {
                      await runOffice("excel", "createChart", {
                        filePath: excelFilePath.trim() || undefined,
                        sheet: excelSheet.trim() || undefined,
                        range: excelRange.trim() || undefined,
                        title: excelChartTitle.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30"
              >
                Create Chart
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={excelPdfOut}
                onChange={(e) => setExcelPdfOut(e.target.value)}
                placeholder="Optional PDF output path"
                className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Export Excel to PDF",
                    `Export active worksheet to ${excelPdfOut || "workbook folder as .pdf"}?`,
                    "Export PDF",
                    async () => {
                      await runOffice("excel", "exportPdf", {
                        filePath: excelFilePath.trim() || undefined,
                        sheet: excelSheet.trim() || undefined,
                        outputPath: excelPdfOut.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-100"
              >
                Export PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POWERPOINT TAB */}
      {subTab === "powerpoint" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Slides &amp; Slide Show</h2>
            <input
              type="text"
              value={pptFilePath}
              onChange={(e) => setPptFilePath(e.target.value)}
              placeholder="Optional .pptx path if PowerPoint has none open"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const res = await runOffice("powerpoint", "readSlides", {
                    filePath: pptFilePath.trim() || undefined,
                  });
                  const d = res?.data as {
                    slides?: Array<{ index: number; title: string; body: string; notes: string }>;
                  } | undefined;
                  if (Array.isArray(d?.slides)) setPptSlides(d.slides);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30"
              >
                Read All Slides
              </button>
              {(["start", "prev", "next", "stop"] as const).map((act) => (
                <button
                  key={act}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runOffice("powerpoint", "slideShow", {
                      action: act,
                      filePath: pptFilePath.trim() || undefined,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 capitalize"
                >
                  {act}
                </button>
              ))}
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {pptSlides.map((sl) => (
                <div
                  key={sl.index}
                  className="p-3 rounded-lg bg-[#0B0F17] border border-white/10 space-y-1"
                >
                  <div className="text-xs font-semibold text-amber-300">
                    Slide {sl.index}: {sl.title}
                  </div>
                  {sl.body && <div className="text-xs text-slate-300 whitespace-pre-wrap">{sl.body}</div>}
                  {sl.notes && (
                    <div className="text-[11px] text-slate-500 italic">Notes: {sl.notes}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-100">Add / Update Slide &amp; Export</h2>
            <div className="grid grid-cols-4 gap-2">
              <input
                type="number"
                min={1}
                value={pptSlideIdx}
                onChange={(e) => setPptSlideIdx(e.target.value)}
                placeholder="#"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={pptTitle}
                onChange={(e) => setPptTitle(e.target.value)}
                placeholder="Slide title"
                className="col-span-3 px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
            </div>
            <textarea
              value={pptBody}
              onChange={(e) => setPptBody(e.target.value)}
              rows={3}
              placeholder="Slide body text..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
            />
            <textarea
              value={pptNotes}
              onChange={(e) => setPptNotes(e.target.value)}
              rows={2}
              placeholder="Speaker notes..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Add PowerPoint Slide",
                    `Append a new slide titled "${pptTitle || "New Slide"}"?`,
                    "Add Slide",
                    async () => {
                      await runOffice("powerpoint", "addSlide", {
                        title: pptTitle,
                        body: pptBody,
                        notes: pptNotes,
                        filePath: pptFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#021409]"
              >
                Add Slide
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    `Update Slide #${pptSlideIdx}`,
                    `Overwrite text/notes on slide ${pptSlideIdx}?`,
                    "Update Slide",
                    async () => {
                      await runOffice("powerpoint", "updateSlide", {
                        slideIndex: Number(pptSlideIdx) || 1,
                        title: pptTitle || undefined,
                        body: pptBody || undefined,
                        notes: pptNotes || undefined,
                        filePath: pptFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-100"
              >
                Update Slide #{pptSlideIdx}
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-2">
              <input
                type="text"
                value={pptFind}
                onChange={(e) => setPptFind(e.target.value)}
                placeholder="Find across deck"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={pptReplace}
                onChange={(e) => setPptReplace(e.target.value)}
                placeholder="Replace with"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !pptFind}
                onClick={() =>
                  requestConfirm(
                    "Replace Text in Deck",
                    `Replace "${pptFind}" with "${pptReplace}" across all slides?`,
                    "Replace",
                    async () => {
                      await runOffice("powerpoint", "replaceText", {
                        find: pptFind,
                        replace: pptReplace,
                        filePath: pptFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 disabled:opacity-50"
              >
                Replace Across Deck
              </button>
              <input
                type="text"
                value={pptPdfOut}
                onChange={(e) => setPptPdfOut(e.target.value)}
                placeholder="Optional PDF path"
                className="flex-1 min-w-[130px] px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  requestConfirm(
                    "Export Deck to PDF",
                    `Export presentation to ${pptPdfOut || "same folder as .pdf"}?`,
                    "Export PDF",
                    async () => {
                      await runOffice("powerpoint", "exportPdf", {
                        outputPath: pptPdfOut.trim() || undefined,
                        filePath: pptFilePath.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-100"
              >
                Export PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FILES & CONVERT TAB */}
      {subTab === "files" && (
        <div className="space-y-4">
          {/* Browser Drag-and-Drop Zone — WORKS LIVE IN WEB PREVIEW */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleDroppedFile(f);
            }}
            className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
              isDragging
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-white/15 bg-[#131924]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Upload className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-slate-100">
                    Quick Browser Inspector &amp; Converter
                  </div>
                  <div className="text-xs text-slate-400">
                    Drop any JSON, CSV, TSV, XML, Markdown, TXT, code file, or image to inspect, validate, edit, and convert CSV ↔ JSON right here.
                  </div>
                </div>
              </div>
              <label className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500 hover:bg-emerald-400 text-[#021409] cursor-pointer">
                Choose File
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleDroppedFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            {dropped && (
              <div className="mt-4 pt-4 border-t border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-100">{dropped.name}</span>
                    <span className="text-slate-400">
                      ({Math.max(1, Math.round(dropped.sizeBytes / 1024))} KB)
                    </span>
                    {dropped.validation && (
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] ${
                          dropped.validation.valid
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                        }`}
                      >
                        {dropped.validation.summary}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {dropped.ext === ".csv" && (
                      <button
                        type="button"
                        onClick={() => handleBrowserConvert("csv2json")}
                        className="px-2.5 py-1 rounded text-xs font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      >
                        CSV → JSON
                      </button>
                    )}
                    {dropped.ext === ".json" && (
                      <button
                        type="button"
                        onClick={() => handleBrowserConvert("json2csv")}
                        className="px-2.5 py-1 rounded text-xs font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      >
                        JSON → CSV
                      </button>
                    )}
                    {!dropped.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(dropped.name, dropped.textContent, dropped.mimeType)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-white/10 text-slate-100 hover:bg-white/15"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDropped(null)}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {dropped.imageUrl ? (
                  <img
                    src={dropped.imageUrl}
                    alt={dropped.name}
                    className="max-h-64 rounded-lg border border-white/10"
                  />
                ) : (
                  <textarea
                    value={dropped.textContent}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDropped({
                        ...dropped,
                        textContent: val,
                        validation: validateLocalText(dropped.ext, val),
                      });
                    }}
                    rows={8}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200 font-mono"
                  />
                )}
              </div>
            )}
          </div>

          {/* Local Windows File Engine Controls */}
          <div className="bg-[#131924] border border-white/10 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Wrench className="w-4 h-4 text-emerald-400" />
                Windows Local File Engine
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {cliTools ? (
                  (["pandoc", "libreOffice", "ffmpeg", "pdftotext"] as const).map((k) => (
                    <span
                      key={k}
                      className={`px-2 py-0.5 rounded border ${
                        cliTools[k]
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                          : "bg-white/5 border-white/10 text-slate-500"
                      }`}
                    >
                      {k}: {cliTools[k] ? "Ready" : "Missing"}
                    </span>
                  ))
                ) : (
                  <button
                    type="button"
                    onClick={() => void detectTools()}
                    className="text-emerald-400 hover:text-emerald-300"
                  >
                    Detect CLI tools
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                placeholder="File or folder path (e.g. ~/Downloads)"
                className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={fileDest}
                onChange={(e) => setFileDest(e.target.value)}
                placeholder="Optional destination path"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  void runFileEngine({ operation: "inspect", path: filePath.trim() })
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#021409] disabled:opacity-50"
              >
                Inspect Path
              </button>
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  void runFileEngine({ operation: "listArchive", path: filePath.trim() })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-50"
              >
                <Archive className="w-3.5 h-3.5" />
                List ZIP
              </button>
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  requestConfirm(
                    "Extract ZIP Archive",
                    `Extract "${filePath}" to ${fileDest || "adjacent folder"}?`,
                    "Extract",
                    async () => {
                      await runFileEngine({
                        operation: "extractArchive",
                        path: filePath.trim(),
                        destination: fileDest.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-50"
              >
                Extract ZIP
              </button>
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  requestConfirm(
                    "Create ZIP Archive",
                    `Compress "${filePath}" into ${fileDest || `${filePath}.zip`}?`,
                    "Create ZIP",
                    async () => {
                      await runFileEngine({
                        operation: "createArchive",
                        path: filePath.trim(),
                        destination: fileDest.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-50"
              >
                Create ZIP
              </button>
              <select
                value={fileToFormat}
                onChange={(e) => setFileToFormat(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              >
                <option value="json">to .json</option>
                <option value="csv">to .csv</option>
                <option value="pdf">to .pdf</option>
                <option value="docx">to .docx</option>
                <option value="html">to .html</option>
                <option value="md">to .md</option>
                <option value="mp3">to .mp3</option>
                <option value="png">to .png</option>
              </select>
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  requestConfirm(
                    "Convert File",
                    `Convert "${filePath}" to .${fileToFormat}?`,
                    "Convert",
                    async () => {
                      await runFileEngine({
                        operation: "convertFile",
                        path: filePath.trim(),
                        toFormat: fileToFormat,
                        destination: fileDest.trim() || undefined,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 disabled:opacity-50"
              >
                Convert
              </button>
              <button
                type="button"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  void runFileEngine({
                    operation: "organizeFolder",
                    path: filePath.trim(),
                    dryRun: true,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 disabled:opacity-50"
              >
                <FolderSync className="w-3.5 h-3.5" />
                Preview Organize
              </button>
            </div>

            {/* Headless .docx XML Find/Replace */}
            <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2">
              <input
                type="text"
                value={docxFind}
                onChange={(e) => setDocxFind(e.target.value)}
                placeholder="Headless .docx find text (auto-backed-up)"
                className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <input
                type="text"
                value={docxReplace}
                onChange={(e) => setDocxReplace(e.target.value)}
                placeholder="Replace with"
                className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
              />
              <button
                type="button"
                disabled={busy || !filePath.trim() || !docxFind}
                onClick={() =>
                  requestConfirm(
                    "Headless .docx Edit",
                    `Back up and replace "${docxFind}" with "${docxReplace}" directly inside "${filePath}" without opening Word?`,
                    "Backup & Replace",
                    async () => {
                      await runFileEngine({
                        operation: "docxFindReplace",
                        path: filePath.trim(),
                        find: docxFind,
                        replace: docxReplace,
                      });
                    }
                  )
                }
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 disabled:opacity-50"
              >
                .docx Replace
              </button>
            </div>

            {/* Result Output */}
            {fileResult && (
              <div className="pt-3 border-t border-white/10 space-y-2">
                {fileResult.validation && (
                  <div
                    className={`inline-block px-2.5 py-1 rounded text-xs border ${
                      fileResult.validation.valid
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    }`}
                  >
                    {fileResult.validation.summary}
                  </div>
                )}
                {fileResult.plan && fileResult.plan.length > 0 && (
                  <div className="space-y-2">
                    <div className="max-h-48 overflow-y-auto border border-white/10 rounded-lg divide-y divide-white/5 text-xs">
                      {fileResult.plan.map((item, i) => (
                        <div key={i} className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-200 truncate">{item.file}</span>
                          <span className="text-amber-300 shrink-0 inline-flex items-center gap-1">
                            <ArrowRight className="w-3 h-3" />
                            {item.category}/
                          </span>
                        </div>
                      ))}
                    </div>
                    {fileResult.dryRun && (
                      <button
                        type="button"
                        onClick={() =>
                          requestConfirm(
                            "Apply Folder Organization",
                            `Move ${fileResult.plan?.length || 0} file(s) into category subfolders inside "${filePath}"?`,
                            "Move Files",
                            async () => {
                              await runFileEngine({
                                operation: "organizeFolder",
                                path: filePath.trim(),
                                dryRun: false,
                              });
                            }
                          )
                        }
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950"
                      >
                        Apply Move Plan
                      </button>
                    )}
                  </div>
                )}
                {fileResult.entries && fileResult.entries.length > 0 && (
                  <pre className="max-h-52 overflow-y-auto p-3 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-300 font-mono">
                    {fileResult.entries
                      .map((e) =>
                        typeof e === "string"
                          ? e
                          : `${e.isDirectory ? "[DIR] " : "      "}${e.name}`
                      )
                      .join("\n")}
                  </pre>
                )}
                {fileResult.preview && (
                  <pre className="max-h-60 overflow-y-auto p-3 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-slate-300 font-mono whitespace-pre-wrap">
                    {fileResult.preview}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PIPELINES TAB */}
      {subTab === "pipelines" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              title: "Excel Range → Chart → PowerPoint",
              desc: "Read the selected Excel cells, verify zero formula errors, build a summary chart, and add a presentation slide with takeaways.",
              prompt:
                "Call officeContext to inspect my open Excel selection and PowerPoint deck. Read the selected Excel range with formula error checking, propose a summary chart, and add a new slide in PowerPoint summarizing the key numbers with speaker notes.",
            },
            {
              title: "Word Doc Summary → PDF → Outlook Draft",
              desc: "Read your active Word document, draft an executive summary, export a PDF copy, and prepare an Outlook email draft for approval.",
              prompt:
                "Read my active Microsoft Word document using officeWord. Summarize it in 5 bullet points, export the document to PDF, and prepare an Outlook email draft attaching/referencing the summary for my review before sending.",
            },
            {
              title: "Inspect Selected Explorer Files",
              desc: "Grab whatever files you currently highlighted in Windows File Explorer and inspect, validate, or summarize them.",
              prompt:
                "Call officeContext to get my currently selected files in Windows File Explorer. Then inspect each file using universalFile and summarize contents, sizes, and any validation issues.",
            },
            {
              title: "Preview Downloads Auto-Organization",
              desc: "Run a safe dry-run plan to group loose files in Downloads into Documents, PDFs, Spreadsheets, Images, Code, and Archives.",
              prompt:
                "Run universalFile with operation='organizeFolder', path='~/Downloads', and dryRun=true. Show me the exact move plan grouped by category and wait for my confirmation before moving anything.",
            },
          ].map((pipe) => (
            <div
              key={pipe.title}
              className="bg-[#131924] border border-white/10 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="text-sm font-semibold text-slate-100">{pipe.title}</div>
                <p className="text-xs text-slate-400 leading-relaxed">{pipe.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => onSendToChat(pipe.prompt)}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30"
              >
                <Play className="w-3 h-3" />
                Run Guided Pipeline
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[#131924] border border-amber-500/35 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-100">{confirmState.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{confirmState.detail}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmState.run;
                  setConfirmState(null);
                  await fn();
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950"
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
