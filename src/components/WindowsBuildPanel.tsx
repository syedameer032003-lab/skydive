import React, { useState } from "react";
import { Check, Copy, ExternalLink, Laptop, Monitor, RefreshCw, Shield } from "lucide-react";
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

const BUILD_COMMANDS = `npm install -D electron electron-builder concurrently wait-on
npm run electron:dev
npm run electron:win`;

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
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const handleCheckUpdates = async () => {
    if (!window.skydiveDesktop?.checkForUpdates) {
      setUpdateStatus("Auto-updater check runs inside the installed Windows .exe build.");
      return;
    }
    setCheckingUpdates(true);
    try {
      const res = await window.skydiveDesktop.checkForUpdates();
      setUpdateStatus(res.message);
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_COMMANDS);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      if (window.skydiveDesktop) {
        await window.skydiveDesktop.writeClipboardText(BUILD_COMMANDS).catch(() => {});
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Windows Desktop Runtime &amp; Packaging
          </h1>
          <p className="text-sm text-slate-400">
            Active environment: <span className="text-slate-200 font-medium">{runtimeLabel}</span>
            {isElectron && (
              <span className="ml-2 font-mono text-xs text-sky-400">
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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {pipActive ? "Focus Always-On-Top Window" : "Launch OS Always-On-Top Window"}
            </button>
          )}
        </div>
      </div>

      {/* Compatibility Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Native Windows Admin Shell
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Packaged builds embed <code className="text-slate-200">requireAdministrator</code> UAC elevation, a self-contained Express + WebSocket backend (<code className="text-slate-200">electron/embedded-server.cjs</code>), and a persistent DPI-aware Win32 <code className="text-slate-200">SendInput</code> automation worker.
          </p>

          <ul className="space-y-2 text-xs text-slate-300">
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>Windows UAC Manifest</span>
              <span className="font-mono text-slate-400">requireAdministrator</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>Win32 Control Engine</span>
              <span className="font-mono text-slate-400">PerMonitorV2 SendInput</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>Always-On-Top Z-Order</span>
              <span className="font-mono text-slate-400">screen-saver level</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>Windows Backdrop</span>
              <span className="font-mono text-slate-400">frameless transparent + opacity</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>Click-Through Forwarding</span>
              <span className="font-mono text-slate-400">setIgnoreMouseEvents</span>
            </li>
            <li className="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>God Mode Admin Engine</span>
              <span className="font-mono text-slate-400">PowerShell + Process + Files</span>
            </li>
            <li className="flex items-center justify-between py-1.5">
              <span>Standalone Backend</span>
              <span className="font-mono text-slate-400">auto port + .env lookup</span>
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">
              Build Single-Shot Windows Installer (.exe)
            </h2>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B0F17] border border-white/10 text-slate-200 hover:bg-white/10 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy Commands"}
            </button>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Run these commands in Windows PowerShell inside the exported project folder to test locally or produce a standalone Admin-enabled <code className="text-slate-200">.exe</code> installer:
          </p>
          <pre className="rounded-lg bg-[#0B0F17] border border-white/10 p-4 text-xs font-mono text-sky-300 overflow-x-auto leading-relaxed">
            {BUILD_COMMANDS}
          </pre>
          <p className="text-xs text-slate-400 leading-relaxed">
            Once installed, Skydive automatically launches its embedded server and reads <code className="text-slate-200">GEMINI_API_KEY</code> from Windows environment variables or a <code className="text-slate-200">.env</code> file next to <code className="text-slate-200">Skydive.exe</code>.
          </p>
          {isElectron && !hasApiKey && (
            <div className="rounded-lg border border-amber-400/35 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-200">
              Desktop API key not detected in environment. Place a <code className="text-amber-100">.env</code> file containing <code className="text-amber-100">GEMINI_API_KEY=...</code> next to <code className="text-amber-100">Skydive.exe</code> or in <code className="text-amber-100">%APPDATA%\Skydive\.env</code> and relaunch.
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            <span className="text-[11px] text-slate-400">
              CI Workflow: <code className="text-slate-200">.github/workflows/build-windows.yml</code>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checkingUpdates}
                onClick={() => void handleCheckUpdates()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
              >
                {checkingUpdates ? "Checking..." : "Check Updates"}
              </button>
              {isElectron && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.skydiveDesktop?.downloadUpdate?.();
                    if (res) setUpdateStatus(res.message);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500/20 border border-sky-400/30 text-sky-200 hover:bg-sky-500/30"
                >
                  Download
                </button>
              )}
            </div>
          </div>
          {updateStatus && (
            <p className="text-[11px] text-sky-300">{updateStatus}</p>
          )}
          <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 text-[11px] text-slate-400 space-y-1">
            <div className="font-semibold text-slate-200">
              Windows Code Signing &amp; SmartScreen Trust Checklist
            </div>
            <div>1. Obtain an EV or OV Windows Authenticode `.pfx` certificate.</div>
            <div>2. Set GitHub Secrets <code className="text-slate-200">CSC_LINK</code> and <code className="text-slate-200">CSC_KEY_PASSWORD</code>.</div>
            <div>3. Uncomment the <code className="text-slate-200">publish</code> block in <code className="text-slate-200">electron-builder.yml</code> for one-click updates.</div>
          </div>
        </div>
      </div>

      {/* Native Desktop Window Picker (Electron) */}
      <div className="rounded-xl border border-white/10 bg-[#131924] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-slate-100">
              Windows Monitor &amp; Window Capture Sources
            </h2>
            <p className="text-xs text-slate-400">
              Capture mode: <span className="text-slate-200 font-medium uppercase">{captureMode}</span> — switch to Snapshot if your dual-GPU setup rejects WebRTC capture.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0F17] border border-white/10">
            {(["auto", "webrtc", "snapshot"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeCaptureMode(m)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium uppercase ${
                  captureMode === m
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-xs text-slate-400">
              {isElectron
                ? "Select any active Windows monitor or application window directly via Electron desktopCapturer."
                : "Running in web browser mode — screen capture uses your browser's native Windows display & window picker when you click Share Screen."}
            </p>
          </div>
          {isElectron && (
            <button
              type="button"
              onClick={handleRefreshSources}
              disabled={loadingSources}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15 transition-colors"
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
                className="group text-left rounded-lg border border-white/10 bg-[#0B0F17] overflow-hidden hover:border-sky-400 transition-colors"
              >
                {src.thumbnailDataUrl ? (
                  <img
                    src={src.thumbnailDataUrl}
                    alt={src.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-24 object-cover bg-slate-900"
                  />
                ) : (
                  <div className="w-full h-24 bg-slate-900 flex items-center justify-center text-slate-500">
                    <Monitor className="w-6 h-6" />
                  </div>
                )}
                <div className="px-2.5 py-2 flex items-center gap-1.5 text-xs text-slate-200 truncate">
                  <Monitor className="w-3 h-3 text-slate-400 shrink-0" />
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
