import { useState } from "react";
import { Check, Copy, ExternalLink, FolderOpen, Laptop, Monitor, RefreshCw, Shield } from "lucide-react";
import type { DesktopSourceItem, ScreenCaptureMode } from "../types/skydive";

interface WindowsBuildPanelProps {
  isElectron: boolean;
  isElevated: boolean;
  hasApiKey?: boolean;
  runtimeLabel: string;
  pipSupported: boolean;
  pipActive: boolean;
  captureMode: ScreenCaptureMode;
  onChangeCaptureMode: (mode: ScreenCaptureMode) => void;
  onLaunchPip: () => void;
  onRelaunchAsAdmin: () => void;
  onSelectElectronSource: (sourceId: string, displayId?: string) => void;
}

const BUILD_COMMAND = `npm run electron:win`;

export function WindowsBuildPanel({
  isElectron,
  isElevated,
  hasApiKey = true,
  runtimeLabel,
  pipSupported,
  pipActive,
  captureMode,
  onChangeCaptureMode,
  onLaunchPip,
  onRelaunchAsAdmin,
  onSelectElectronSource,
}: WindowsBuildPanelProps) {
  const [copied, setCopied] = useState(false);
  const [sources, setSources] = useState<DesktopSourceItem[]>([]);
  const [loadingSources, setLoadingSources] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      if (window.skydiveDesktop) {
        await window.skydiveDesktop.writeClipboardText(BUILD_COMMAND).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  const handleRefreshSources = async () => {
    if (!window.skydiveDesktop) return;
    setLoadingSources(true);
    setSourceError(null);
    try {
      const list = await window.skydiveDesktop.getDesktopSources({ includeThumbnails: true });
      setSources(list);
      if (list.length === 0) {
        setSourceError("No capturable monitors or windows were returned by Windows.");
      }
    } catch (err: unknown) {
      setSources([]);
      setSourceError(
        err instanceof Error ? err.message : "Failed to scan desktop capture sources."
      );
    } finally {
      setLoadingSources(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-emerald-400/15 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-emerald-50">
            Windows App (win-unpacked)
          </h1>
          <p className="text-sm text-emerald-200/60">
            Active environment: <span className="text-emerald-100 font-medium">{runtimeLabel}</span>
            {isElectron && (
              <span className="ml-2 font-mono text-xs text-emerald-400">
                · {isElevated ? "Administrator (Full Control)" : "Standard User"}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isElectron && !isElevated && (
            <button
              type="button"
              onClick={onRelaunchAsAdmin}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Shield className="w-3.5 h-3.5" />
              Relaunch as Admin
            </button>
          )}

          {pipSupported && !isElectron && (
            <button
              type="button"
              onClick={onLaunchPip}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-400 text-[#021409] hover:bg-emerald-300 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {pipActive ? "Focus Always-On-Top Window" : "Launch OS Always-On-Top Window"}
            </button>
          )}
        </div>
      </div>

      {/* Single win-unpacked Build Card */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-emerald-50">
              Single App Folder: release\win-unpacked
            </h2>
          </div>
          <p className="text-xs text-emerald-200/65 leading-relaxed">
            Windows builds output only the ready-to-run <code className="text-emerald-200">release\win-unpacked</code> folder containing <code className="text-emerald-200">Skydive.exe</code>. No extra installers, portable archives, or update files are generated.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#020a05] border border-emerald-400/15 px-4 py-3">
            <code className="text-xs font-mono text-emerald-300">{BUILD_COMMAND}</code>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-xs text-emerald-200/55 leading-relaxed">
            Run <code className="text-emerald-200">release\win-unpacked\Skydive.exe</code> directly on your laptop (or double-click <code className="text-emerald-200">build-windows.bat</code> to build it). Place <code className="text-emerald-200">.env</code> with <code className="text-emerald-200">GEMINI_API_KEY</code> next to <code className="text-emerald-200">Skydive.exe</code>.
          </p>
          {isElectron && !hasApiKey && (
            <div className="rounded-lg border border-amber-400/35 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-200">
              API key not found. Add <code className="text-amber-100">GEMINI_API_KEY=...</code> in <code className="text-amber-100">.env</code> inside <code className="text-amber-100">release\win-unpacked</code> and relaunch.
            </div>
          )}
        </div>

        <div className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-emerald-50">
              Active Desktop Runtime
            </h2>
          </div>
          <ul className="space-y-2 text-xs text-emerald-100/85">
            <li className="flex items-center justify-between py-1.5 border-b border-emerald-400/10">
              <span>Output Folder</span>
              <span className="font-mono text-emerald-300">release\win-unpacked</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-emerald-400/10">
              <span>UAC Elevation</span>
              <span className="font-mono text-emerald-300/80">requireAdministrator</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-emerald-400/10">
              <span>Input Engine</span>
              <span className="font-mono text-emerald-300/80">PerMonitorV2 SendInput</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-emerald-400/10">
              <span>Always-On-Top</span>
              <span className="font-mono text-emerald-300/80">screen-saver level</span>
            </li>
            <li className="flex items-center justify-between py-1.5">
              <span>Automation Brain</span>
              <span className="font-mono text-emerald-300/80">Full Permissions + Auto-Retry</span>
            </li>
          </ul>
        </div>
      </div>

      {/* Native Desktop Window Picker (Electron) */}
      <div className="rounded-xl border border-emerald-400/15 bg-[#031108]/80 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-emerald-50">
              Screen Capture Sources
            </h2>
            <p className="text-xs text-emerald-200/60">
              Capture mode: <span className="text-emerald-100 font-medium uppercase">{captureMode}</span> — switch to Snapshot if your GPU rejects WebRTC capture.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#020a05] border border-emerald-400/15">
            {(["auto", "webrtc", "snapshot"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeCaptureMode(m)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium uppercase ${
                  captureMode === m
                    ? "bg-emerald-400 text-[#021409] font-semibold"
                    : "text-emerald-300/65 hover:text-emerald-100"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-emerald-200/60">
            {isElectron
              ? "Select any active Windows monitor or application window."
              : "Web mode uses your browser's native display picker when you click Screen."}
          </p>
          {isElectron && (
            <button
              type="button"
              onClick={handleRefreshSources}
              disabled={loadingSources}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {loadingSources ? "Scanning..." : "Refresh Sources"}
            </button>
          )}
        </div>

        {isElectron && sourceError && (
          <div className="rounded-lg border border-rose-400/35 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200">
            {sourceError}
          </div>
        )}

        {isElectron && sources.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2">
            {sources.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => onSelectElectronSource(src.id, src.displayId)}
                className="group text-left rounded-lg border border-emerald-400/15 bg-[#020a05] overflow-hidden hover:border-emerald-400 transition-colors"
              >
                {src.thumbnailDataUrl ? (
                  <img
                    src={src.thumbnailDataUrl}
                    alt={src.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-24 object-cover bg-black"
                  />
                ) : (
                  <div className="w-full h-24 bg-black flex items-center justify-center text-emerald-700">
                    <Monitor className="w-6 h-6" />
                  </div>
                )}
                <div className="px-2.5 py-2 flex items-center gap-1.5 text-xs text-emerald-100 truncate">
                  <Monitor className="w-3 h-3 text-emerald-400/70 shrink-0" />
                  <span className="truncate">{src.name}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
