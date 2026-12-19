const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("skydiveDesktop", {
  getRuntime: () => ipcRenderer.invoke("skydive:get-runtime"),
  relaunchAsAdmin: () => ipcRenderer.invoke("skydive:relaunch-as-admin"),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke("skydive:set-always-on-top", enabled),
  setOpacity: (opacity) => ipcRenderer.invoke("skydive:set-opacity", opacity),
  setClickThrough: (enabled) => ipcRenderer.invoke("skydive:set-click-through", enabled),
  setCompactMode: (compact) => ipcRenderer.invoke("skydive:set-compact-mode", compact),
  setLaunchOnStartup: (enabled) => ipcRenderer.invoke("skydive:set-launch-on-startup", enabled),
  executeDesktopAction: (payload) =>
    ipcRenderer.invoke("skydive:execute-desktop-action", payload),
  executeGodAction: (payload) =>
    ipcRenderer.invoke("skydive:execute-god-action", payload),
  getSystemSnapshot: () => ipcRenderer.invoke("skydive:get-system-snapshot"),
  readClipboardText: () => ipcRenderer.invoke("skydive:read-clipboard-text"),
  writeClipboardText: (text) => ipcRenderer.invoke("skydive:write-clipboard-text", text),
  showNotification: (title, body) =>
    ipcRenderer.invoke("skydive:show-notification", title, body),
  listFileBackups: () => ipcRenderer.invoke("skydive:list-file-backups"),
  restoreFileBackup: (backupId) =>
    ipcRenderer.invoke("skydive:restore-file-backup", backupId),
  getAuditLog: () => ipcRenderer.invoke("skydive:get-audit-log"),
  appendAuditLog: (entry) => ipcRenderer.invoke("skydive:append-audit-log", entry),
  clearAuditLog: () => ipcRenderer.invoke("skydive:clear-audit-log"),
  checkForUpdates: () => ipcRenderer.invoke("skydive:check-for-updates"),
  downloadUpdate: () => ipcRenderer.invoke("skydive:download-update"),
  installUpdate: () => ipcRenderer.invoke("skydive:install-update"),
  getForegroundWindowInfo: () => ipcRenderer.invoke("skydive:get-foreground-app"),
  ocrActiveWindow: () => ipcRenderer.invoke("skydive:ocr-active-window"),
  outlookAction: (payload) => ipcRenderer.invoke("skydive:outlook-action", payload),
  officeAction: (payload) => ipcRenderer.invoke("skydive:office-action", payload),
  fileEngineAction: (payload) => ipcRenderer.invoke("skydive:file-engine-action", payload),
  getSystemHealth: () => ipcRenderer.invoke("skydive:get-system-health"),
  readFileText: (filePath) => ipcRenderer.invoke("skydive:read-file-text", filePath),
  getClipboardHistory: () => ipcRenderer.invoke("skydive:get-clipboard-history"),
  clearClipboardHistory: () => ipcRenderer.invoke("skydive:clear-clipboard-history"),
  setPermissionRules: (rules) => ipcRenderer.invoke("skydive:set-permission-rules", rules),
  setControlPermissions: (perms) =>
    ipcRenderer.invoke("skydive:set-control-permissions", perms),
  setTakeoverMonitor: (enabled) =>
    ipcRenderer.invoke("skydive:set-takeover-monitor", enabled),
  releaseAllInputs: () => ipcRenderer.invoke("skydive:release-all-inputs"),
  getInputDiagnostics: () => ipcRenderer.invoke("skydive:get-input-diagnostics"),
  setInputConfig: (patch) => ipcRenderer.invoke("skydive:set-input-config", patch),
  setAiCursorConfig: (cfg) => ipcRenderer.invoke("skydive:set-ai-cursor-config", cfg),
  setIgnoreMouseDynamic: (ignore) => ipcRenderer.send("skydive:set-ignore-mouse-dynamic", Boolean(ignore)),
  fitOverlayBounds: (opts) => ipcRenderer.send("skydive:fit-overlay-bounds", opts),
  calibrateMouse: (opts) => ipcRenderer.invoke("skydive:calibrate-mouse", opts),
  listInstalledApps: (opts) => ipcRenderer.invoke("skydive:list-installed-apps", opts),
  launchApp: (opts) => ipcRenderer.invoke("skydive:launch-app", opts),
  setDesktopAnnotations: (annotations) =>
    ipcRenderer.invoke("skydive:set-desktop-annotations", annotations),
  setGhostTarget: (ghost) => ipcRenderer.invoke("skydive:set-ghost-target", ghost),
  clearDesktopOverlay: () => ipcRenderer.invoke("skydive:clear-desktop-overlay"),
  registerShortcuts: (shortcutMap) => ipcRenderer.invoke("skydive:register-shortcuts", shortcutMap),
  setPreferredSource: (sourceId) => ipcRenderer.invoke("skydive:set-preferred-source", sourceId),
  setCaptureLoopbackDisabled: (disabled) =>
    ipcRenderer.invoke("skydive:set-capture-loopback-disabled", disabled),
  getDesktopSources: (opts) => ipcRenderer.invoke("skydive:get-desktop-sources", opts),
  captureScreenFrame: (sourceId) =>
    ipcRenderer.invoke("skydive:capture-screen-frame", sourceId),
  windowControl: (action) => ipcRenderer.invoke("skydive:window-control", action),
  onShortcutTriggered: (callback) => {
    const listener = (_event, actionId) => callback(actionId);
    ipcRenderer.on("skydive:shortcut-triggered", listener);
    return () => ipcRenderer.removeListener("skydive:shortcut-triggered", listener);
  },
  onPhysicalTakeover: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("skydive:physical-takeover", listener);
    return () => ipcRenderer.removeListener("skydive:physical-takeover", listener);
  },
  onQuickPaletteToggle: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("skydive:toggle-quick-palette", listener);
    return () => ipcRenderer.removeListener("skydive:toggle-quick-palette", listener);
  },
  onWindowStateSync: (callback) => {
    const listener = (_event, statePatch) => callback(statePatch);
    ipcRenderer.on("skydive:window-state-sync", listener);
    return () => ipcRenderer.removeListener("skydive:window-state-sync", listener);
  },
  onAiCursorEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("skydive:ai-cursor-event", listener);
    return () => ipcRenderer.removeListener("skydive:ai-cursor-event", listener);
  },
});
