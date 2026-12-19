const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  Notification,
  screen,
  session,
  shell,
} = require("electron");
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { sendOfficeCommand, resetOfficeWorker } = require("./office-engine.cjs");
const { executeFileEngineAction } = require("./file-engine.cjs");
const {
  setAiCursorConfig,
  emitAiCursorEvent,
  hideAiCursor,
  destroyAiCursorWindow,
} = require("./cursor-overlay.cjs");

app.setAppUserModelId("com.skydive.desktop");

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let embeddedServerHandle = null;
let activeAppUrl = process.env.SKYDIVE_URL || "http://localhost:3000";
let registeredAccelerators = [];
let takeoverTimer = null;
let lastCursorPos = null;
let lastProgrammaticAt = 0;
let isExecutingAction = false;
let lastCompactMode = null;
let preferredDisplaySourceId = null;
let disableLoopbackNextDisplayMedia = false;
let elevationPromise = null;
let isClickThroughLocked = false;
let isAlwaysOnTopState = true;
let trayContextMenu = null;
let inputIntegrityConfig = {
  profile: "balanced", // "fast" | "balanced" | "compatible"
  typingMode: "auto", // "auto" | "unicode" | "clipboard"
  clipboardThreshold: 140,
  restoreClipboard: true,
  takeoverThresholdPx: 48,
};
let lastInputTick = 0;

function loadDotEnvFiles() {
  const candidates = [
    path.join(path.dirname(app.getPath("exe")), ".env"),
    path.join(app.getPath("userData"), ".env"),
    process.resourcesPath ? path.join(process.resourcesPath, ".env") : "",
    path.join(process.cwd(), ".env"),
  ].filter(Boolean);

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable env files
    }
  }
}

function checkIsElevated() {
  if (elevationPromise) return elevationPromise;
  if (process.platform !== "win32") {
    elevationPromise = Promise.resolve(false);
    return elevationPromise;
  }
  const pending = new Promise((resolve) => {
    execFile("net", ["session"], { windowsHide: true, timeout: 4000 }, (err) => {
      if (err && err.killed) {
        // Clear cached promise on transient timeout so next check can retry cleanly
        elevationPromise = null;
        resolve(false);
        return;
      }
      resolve(!err);
    });
  });
  elevationPromise = pending;
  return pending;
}

function relaunchAsAdmin() {
  if (process.platform !== "win32") return Promise.resolve(false);
  return new Promise((resolve) => {
    const exePath = process.execPath.replace(/'/g, "''");
    const args = process.argv.slice(1);
    const argList =
      args.length > 0
        ? `-ArgumentList @(${args.map((a) => `'${String(a).replace(/'/g, "''")}'`).join(",")})`
        : "";
    const psCmd = `Start-Process -FilePath '${exePath}' ${argList} -Verb RunAs`;

    // Release single-instance lock BEFORE spawning elevated instance so it doesn't self-quit
    try {
      app.releaseSingleInstanceLock();
    } catch {
      // Ignore release errors
    }

    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psCmd],
      { windowsHide: true, timeout: 15000 },
      (err) => {
        if (err) {
          // User declined UAC or launch failed; reclaim single-instance lock
          try {
            app.requestSingleInstanceLock();
          } catch {
            // Ignore
          }
          resolve(false);
          return;
        }
        isQuitting = true;
        resolve(true);
        setTimeout(() => app.exit(0), 120);
      }
    );
  });
}

function toElectronAccelerator(combo) {
  if (!combo || typeof combo !== "string") return "";
  const aliasMap = {
    ctrl: "CommandOrControl",
    control: "CommandOrControl",
    win: "Super",
    meta: "Super",
    cmd: "Super",
    space: "Space",
    esc: "Escape",
    escape: "Escape",
    del: "Delete",
    delete: "Delete",
    ins: "Insert",
    insert: "Insert",
    pgup: "PageUp",
    pageup: "PageUp",
    pgdn: "PageDown",
    pagedown: "PageDown",
    enter: "Return",
    return: "Return",
    tab: "Tab",
    backspace: "Backspace",
    arrowup: "Up",
    up: "Up",
    arrowdown: "Down",
    down: "Down",
    arrowleft: "Left",
    left: "Left",
    arrowright: "Right",
    right: "Right",
    home: "Home",
    end: "End",
    comma: ",",
    period: ".",
    minus: "-",
    plus: "Plus",
  };
  return combo
    .split("+")
    .map((part) => {
      const p = part.trim();
      const mapped = aliasMap[p.toLowerCase()];
      if (mapped) return mapped;
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .filter(Boolean)
    .join("+");
}

function toDisplayPoints(nx, ny, displayId) {
  const displays = screen.getAllDisplays();
  let targetDisplay = screen.getPrimaryDisplay();
  if (displayId) {
    const found = displays.find((d) => String(d.id) === String(displayId));
    if (found) targetDisplay = found;
  }
  const bounds = targetDisplay?.bounds || { x: 0, y: 0, width: 1920, height: 1080 };
  const clampedX = Math.max(0, Math.min(1000, Number(nx) || 0));
  const clampedY = Math.max(0, Math.min(1000, Number(ny) || 0));
  const dipPoint = {
    x: Math.round(bounds.x + (clampedX / 1000) * Math.max(1, bounds.width - 1)),
    y: Math.round(bounds.y + (clampedY / 1000) * Math.max(1, bounds.height - 1)),
  };
  return {
    dipPoint,
    screenPoint: screen.dipToScreenPoint(dipPoint),
  };
}

function isDipPointInsideMainWindow(dipPt) {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return false;
  const b = mainWindow.getBounds();
  return (
    dipPt.x >= b.x &&
    dipPt.x <= b.x + b.width &&
    dipPt.y >= b.y &&
    dipPt.y <= b.y + b.height
  );
}

function isDipPathInsideMainWindow(startPt, endPt, samples = 10) {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return false;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const pt = {
      x: Math.round(startPt.x + (endPt.x - startPt.x) * t),
      y: Math.round(startPt.y + (endPt.y - startPt.y) * t),
    };
    if (isDipPointInsideMainWindow(pt)) return true;
  }
  return false;
}

function getInputTimingPreset(profileName) {
  const p = String(profileName || inputIntegrityConfig.profile || "balanced").toLowerCase();
  if (p === "fast") {
    return { clickHoldMs: 16, doubleClickGapMs: 45, dragHoverMs: 35, keyHoldMs: 12, modGapMs: 6, typeChunkDelayMs: 2, glideMaxSteps: 10, glideStepMs: 4 };
  }
  if (p === "compatible") {
    return { clickHoldMs: 45, doubleClickGapMs: 85, dragHoverMs: 120, keyHoldMs: 35, modGapMs: 18, typeChunkDelayMs: 12, glideMaxSteps: 22, glideStepMs: 9 };
  }
  return { clickHoldMs: 26, doubleClickGapMs: 65, dragHoverMs: 65, keyHoldMs: 22, modGapMs: 11, typeChunkDelayMs: 5, glideMaxSteps: 16, glideStepMs: 6 };
}

// Persistent DPI-aware Win32 automation worker
const WIN32_WORKER_BOOTSTRAP = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class SkydiveWin32 {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {
    public int dx; public int dy; public int mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT {
    public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWAREINPUT {
    public uint uMsg; public ushort wParamL; public ushort wParamH;
  }
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO {
    public uint cbSize; public uint dwTime;
  }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT Point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool LockWorkStation();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();

  private const uint INPUT_MOUSE = 0;
  private const uint INPUT_KEYBOARD = 1;
  private const uint MOUSEEVENTF_MOVE = 0x0001;
  private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  private const uint MOUSEEVENTF_LEFTUP = 0x0004;
  private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  private const uint MOUSEEVENTF_WHEEL = 0x0800;
  private const uint MOUSEEVENTF_HWHEEL = 0x01000;
  private const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
  private const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
  private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
  private const uint KEYEVENTF_KEYUP = 0x0002;
  private const uint KEYEVENTF_UNICODE = 0x0004;
  private const uint KEYEVENTF_SCANCODE = 0x0008;
  private const uint GA_ROOT = 2;

  public static int LastWin32Error = 0;
  public static uint LastSentCount = 0;
  public static uint LastExpectedCount = 0;

  public static void InitDpi() {
    try { SetProcessDpiAwarenessContext((IntPtr)(-4)); }
    catch { try { SetProcessDPIAware(); } catch { } }
  }

  public static int[] GetVirtualBounds() {
    int vx = GetSystemMetrics(76);
    int vy = GetSystemMetrics(77);
    int vw = Math.Max(1, GetSystemMetrics(78));
    int vh = Math.Max(1, GetSystemMetrics(79));
    return new int[] { vx, vy, vw, vh };
  }

  public static POINT ClampToVirtualDesktop(int x, int y) {
    int[] b = GetVirtualBounds();
    POINT pt;
    pt.X = Math.Max(b[0], Math.Min(b[0] + b[2] - 1, x));
    pt.Y = Math.Max(b[1], Math.Min(b[1] + b[3] - 1, y));
    return pt;
  }

  private static uint DispatchInputs(INPUT[] arr) {
    LastExpectedCount = (uint)arr.Length;
    uint sent = SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
    LastSentCount = sent;
    LastWin32Error = sent < (uint)arr.Length ? Marshal.GetLastWin32Error() : 0;
    return sent;
  }

  private static bool MoveAbsoluteVirtual(int x, int y) {
    int[] b = GetVirtualBounds();
    int cx = Math.Max(b[0], Math.Min(b[0] + b[2] - 1, x));
    int cy = Math.Max(b[1], Math.Min(b[1] + b[3] - 1, y));
    int absX = b[2] > 1 ? (int)Math.Round(((double)(cx - b[0]) * 65535.0) / (double)(b[2] - 1)) : 0;
    int absY = b[3] > 1 ? (int)Math.Round(((double)(cy - b[1]) * 65535.0) / (double)(b[3] - 1)) : 0;
    INPUT[] inp = new INPUT[1];
    inp[0].type = INPUT_MOUSE;
    inp[0].U.mi.dx = Math.Max(0, Math.Min(65535, absX));
    inp[0].U.mi.dy = Math.Max(0, Math.Min(65535, absY));
    inp[0].U.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_ABSOLUTE;
    uint sent = DispatchInputs(inp);
    if (sent == 0) {
      return SetCursorPos(cx, cy);
    }
    return true;
  }

  public static void GlideTo(int tx, int ty, bool smooth, int maxSteps, int stepMs) {
    POINT target = ClampToVirtualDesktop(tx, ty);
    if (!smooth) {
      MoveAbsoluteVirtual(target.X, target.Y);
      return;
    }
    POINT p;
    GetCursorPos(out p);
    double dist = Math.Sqrt((double)(target.X - p.X) * (target.X - p.X) + (double)(target.Y - p.Y) * (target.Y - p.Y));
    if (dist < 4) {
      MoveAbsoluteVirtual(target.X, target.Y);
      return;
    }
    int steps = Math.Max(4, Math.Min(Math.Max(5, maxSteps), (int)Math.Round(dist / 24.0)));
    for (int i = 1; i <= steps; i++) {
      double t = (double)i / (double)steps;
      double eased = 1.0 - Math.Pow(1.0 - t, 3.0);
      int cx = p.X + (int)Math.Round((target.X - p.X) * eased);
      int cy = p.Y + (int)Math.Round((target.Y - p.Y) * eased);
      MoveAbsoluteVirtual(cx, cy);
      if (i < steps && stepMs > 0) Thread.Sleep(stepMs);
    }
  }

  private static bool SendMouseFlags(uint flags, int data) {
    INPUT[] inp = new INPUT[1];
    inp[0].type = INPUT_MOUSE;
    inp[0].U.mi.dwFlags = flags;
    inp[0].U.mi.mouseData = data;
    return DispatchInputs(inp) > 0;
  }

  private static bool IsExtendedVk(ushort vk) {
    return vk == 0x21 || vk == 0x22 || vk == 0x23 || vk == 0x24 ||
           vk == 0x25 || vk == 0x26 || vk == 0x27 || vk == 0x28 ||
           vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C ||
           vk == 0xA3 || vk == 0xA5 || (vk >= 0xAD && vk <= 0xB3);
  }

  private static INPUT MakeKeyInput(ushort vk, bool keyUp) {
    INPUT inp = new INPUT();
    inp.type = INPUT_KEYBOARD;
    ushort scan = (ushort)MapVirtualKey(vk, 0);
    inp.U.ki.wVk = vk;
    inp.U.ki.wScan = scan;
    uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
    if (IsExtendedVk(vk)) flags |= KEYEVENTF_EXTENDEDKEY;
    if (scan != 0 && vk != 0x5B && vk != 0x5C && vk != 0x0D) flags |= KEYEVENTF_SCANCODE;
    inp.U.ki.dwFlags = flags;
    return inp;
  }

  private static bool SendVk(ushort vk, bool keyUp) {
    INPUT[] inp = new INPUT[1];
    inp[0] = MakeKeyInput(vk, keyUp);
    return DispatchInputs(inp) > 0;
  }

  private static bool IsKeyDown(int vk) {
    return (GetAsyncKeyState(vk) & 0x8000) != 0;
  }

  public static Dictionary<string, bool> GetHeldInputs() {
    Dictionary<string, bool> state = new Dictionary<string, bool>();
    state["ctrl"] = IsKeyDown(0x11) || IsKeyDown(0xA2) || IsKeyDown(0xA3);
    state["shift"] = IsKeyDown(0x10) || IsKeyDown(0xA0) || IsKeyDown(0xA1);
    state["alt"] = IsKeyDown(0x12) || IsKeyDown(0xA4) || IsKeyDown(0xA5);
    state["win"] = IsKeyDown(0x5B) || IsKeyDown(0x5C);
    state["mouseLeft"] = IsKeyDown(0x01);
    state["mouseRight"] = IsKeyDown(0x02);
    state["mouseMiddle"] = IsKeyDown(0x04);
    state["escape"] = IsKeyDown(0x1B);
    return state;
  }

  public static int ReleaseAllInputs() {
    ushort[] keys = new ushort[] { 0xA2, 0xA3, 0x11, 0xA0, 0xA1, 0x10, 0xA4, 0xA5, 0x12, 0x5B, 0x5C };
    List<INPUT> list = new List<INPUT>();
    for (int i = 0; i < keys.Length; i++) {
      list.Add(MakeKeyInput(keys[i], true));
    }
    INPUT lu = new INPUT(); lu.type = INPUT_MOUSE; lu.U.mi.dwFlags = MOUSEEVENTF_LEFTUP; list.Add(lu);
    INPUT ru = new INPUT(); ru.type = INPUT_MOUSE; ru.U.mi.dwFlags = MOUSEEVENTF_RIGHTUP; list.Add(ru);
    INPUT mu = new INPUT(); mu.type = INPUT_MOUSE; mu.U.mi.dwFlags = MOUSEEVENTF_MIDDLEUP; list.Add(mu);
    return (int)DispatchInputs(list.ToArray());
  }

  public static uint GetIdleMs() {
    LASTINPUTINFO lii = new LASTINPUTINFO();
    lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref lii)) return 0;
    unchecked { return GetTickCount() - lii.dwTime; }
  }

  public static Dictionary<string, object> InspectPoint(int x, int y, uint excludePid) {
    POINT pt;
    pt.X = x; pt.Y = y;
    IntPtr raw = WindowFromPoint(pt);
    IntPtr root = raw != IntPtr.Zero ? GetAncestor(raw, GA_ROOT) : IntPtr.Zero;
    uint pid = 0;
    string title = "";
    if (root != IntPtr.Zero) {
      GetWindowThreadProcessId(root, out pid);
      StringBuilder sb = new StringBuilder(512);
      if (GetWindowText(root, sb, sb.Capacity) > 0) title = sb.ToString();
    }
    Dictionary<string, object> res = new Dictionary<string, object>();
    res["title"] = title;
    res["pid"] = (int)pid;
    res["isSelf"] = excludePid != 0 && pid == excludePid;
    return res;
  }

  public static string GetWindowTitleSafe(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return "";
    StringBuilder sb = new StringBuilder(512);
    return GetWindowText(hWnd, sb, sb.Capacity) > 0 ? sb.ToString() : "";
  }

  public static Dictionary<string, object> ClickAt(int x, int y, string kind, bool smooth, ushort[] modifiers, int holdMs, int dblGapMs, int maxSteps, int stepMs, uint excludePid) {
    Dictionary<string, object> outMap = new Dictionary<string, object>();
    List<ushort> pressedMods = new List<ushort>();
    bool leftDown = false, rightDown = false, midDown = false;
    try {
      POINT clamped = ClampToVirtualDesktop(x, y);
      GlideTo(clamped.X, clamped.Y, smooth, maxSteps, stepMs);
      Thread.Sleep(28);
      POINT actual;
      GetCursorPos(out actual);
      int drift = (int)Math.Round(Math.Sqrt((double)(actual.X - clamped.X) * (actual.X - clamped.X) + (double)(actual.Y - clamped.Y) * (actual.Y - clamped.Y)));
      Dictionary<string, object> under = InspectPoint(actual.X, actual.Y, excludePid);

      outMap["x"] = actual.X;
      outMap["y"] = actual.Y;
      outMap["driftPx"] = drift;
      outMap["underTitle"] = under["title"];
      outMap["underIsSelf"] = under["isSelf"];

      if (kind == "move" || kind == "hover") {
        outMap["ok"] = true;
        outMap["sent"] = LastSentCount;
        outMap["error"] = LastWin32Error;
        return outMap;
      }

      if (modifiers != null) {
        for (int i = 0; i < modifiers.Length; i++) {
          if (modifiers[i] != 0) {
            SendVk(modifiers[i], false);
            pressedMods.Add(modifiers[i]);
            Thread.Sleep(10);
          }
        }
      }

      bool ok = true;
      if (kind == "rightClick") {
        ok = SendMouseFlags(MOUSEEVENTF_RIGHTDOWN, 0); rightDown = ok;
        Thread.Sleep(holdMs);
        ok = SendMouseFlags(MOUSEEVENTF_RIGHTUP, 0) && ok; rightDown = false;
      } else if (kind == "middleClick") {
        ok = SendMouseFlags(MOUSEEVENTF_MIDDLEDOWN, 0); midDown = ok;
        Thread.Sleep(holdMs);
        ok = SendMouseFlags(MOUSEEVENTF_MIDDLEUP, 0) && ok; midDown = false;
      } else if (kind == "doubleClick") {
        for (int c = 0; c < 2; c++) {
          ok = SendMouseFlags(MOUSEEVENTF_LEFTDOWN, 0) && ok; leftDown = true;
          Thread.Sleep(Math.Max(14, holdMs - 6));
          ok = SendMouseFlags(MOUSEEVENTF_LEFTUP, 0) && ok; leftDown = false;
          if (c == 0) Thread.Sleep(dblGapMs);
        }
      } else if (kind == "tripleClick") {
        for (int c = 0; c < 3; c++) {
          ok = SendMouseFlags(MOUSEEVENTF_LEFTDOWN, 0) && ok; leftDown = true;
          Thread.Sleep(Math.Max(12, holdMs - 8));
          ok = SendMouseFlags(MOUSEEVENTF_LEFTUP, 0) && ok; leftDown = false;
          if (c < 2) Thread.Sleep(dblGapMs);
        }
      } else {
        ok = SendMouseFlags(MOUSEEVENTF_LEFTDOWN, 0); leftDown = ok;
        Thread.Sleep(holdMs);
        ok = SendMouseFlags(MOUSEEVENTF_LEFTUP, 0) && ok; leftDown = false;
      }

      outMap["ok"] = ok && LastSentCount > 0;
      outMap["sent"] = LastSentCount;
      outMap["error"] = LastWin32Error;
      return outMap;
    } finally {
      if (leftDown) SendMouseFlags(MOUSEEVENTF_LEFTUP, 0);
      if (rightDown) SendMouseFlags(MOUSEEVENTF_RIGHTUP, 0);
      if (midDown) SendMouseFlags(MOUSEEVENTF_MIDDLEUP, 0);
      for (int i = pressedMods.Count - 1; i >= 0; i--) {
        SendVk(pressedMods[i], true);
      }
    }
  }

  public static Dictionary<string, object> DragBetween(int sx, int sy, int ex, int ey, bool smooth, int hoverMs, int maxSteps, int stepMs) {
    Dictionary<string, object> outMap = new Dictionary<string, object>();
    bool leftDown = false;
    try {
      POINT startPt = ClampToVirtualDesktop(sx, sy);
      POINT endPt = ClampToVirtualDesktop(ex, ey);
      GlideTo(startPt.X, startPt.Y, smooth, maxSteps, stepMs);
      Thread.Sleep(hoverMs);
      bool ok = SendMouseFlags(MOUSEEVENTF_LEFTDOWN, 0);
      leftDown = ok;
      Thread.Sleep(hoverMs);
      GlideTo(endPt.X, endPt.Y, true, Math.Max(maxSteps, 18), Math.Max(stepMs, 7));
      Thread.Sleep(hoverMs);
      ok = SendMouseFlags(MOUSEEVENTF_LEFTUP, 0) && ok;
      leftDown = false;
      POINT actual;
      GetCursorPos(out actual);
      outMap["ok"] = ok;
      outMap["x"] = actual.X;
      outMap["y"] = actual.Y;
      outMap["error"] = LastWin32Error;
      return outMap;
    } finally {
      if (leftDown) SendMouseFlags(MOUSEEVENTF_LEFTUP, 0);
    }
  }

  public static Dictionary<string, object> ScrollAt(int x, int y, bool hasCoords, int delta, bool horizontal, int maxSteps, int stepMs) {
    Dictionary<string, object> outMap = new Dictionary<string, object>();
    if (hasCoords) {
      GlideTo(x, y, true, maxSteps, stepMs);
      Thread.Sleep(25);
    }
    int steps = Math.Abs(delta) >= 240 ? 3 : 1;
    int chunk = delta / steps;
    int rem = delta - (chunk * steps);
    bool ok = true;
    uint flag = horizontal ? MOUSEEVENTF_HWHEEL : MOUSEEVENTF_WHEEL;
    for (int i = 0; i < steps; i++) {
      int amt = chunk + (i == steps - 1 ? rem : 0);
      if (amt != 0) ok = SendMouseFlags(flag, amt) && ok;
      if (i < steps - 1) Thread.Sleep(18);
    }
    outMap["ok"] = ok;
    outMap["error"] = LastWin32Error;
    return outMap;
  }

  public static Dictionary<string, object> SendHotkey(ushort[] modifiers, ushort mainKey, int keyHoldMs, int modGapMs) {
    Dictionary<string, object> outMap = new Dictionary<string, object>();
    List<ushort> pressed = new List<ushort>();
    bool ok = true;
    try {
      // Guard against conflicting stuck modifiers not requested in this hotkey
      ushort[] checkMods = new ushort[] { 0x11, 0x10, 0x12, 0x5B, 0x5C };
      for (int i = 0; i < checkMods.Length; i++) {
        ushort cm = checkMods[i];
        bool wanted = false;
        if (modifiers != null) {
          for (int j = 0; j < modifiers.Length; j++) {
            if (modifiers[j] == cm) wanted = true;
          }
        }
        if (!wanted && IsKeyDown(cm)) {
          SendVk(cm, true);
        }
      }
      if (modifiers != null) {
        for (int i = 0; i < modifiers.Length; i++) {
          ok = SendVk(modifiers[i], false) && ok;
          pressed.Add(modifiers[i]);
          Thread.Sleep(modGapMs);
        }
      }
      if (mainKey != 0) {
        ok = SendVk(mainKey, false) && ok;
        Thread.Sleep(keyHoldMs);
        ok = SendVk(mainKey, true) && ok;
        Thread.Sleep(modGapMs);
      }
      outMap["ok"] = ok;
      outMap["sent"] = LastSentCount;
      outMap["error"] = LastWin32Error;
      return outMap;
    } finally {
      for (int i = pressed.Count - 1; i >= 0; i--) {
        SendVk(pressed[i], true);
        Thread.Sleep(Math.Max(4, modGapMs / 2));
      }
    }
  }

  public static Dictionary<string, object> TypeUnicode(string text, int chunkDelayMs) {
    Dictionary<string, object> outMap = new Dictionary<string, object>();
    if (string.IsNullOrEmpty(text)) {
      outMap["ok"] = true; outMap["sent"] = 0; outMap["error"] = 0; return outMap;
    }
    int totalSent = 0;
    int lastErr = 0;
    List<INPUT> batch = new List<INPUT>(48);
    Action flushBatch = () => {
      if (batch.Count == 0) return;
      uint s = DispatchInputs(batch.ToArray());
      totalSent += (int)s;
      if (s < (uint)batch.Count) lastErr = LastWin32Error;
      batch.Clear();
      if (chunkDelayMs > 0) Thread.Sleep(chunkDelayMs);
    };

    for (int i = 0; i < text.Length; i++) {
      if (i > 0 && i % 16 == 0 && IsKeyDown(0x1B)) {
        flushBatch();
        outMap["ok"] = false;
        outMap["sent"] = totalSent;
        outMap["error"] = -1;
        outMap["aborted"] = true;
        return outMap;
      }
      char ch = text[i];
      if (ch == '\\r') {
        if (i + 1 < text.Length && text[i + 1] == '\\n') i++;
        batch.Add(MakeKeyInput(0x0D, false));
        batch.Add(MakeKeyInput(0x0D, true));
        flushBatch();
        continue;
      }
      if (ch == '\\n') {
        batch.Add(MakeKeyInput(0x0D, false));
        batch.Add(MakeKeyInput(0x0D, true));
        flushBatch();
        continue;
      }
      if (ch == '\\t') {
        batch.Add(MakeKeyInput(0x09, false));
        batch.Add(MakeKeyInput(0x09, true));
        flushBatch();
        continue;
      }
      // Proper UTF-16 surrogate pair support (emojis & astral plane chars)
      if (char.IsHighSurrogate(ch) && i + 1 < text.Length && char.IsLowSurrogate(text[i + 1])) {
        char low = text[i + 1];
        i++;
        INPUT d1 = new INPUT(); d1.type = INPUT_KEYBOARD; d1.U.ki.wScan = (ushort)ch; d1.U.ki.dwFlags = KEYEVENTF_UNICODE;
        INPUT d2 = new INPUT(); d2.type = INPUT_KEYBOARD; d2.U.ki.wScan = (ushort)low; d2.U.ki.dwFlags = KEYEVENTF_UNICODE;
        INPUT u1 = new INPUT(); u1.type = INPUT_KEYBOARD; u1.U.ki.wScan = (ushort)ch; u1.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
        INPUT u2 = new INPUT(); u2.type = INPUT_KEYBOARD; u2.U.ki.wScan = (ushort)low; u2.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
        batch.Add(d1); batch.Add(d2); batch.Add(u1); batch.Add(u2);
      } else {
        INPUT d = new INPUT(); d.type = INPUT_KEYBOARD; d.U.ki.wScan = (ushort)ch; d.U.ki.dwFlags = KEYEVENTF_UNICODE;
        INPUT u = new INPUT(); u.type = INPUT_KEYBOARD; u.U.ki.wScan = (ushort)ch; u.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
        batch.Add(d); batch.Add(u);
      }
      if (batch.Count >= 32) flushBatch();
    }
    flushBatch();
    outMap["ok"] = lastErr == 0 && totalSent > 0;
    outMap["sent"] = totalSent;
    outMap["error"] = lastErr;
    return outMap;
  }

  public static Dictionary<string, object> FocusWindowByTitle(string query) {
    Dictionary<string, object> res = new Dictionary<string, object>();
    if (string.IsNullOrEmpty(query)) { res["ok"] = false; res["title"] = ""; res["verified"] = false; return res; }
    IntPtr matched = IntPtr.Zero;
    string matchedTitle = "";
    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (!IsWindowVisible(hWnd)) return true;
      string title = GetWindowTitleSafe(hWnd);
      if (title.Length > 0 && title.IndexOf(query, StringComparison.OrdinalIgnoreCase) >= 0) {
        matched = hWnd;
        matchedTitle = title;
        return false;
      }
      return true;
    }, IntPtr.Zero);

    if (matched == IntPtr.Zero) { res["ok"] = false; res["title"] = ""; res["verified"] = false; return res; }
    if (IsIconic(matched)) ShowWindow(matched, 9);

    IntPtr fg = GetForegroundWindow();
    uint pid;
    uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid) : 0;
    uint curThread = GetCurrentThreadId();
    if (fgThread != 0 && fgThread != curThread) {
      AttachThreadInput(curThread, fgThread, true);
      BringWindowToTop(matched);
      SetForegroundWindow(matched);
      AttachThreadInput(curThread, fgThread, false);
    } else {
      BringWindowToTop(matched);
      SetForegroundWindow(matched);
    }
    Thread.Sleep(45);
    bool verified = GetForegroundWindow() == matched;
    if (!verified) {
      // Safe Alt-tap handshake when Windows blocks focus stealing
      SendVk(0x12, false);
      Thread.Sleep(10);
      SendVk(0x12, true);
      Thread.Sleep(20);
      BringWindowToTop(matched);
      SetForegroundWindow(matched);
      Thread.Sleep(45);
      verified = GetForegroundWindow() == matched;
    }
    res["ok"] = true;
    res["verified"] = verified;
    res["title"] = matchedTitle;
    return res;
  }

  public static string SetWindowMode(string query, string mode, int waX, int waY, int waW, int waH, uint excludePid) {
    IntPtr target = IntPtr.Zero;
    string targetTitle = "Active Window";
    if (!string.IsNullOrEmpty(query)) {
      EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
        if (!IsWindowVisible(hWnd)) return true;
        string title = GetWindowTitleSafe(hWnd);
        if (title.Length > 0 && title.IndexOf(query, StringComparison.OrdinalIgnoreCase) >= 0) {
          target = hWnd;
          targetTitle = title;
          return false;
        }
        return true;
      }, IntPtr.Zero);
    } else {
      target = GetForegroundWindow();
      if (target != IntPtr.Zero) {
        uint fgPid;
        GetWindowThreadProcessId(target, out fgPid);
        if (fgPid == excludePid) {
          EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            if (!IsWindowVisible(hWnd)) return true;
            uint wp;
            GetWindowThreadProcessId(hWnd, out wp);
            if (wp == excludePid) return true;
            string t = GetWindowTitleSafe(hWnd);
            if (t.Length == 0) return true;
            target = hWnd;
            targetTitle = t;
            return false;
          }, IntPtr.Zero);
        } else {
          targetTitle = GetWindowTitleSafe(target);
        }
      }
    }

    if (target == IntPtr.Zero) return "";
    string m = (mode ?? "restore").ToLowerInvariant();
    if (m == "maximize") {
      ShowWindow(target, 3);
    } else if (m == "minimize") {
      ShowWindow(target, 6);
    } else if (m == "left") {
      ShowWindow(target, 9);
      SetWindowPos(target, IntPtr.Zero, waX, waY, waW / 2, waH, 0x0040);
    } else if (m == "right") {
      ShowWindow(target, 9);
      SetWindowPos(target, IntPtr.Zero, waX + (waW / 2), waY, waW - (waW / 2), waH, 0x0040);
    } else if (m == "center") {
      ShowWindow(target, 9);
      int cw = (waW * 3) / 4;
      int ch = (waH * 4) / 5;
      SetWindowPos(target, IntPtr.Zero, waX + (waW - cw) / 2, waY + (waH - ch) / 2, cw, ch, 0x0040);
    } else {
      ShowWindow(target, 9);
    }
    return targetTitle;
  }
}
'@
[SkydiveWin32]::InitDpi()
[Console]::Out.WriteLine('__SKYDIVE_WORKER_READY__')
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  try {
    $cmd = $line | ConvertFrom-Json
    $op = [string]$cmd.op
    $maxSteps = if ($null -ne $cmd.glideMaxSteps) { [int]$cmd.glideMaxSteps } else { 16 }
    $stepMs = if ($null -ne $cmd.glideStepMs) { [int]$cmd.glideStepMs } else { 6 }
    if ($op -eq 'move' -or $op -eq 'hover' -or $op -eq 'click' -or $op -eq 'doubleClick' -or $op -eq 'tripleClick' -or $op -eq 'rightClick' -or $op -eq 'middleClick') {
      $modList = New-Object 'System.Collections.Generic.List[uint16]'
      if ($null -ne $cmd.mods) {
        foreach ($m in @($cmd.mods)) { if ($null -ne $m) { $modList.Add([uint16]$m) } }
      }
      $holdMs = if ($null -ne $cmd.holdMs) { [int]$cmd.holdMs } else { 26 }
      $dblGapMs = if ($null -ne $cmd.dblGapMs) { [int]$cmd.dblGapMs } else { 65 }
      $exPid = if ($null -ne $cmd.excludePid) { [uint32]$cmd.excludePid } else { [uint32]0 }
      $r = [SkydiveWin32]::ClickAt([int]$cmd.x, [int]$cmd.y, $op, [bool]$cmd.smooth, [uint16[]]$modList.ToArray(), $holdMs, $dblGapMs, $maxSteps, $stepMs, $exPid)
      if (-not [bool]$r['ok']) {
        @{ ok = $false; message = "Windows blocked $op (SendInput error $($r['error'])). Target may be elevated/UAC/locked."; data = $r } | ConvertTo-Json -Depth 4 -Compress
      } elseif ([bool]$r['underIsSelf']) {
        @{ ok = $true; message = "Executed $op at ($($r['x']), $($r['y'])) [Note: hit Skydive overlay; drift $($r['driftPx'])px]."; data = $r } | ConvertTo-Json -Depth 4 -Compress
      } else {
        @{ ok = $true; message = "Executed $op at ($($r['x']), $($r['y'])) on '$($r['underTitle'])' (drift $($r['driftPx'])px)."; data = $r } | ConvertTo-Json -Depth 4 -Compress
      }
    } elseif ($op -eq 'drag') {
      $hoverMs = if ($null -ne $cmd.hoverMs) { [int]$cmd.hoverMs } else { 65 }
      $r = [SkydiveWin32]::DragBetween([int]$cmd.x, [int]$cmd.y, [int]$cmd.endX, [int]$cmd.endY, [bool]$cmd.smooth, $hoverMs, $maxSteps, $stepMs)
      @{ ok = [bool]$r['ok']; message = if ([bool]$r['ok']) { "Dragged to ($($r['x']), $($r['y']))." } else { "Drag blocked (Win32 error $($r['error']))." }; data = $r } | ConvertTo-Json -Depth 4 -Compress
    } elseif ($op -eq 'scroll') {
      $r = [SkydiveWin32]::ScrollAt([int]$cmd.x, [int]$cmd.y, [bool]$cmd.hasCoords, [int]$cmd.delta, [bool]$cmd.horizontal, $maxSteps, $stepMs)
      @{ ok = [bool]$r['ok']; message = if ([bool]$r['ok']) { "Scrolled $(if ($cmd.horizontal) { 'horizontally' } else { 'vertically' }) ($($cmd.delta))." } else { "Scroll blocked (Win32 error $($r['error']))." }; data = $r } | ConvertTo-Json -Depth 4 -Compress
    } elseif ($op -eq 'type') {
      $txt = [string]$cmd.text
      $delay = if ($null -ne $cmd.chunkDelayMs) { [int]$cmd.chunkDelayMs } else { 5 }
      $r = [SkydiveWin32]::TypeUnicode($txt, $delay)
      @{ ok = [bool]$r['ok']; message = if ([bool]$r['ok']) { "Typed $($txt.Length) chars ($($r['sent']) scan/unicode events)." } else { "Typing partially/fully blocked (Win32 error $($r['error']))." }; data = $r } | ConvertTo-Json -Depth 4 -Compress
    } elseif ($op -eq 'hotkey') {
      $modList = New-Object 'System.Collections.Generic.List[uint16]'
      if ($null -ne $cmd.mods) {
        foreach ($m in @($cmd.mods)) { if ($null -ne $m) { $modList.Add([uint16]$m) } }
      }
      $holdMs = if ($null -ne $cmd.holdMs) { [int]$cmd.holdMs } else { 22 }
      $modGapMs = if ($null -ne $cmd.modGapMs) { [int]$cmd.modGapMs } else { 11 }
      $r = [SkydiveWin32]::SendHotkey([uint16[]]$modList.ToArray(), [uint16]$cmd.mainVk, $holdMs, $modGapMs)
      @{ ok = [bool]$r['ok']; message = if ([bool]$r['ok']) { "Sent hardware-scancode hotkey $($cmd.combo)." } else { "Hotkey blocked (Win32 error $($r['error']))." }; data = $r } | ConvertTo-Json -Depth 4 -Compress
    } elseif ($op -eq 'releaseAll') {
      $sent = [SkydiveWin32]::ReleaseAllInputs()
      @{ ok = $true; message = "Released all modifier keys and mouse buttons ($sent events)." } | ConvertTo-Json -Compress
    } elseif ($op -eq 'diagnostics') {
      $pt = New-Object SkydiveWin32+POINT
      [void][SkydiveWin32]::GetCursorPos([ref]$pt)
      $exPid = if ($null -ne $cmd.excludePid) { [uint32]$cmd.excludePid } else { [uint32]0 }
      $under = [SkydiveWin32]::InspectPoint($pt.X, $pt.Y, $exPid)
      $fg = [SkydiveWin32]::GetForegroundWindow()
      $held = [SkydiveWin32]::GetHeldInputs()
      $vb = [SkydiveWin32]::GetVirtualBounds()
      $idleMs = [SkydiveWin32]::GetIdleMs()
      @{
        ok = $true
        cursorX = $pt.X
        cursorY = $pt.Y
        virtualBounds = @{ x = $vb[0]; y = $vb[1]; width = $vb[2]; height = $vb[3] }
        foregroundTitle = [SkydiveWin32]::GetWindowTitleSafe($fg)
        underTitle = $under['title']
        underIsSelf = $under['isSelf']
        held = $held
        idleMs = $idleMs
      } | ConvertTo-Json -Depth 4 -Compress
    } elseif ($op -eq 'focusWindow') {
      $r = [SkydiveWin32]::FocusWindowByTitle([string]$cmd.title)
      if (-not [bool]$r['ok']) {
        @{ ok = $false; message = "No visible window matching '$($cmd.title)' was found." } | ConvertTo-Json -Compress
      } else {
        @{ ok = $true; verified = [bool]$r['verified']; message = "Focused window: $($r['title'])$(if (-not [bool]$r['verified']) { ' (focus unverified — Windows may have held previous app)' } else { ' (verified)' })" } | ConvertTo-Json -Compress
      }
    } elseif ($op -eq 'windowState') {
      $title = [SkydiveWin32]::SetWindowMode([string]$cmd.title, [string]$cmd.mode, [int]$cmd.waX, [int]$cmd.waY, [int]$cmd.waW, [int]$cmd.waH, [uint32]$cmd.excludePid)
      if ([string]::IsNullOrEmpty($title)) {
        @{ ok = $false; message = "No matching window found to resize or move." } | ConvertTo-Json -Compress
      } else {
        @{ ok = $true; message = "Applied $($cmd.mode) to window: $title" } | ConvertTo-Json -Compress
      }
    } elseif ($op -eq 'lockWorkstation') {
      $locked = [SkydiveWin32]::LockWorkStation()
      @{ ok = $locked; message = if ($locked) { "Locked Windows workstation." } else { "Failed to lock workstation." } } | ConvertTo-Json -Compress
    } elseif ($op -eq 'uiaFind') {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction SilentlyContinue
      $hwnd = [SkydiveWin32]::GetForegroundWindow()
      if ($hwnd -eq [IntPtr]::Zero) {
        @{ ok = $false; message = "No active foreground window."; elements = @() } | ConvertTo-Json -Compress
      } else {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $cond = [System.Windows.Automation.Condition]::TrueCondition
        $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
        $filterName = ([string]$cmd.name).ToLower()
        $filterType = ([string]$cmd.controlType).ToLower()
        $items = New-Object System.Collections.ArrayList
        $limit = [Math]::Min($all.Count, 260)
        for ($i = 0; $i -lt $limit; $i++) {
          $el = $all.Item($i)
          try {
            $nm = [string]$el.Current.Name
            if ([string]::IsNullOrWhiteSpace($nm)) { continue }
            $ct = $el.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            if ($filterName -and -not $nm.ToLower().Contains($filterName)) { continue }
            if ($filterType -and $ct.ToLower() -ne $filterType) { continue }
            if ($ct -notin @('Button','Edit','Document','MenuItem','TabItem','Hyperlink','CheckBox','RadioButton','ComboBox','ListItem')) { continue }
            $rect = $el.Current.BoundingRectangle
            if ([double]::IsInfinity($rect.X) -or [double]::IsInfinity($rect.Y) -or $rect.Width -le 0 -or $rect.Height -le 0) { continue }
            [void]$items.Add(@{
              name = $nm.Substring(0, [Math]::Min($nm.Length, 80))
              controlType = $ct
              automationId = [string]$el.Current.AutomationId
              x = [int][Math]::Round($rect.X + $rect.Width / 2)
              y = [int][Math]::Round($rect.Y + $rect.Height / 2)
              width = [int][Math]::Round($rect.Width)
              height = [int][Math]::Round($rect.Height)
            })
            if ($items.Count -ge 40) { break }
          } catch {}
        }
        @{ ok = $true; message = "Found $($items.Count) UI element(s) in active window."; elements = @($items) } | ConvertTo-Json -Depth 4 -Compress
      }
    } elseif ($op -eq 'uiaInvoke') {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction SilentlyContinue
      $hwnd = [SkydiveWin32]::GetForegroundWindow()
      $targetName = ([string]$cmd.name).ToLower()
      $targetType = ([string]$cmd.controlType).ToLower()
      if ($hwnd -eq [IntPtr]::Zero -or [string]::IsNullOrWhiteSpace($targetName)) {
        @{ ok = $false; message = "Target element name and active window are required." } | ConvertTo-Json -Compress
      } else {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        $found = $null
        for ($i = 0; $i -lt [Math]::Min($all.Count, 300); $i++) {
          $el = $all.Item($i)
          try {
            $nm = [string]$el.Current.Name
            if ([string]::IsNullOrWhiteSpace($nm)) { continue }
            $ct = $el.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            if ($targetType -and $ct.ToLower() -ne $targetType) { continue }
            if ($nm.ToLower() -eq $targetName -or $nm.ToLower().Contains($targetName)) {
              $found = $el
              if ($nm.ToLower() -eq $targetName) { break }
            }
          } catch {}
        }
        if ($null -eq $found) {
          @{ ok = $false; message = "No UI element matching '$($cmd.name)' found in active window." } | ConvertTo-Json -Compress
        } else {
          $invoked = $false
          try {
            $pat = $found.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
            if ($null -ne $pat) { $pat.Invoke(); $invoked = $true }
          } catch {}
          if (-not $invoked) {
            $rect = $found.Current.BoundingRectangle
            if ([double]::IsInfinity($rect.X) -or [double]::IsInfinity($rect.Y) -or $rect.Width -le 0 -or $rect.Height -le 0) {
              throw "UI element '$($found.Current.Name)' has no clickable on-screen bounds."
            }
            $cx = [int][Math]::Round($rect.X + $rect.Width / 2)
            $cy = [int][Math]::Round($rect.Y + $rect.Height / 2)
            [void][SkydiveWin32]::ClickAt($cx, $cy, 'click', $true, $null, 26, 65, $maxSteps, $stepMs, [uint32]0)
          }
          @{ ok = $true; message = "Invoked UI element '$($found.Current.Name)'." } | ConvertTo-Json -Compress
        }
      }
    } elseif ($op -eq 'uiaSetValue') {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction SilentlyContinue
      $hwnd = [SkydiveWin32]::GetForegroundWindow()
      $targetName = ([string]$cmd.name).ToLower()
      $val = [string]$cmd.value
      if ($hwnd -eq [IntPtr]::Zero -or [string]::IsNullOrWhiteSpace($targetName)) {
        @{ ok = $false; message = "Target field name and active window are required." } | ConvertTo-Json -Compress
      } else {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        $found = $null
        for ($i = 0; $i -lt [Math]::Min($all.Count, 300); $i++) {
          $el = $all.Item($i)
          try {
            $nm = [string]$el.Current.Name
            $ct = $el.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            if ($ct -notin @('Edit','Document','ComboBox')) { continue }
            if ($nm -and ($nm.ToLower() -eq $targetName -or $nm.ToLower().Contains($targetName))) {
              $found = $el
              if ($nm.ToLower() -eq $targetName) { break }
            }
          } catch {}
        }
        if ($null -eq $found) {
          @{ ok = $false; message = "No input field matching '$($cmd.name)' found." } | ConvertTo-Json -Compress
        } else {
          $didSet = $false
          try {
            $vp = $found.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            if ($null -ne $vp -and -not $vp.Current.IsReadOnly) {
              $vp.SetValue($val)
              $didSet = $true
            }
          } catch {}
          if (-not $didSet) {
            $rect = $found.Current.BoundingRectangle
            if ([double]::IsInfinity($rect.X) -or [double]::IsInfinity($rect.Y) -or $rect.Width -le 0 -or $rect.Height -le 0) {
              throw "Input field '$($found.Current.Name)' has no clickable on-screen bounds."
            }
            $cx = [int][Math]::Round($rect.X + $rect.Width / 2)
            $cy = [int][Math]::Round($rect.Y + $rect.Height / 2)
            [void][SkydiveWin32]::ClickAt($cx, $cy, 'click', $true, $null, 26, 65, $maxSteps, $stepMs, [uint32]0)
            [void][SkydiveWin32]::TypeUnicode($val, 5)
          }
          @{ ok = $true; message = "Updated field '$($found.Current.Name)'." } | ConvertTo-Json -Compress
        }
      }
    } else {
      @{ ok = $false; message = "Unknown worker op: $op" } | ConvertTo-Json -Compress
    }
  } catch {
    @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
  }
  [Console]::Out.Flush()
}
`;

let psWorker = null;
let psWorkerReady = false;
let psWorkerQueue = Promise.resolve();
let psWorkerPending = null;
let psStdoutBuffer = "";

function resetPsWorker() {
  if (psWorkerPending) {
    clearTimeout(psWorkerPending.timer);
    psWorkerPending.resolve({ ok: false, message: "Windows input worker restarted." });
    psWorkerPending = null;
  }
  if (psWorker) {
    try {
      psWorker.kill();
    } catch {
      // Ignore
    }
    psWorker = null;
  }
  psWorkerReady = false;
  psStdoutBuffer = "";
}

function ensurePsWorker() {
  if (process.platform !== "win32") return Promise.reject(new Error("Not Windows"));
  if (psWorker && psWorkerReady && !psWorker.killed) {
    return Promise.resolve(psWorker);
  }

  resetPsWorker();

  return new Promise((resolve, reject) => {
    const workerScriptPath = path.join(app.getPath("userData"), "skydive-win32-worker.ps1");
    try {
      fs.mkdirSync(path.dirname(workerScriptPath), { recursive: true });
      fs.writeFileSync(workerScriptPath, "\uFEFF" + WIN32_WORKER_BOOTSTRAP, "utf8");
    } catch (err) {
      reject(err);
      return;
    }

    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", workerScriptPath],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    );
    psWorker = child;

    const bootTimeout = setTimeout(() => {
      if (!psWorkerReady) {
        resetPsWorker();
        reject(new Error("Timed out initializing Win32 input worker."));
      }
    }, 12000);

    child.stdout.on("data", (chunk) => {
      psStdoutBuffer += chunk.toString("utf8");
      let nlIdx;
      while ((nlIdx = psStdoutBuffer.indexOf("\n")) !== -1) {
        const line = psStdoutBuffer.slice(0, nlIdx).trim();
        psStdoutBuffer = psStdoutBuffer.slice(nlIdx + 1);
        if (!line) continue;

        if (!psWorkerReady) {
          if (line.includes("__SKYDIVE_WORKER_READY__")) {
            psWorkerReady = true;
            clearTimeout(bootTimeout);
            resolve(child);
          }
          continue;
        }

        if (psWorkerPending) {
          const pending = psWorkerPending;
          psWorkerPending = null;
          clearTimeout(pending.timer);
          try {
            pending.resolve(JSON.parse(line));
          } catch {
            pending.resolve({ ok: true, message: line });
          }
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      const msg = chunk.toString("utf8").trim();
      if (msg && !psWorkerReady) {
        clearTimeout(bootTimeout);
        resetPsWorker();
        reject(new Error(msg));
      }
    });

    child.on("exit", () => {
      clearTimeout(bootTimeout);
      if (psWorker === child) {
        resetPsWorker();
      }
    });
  });
}

function sendToPsWorker(commandObj) {
  const run = async () => {
    const child = await ensurePsWorker();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (psWorkerPending && psWorkerPending.resolve === resolve) {
          psWorkerPending = null;
          resetPsWorker();
          resolve({ ok: false, message: "Windows desktop action timed out." });
        }
      }, 8000);
      psWorkerPending = { resolve, timer };
      child.stdin.write(JSON.stringify(commandObj) + "\n", "utf8");
    });
  };

  psWorkerQueue = psWorkerQueue.then(run, run);
  return psWorkerQueue;
}

const VK_MAP = {
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  menu: 0x12,
  shift: 0x10,
  win: 0x5b,
  windows: 0x5b,
  lwin: 0x5b,
  rwin: 0x5c,
  super: 0x5b,
  meta: 0x5b,
  cmd: 0x5b,
  apps: 0x5d,
  enter: 0x0d,
  return: 0x0d,
  tab: 0x09,
  esc: 0x1b,
  escape: 0x1b,
  space: 0x20,
  backspace: 0x08,
  back: 0x08,
  del: 0x2e,
  delete: 0x2e,
  ins: 0x2d,
  insert: 0x2d,
  home: 0x24,
  end: 0x23,
  pgup: 0x21,
  pageup: 0x21,
  pgdn: 0x22,
  pagedown: 0x22,
  left: 0x25,
  arrowleft: 0x25,
  up: 0x26,
  arrowup: 0x26,
  right: 0x27,
  arrowright: 0x27,
  down: 0x28,
  arrowdown: 0x28,
  prtsc: 0x2c,
  printscreen: 0x2c,
  capslock: 0x14,
  plus: 0xbb,
  minus: 0xbd,
  comma: 0xbc,
  period: 0xbe,
  slash: 0xbf,
  backtick: 0xc0,
  ";": 0xba,
  "=": 0xbb,
  ",": 0xbc,
  "-": 0xbd,
  ".": 0xbe,
  "/": 0xbf,
  "`": 0xc0,
  "[": 0xdb,
  "\\": 0xdc,
  "]": 0xdd,
  "'": 0xde,
};

for (let i = 1; i <= 12; i++) {
  VK_MAP[`f${i}`] = 0x6f + i;
}

function parseHotkeyToVk(combo) {
  const parts = String(combo || "")
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  const modSet = new Set();
  let mainVk = 0;

  for (const raw of parts) {
    const lower = raw.toLowerCase();
    if (
      lower === "ctrl" ||
      lower === "control" ||
      lower === "alt" ||
      lower === "shift" ||
      lower === "win" ||
      lower === "windows" ||
      lower === "lwin" ||
      lower === "rwin" ||
      lower === "super" ||
      lower === "meta" ||
      lower === "cmd"
    ) {
      modSet.add(VK_MAP[lower]);
      continue;
    }
    if (VK_MAP[lower] !== undefined) {
      mainVk = VK_MAP[lower];
    } else if (raw.length === 1) {
      const code = raw.toUpperCase().charCodeAt(0);
      if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90)) {
        mainVk = code;
      }
    }
  }
  return { mods: Array.from(modSet), mainVk };
}

async function executeWindowsInputAction(payload) {
  const actionType = payload?.actionType;
  if (!actionType) return { ok: false, message: "Missing actionType." };

  if (process.platform !== "win32") {
    return {
      ok: true,
      message: `Simulated ${actionType} action (${process.platform} preview).`,
    };
  }

  isExecutingAction = true;
  lastProgrammaticAt = Date.now();
  let tempClickThroughApplied = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const preset = getInputTimingPreset(payload?.inputProfile);

  const enableTempClickThroughIfNeeded = async (dipPoints, pathPair) => {
    if (!mainWindow || mainWindow.isDestroyed() || isClickThroughLocked) return;
    const hitPoint = dipPoints.some((p) => isDipPointInsideMainWindow(p));
    const hitPath = pathPair ? isDipPathInsideMainWindow(pathPair[0], pathPair[1], 12) : false;
    if (hitPoint || hitPath) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
      tempClickThroughApplied = true;
      await sleep(45);
    }
  };

  const yieldFocusIfFocused = async () => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isFocused()) return;
    for (let i = 0; i < 4; i++) {
      mainWindow.blur();
      await sleep(50);
      if (!mainWindow.isFocused()) break;
    }
  };

  const parseModifierVks = (modsArr) => {
    if (!Array.isArray(modsArr)) return [];
    const out = [];
    for (const m of modsArr) {
      const k = String(m || "").toLowerCase();
      if (k === "ctrl" || k === "control") out.push(0x11);
      else if (k === "shift") out.push(0x10);
      else if (k === "alt") out.push(0x12);
      else if (k === "win" || k === "meta") out.push(0x5b);
    }
    return out;
  };

  try {
    if (actionType === "releaseAll") {
      hideAiCursor();
      return await sendToPsWorker({ op: "releaseAll" });
    }

    if (actionType === "launch" && typeof payload.textOrKeys === "string") {
      const target = payload.textOrKeys.trim();
      if (!target) return { ok: false, message: "Empty launch target." };
      if (/^https?:\/\//i.test(target)) {
        await shell.openExternal(target);
        return { ok: true, message: `Opened ${target}` };
      }
      const safeTarget = target.replace(/'/g, "''");
      return await new Promise((resolve) => {
        execFile(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", `Start-Process '${safeTarget}'`],
          { windowsHide: true, timeout: 6000 },
          (err) => {
            resolve(
              err
                ? { ok: false, message: err.message }
                : { ok: true, message: `Launched ${target}` }
            );
          }
        );
      });
    }

    const displayId = payload?.displayId;
    const smooth = payload?.smooth !== false;

    if (
      actionType === "move" ||
      actionType === "hover" ||
      actionType === "click" ||
      actionType === "doubleClick" ||
      actionType === "tripleClick" ||
      actionType === "rightClick" ||
      actionType === "middleClick"
    ) {
      const pts = toDisplayPoints(payload.x, payload.y, displayId);
      emitAiCursorEvent(mainWindow, {
        active: true,
        x: pts.screenPoint.x,
        y: pts.screenPoint.y,
        dipX: pts.dipPoint.x,
        dipY: pts.dipPoint.y,
        action: actionType.toUpperCase(),
        clicked: actionType !== "move" && actionType !== "hover",
      });
      await enableTempClickThroughIfNeeded([pts.dipPoint]);
      const res = await sendToPsWorker({
        op: actionType,
        x: pts.screenPoint.x,
        y: pts.screenPoint.y,
        smooth,
        mods: parseModifierVks(payload.clickModifiers),
        holdMs: preset.clickHoldMs,
        dblGapMs: preset.doubleClickGapMs,
        glideMaxSteps: preset.glideMaxSteps,
        glideStepMs: preset.glideStepMs,
        excludePid: process.pid,
      });
      // Optional UI Automation fallback hint or direct retry when blocked
      if (!res.ok && payload.fallbackTargetName) {
        const uiaRes = await sendToPsWorker({ op: "uiaInvoke", name: String(payload.fallbackTargetName) });
        if (uiaRes.ok) {
          return { ok: true, message: `Fallback UI Automation succeeded: ${uiaRes.message}` };
        }
      }
      return res;
    }

    if (actionType === "drag") {
      const startPts = toDisplayPoints(payload.x, payload.y, displayId);
      const endPts = toDisplayPoints(
        payload.endX ?? payload.x,
        payload.endY ?? payload.y,
        displayId
      );
      await enableTempClickThroughIfNeeded(
        [startPts.dipPoint, endPts.dipPoint],
        [startPts.dipPoint, endPts.dipPoint]
      );
      emitAiCursorEvent(mainWindow, {
        active: true,
        x: startPts.screenPoint.x,
        y: startPts.screenPoint.y,
        dipX: startPts.dipPoint.x,
        dipY: startPts.dipPoint.y,
        action: "DRAG",
        clicked: false,
      });
      const dragRes = await sendToPsWorker({
        op: "drag",
        x: startPts.screenPoint.x,
        y: startPts.screenPoint.y,
        endX: endPts.screenPoint.x,
        endY: endPts.screenPoint.y,
        smooth,
        hoverMs: preset.dragHoverMs,
        glideMaxSteps: preset.glideMaxSteps,
        glideStepMs: preset.glideStepMs,
      });
      emitAiCursorEvent(mainWindow, {
        active: true,
        x: endPts.screenPoint.x,
        y: endPts.screenPoint.y,
        dipX: endPts.dipPoint.x,
        dipY: endPts.dipPoint.y,
        action: "DROP",
        clicked: true,
      });
      return dragRes;
    }

    if (actionType === "scroll" || actionType === "scrollHorizontal") {
      const hasCoords = typeof payload.x === "number" && typeof payload.y === "number";
      const pts = hasCoords
        ? toDisplayPoints(payload.x, payload.y, displayId)
        : { dipPoint: { x: -1, y: -1 }, screenPoint: { x: 0, y: 0 } };
      if (hasCoords) {
        emitAiCursorEvent(mainWindow, {
          active: true,
          x: pts.screenPoint.x,
          y: pts.screenPoint.y,
          dipX: pts.dipPoint.x,
          dipY: pts.dipPoint.y,
          action: "SCROLL",
          clicked: false,
        });
        await enableTempClickThroughIfNeeded([pts.dipPoint]);
      }
      const delta = Math.max(-1200, Math.min(1200, Math.round(Number(payload.scrollDelta) || -360)));
      return await sendToPsWorker({
        op: "scroll",
        x: pts.screenPoint.x,
        y: pts.screenPoint.y,
        hasCoords,
        delta,
        horizontal: actionType === "scrollHorizontal" || Boolean(payload.horizontal),
        glideMaxSteps: preset.glideMaxSteps,
        glideStepMs: preset.glideStepMs,
      });
    }

    if (actionType === "type" && typeof payload.textOrKeys === "string") {
      const txt = payload.textOrKeys;
      await yieldFocusIfFocused();
      const mode = String(payload.typingMode || inputIntegrityConfig.typingMode || "auto");
      const useClipboard =
        mode === "clipboard" ||
        (mode === "auto" && (txt.length >= inputIntegrityConfig.clipboardThreshold || (txt.includes("\n") && txt.length > 60)));

      if (useClipboard) {
        const prevClip = inputIntegrityConfig.restoreClipboard ? clipboard.readText() : null;
        try {
          clipboard.writeText(txt);
          await sleep(30);
          const pasteRes = await sendToPsWorker({
            op: "hotkey",
            mods: [0x11],
            mainVk: 0x56, // V
            combo: "Ctrl+V",
            holdMs: preset.keyHoldMs,
            modGapMs: preset.modGapMs,
          });
          await sleep(90);
          return {
            ok: pasteRes.ok,
            message: pasteRes.ok
              ? `Pasted ${txt.length} chars via hybrid clipboard mode.`
              : pasteRes.message,
          };
        } finally {
          if (inputIntegrityConfig.restoreClipboard && prevClip !== null) {
            setTimeout(() => {
              try {
                clipboard.writeText(prevClip);
              } catch {
                // Ignore clipboard restore error
              }
            }, 180);
          }
        }
      }

      const typeRes = await sendToPsWorker({
        op: "type",
        text: txt,
        chunkDelayMs: preset.typeChunkDelayMs,
      });
      if (!typeRes.ok && payload.fallbackTargetName) {
        const uiaRes = await sendToPsWorker({
          op: "uiaSetValue",
          name: String(payload.fallbackTargetName),
          value: txt,
        });
        if (uiaRes.ok) {
          return { ok: true, message: `Fallback UI Automation typed text: ${uiaRes.message}` };
        }
      }
      return typeRes;
    }

    if (actionType === "hotkey" && typeof payload.textOrKeys === "string") {
      const { mods, mainVk } = parseHotkeyToVk(payload.textOrKeys);
      if (mods.length === 0 && mainVk === 0) {
        return { ok: false, message: `Unsupported hotkey: ${payload.textOrKeys}` };
      }
      await yieldFocusIfFocused();
      return await sendToPsWorker({
        op: "hotkey",
        mods,
        mainVk,
        combo: payload.textOrKeys,
        holdMs: preset.keyHoldMs,
        modGapMs: preset.modGapMs,
      });
    }

    if (actionType === "focusWindow" && typeof payload.textOrKeys === "string") {
      return await sendToPsWorker({ op: "focusWindow", title: payload.textOrKeys.trim() });
    }

    return { ok: true, message: `Action ${actionType} logged.` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Failed to execute Windows desktop action.",
    };
  } finally {
    if (tempClickThroughApplied && mainWindow && !mainWindow.isDestroyed()) {
      await sleep(30);
      mainWindow.setIgnoreMouseEvents(isClickThroughLocked, { forward: true });
    }
    isExecutingAction = false;
    lastProgrammaticAt = Date.now();
    lastCursorPos = screen.getCursorScreenPoint();
  }
}

function resolveUserFilePath(rawPath) {
  let p = String(rawPath || "").trim();
  if (!p || p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) {
    p = path.join(os.homedir(), p.slice(2));
  }
  p = p.replace(/%([^%]+)%/g, (_m, name) => {
    const upper = String(name).toUpperCase();
    if (upper === "DESKTOP") return app.getPath("desktop");
    if (upper === "DOCUMENTS") return app.getPath("documents");
    if (upper === "DOWNLOADS") return app.getPath("downloads");
    if (upper === "USERPROFILE") return os.homedir();
    return process.env[name] || _m;
  });
  return path.resolve(p);
}

const PROTECTED_PROCESS_NAMES = new Set([
  "system",
  "idle",
  "registry",
  "memory compression",
  "csrss",
  "smss",
  "wininit",
  "winlogon",
  "services",
  "lsass",
  "lsaiso",
  "svchost",
  "dwm",
  "fontdrvhost",
  "sihost",
  "audiodg",
  "msmpeng",
  "securityhealthservice",
]);

function isCatastrophicShellCommand(cmd) {
  const s = String(cmd || "");
  return (
    /\bformat(\.com|\.exe)?\s+[a-z]:/i.test(s) ||
    /\b(clear-disk|initialize-disk|remove-partition)\b/i.test(s) ||
    /\bdiskpart\b/i.test(s) ||
    /\bbcdedit\b[^\n]*\/delete\b/i.test(s) ||
    /\b(rd|rmdir)\s+\/s\s+\/q\s+["']?[a-z]:\\?["']?(\s|$)/i.test(s) ||
    /\bremove-item\b[^\n]*["']?[a-z]:\\(\*|\s|["']|$)[^\n]*-recurse/i.test(s) ||
    /\bcipher\s+\/w:[a-z]:\\?(\s|$)/i.test(s)
  );
}

function runWindowsShellCommand(
  command,
  shellKind = "powershell",
  timeoutMs = 15000,
  maxOutputChars = 6000
) {
  const safeTimeout = Math.max(2000, Math.min(30000, Number(timeoutMs) || 15000));
  const safeMaxOut = Math.max(512, Math.min(65536, Number(maxOutputChars) || 6000));
  if (process.platform !== "win32") {
    return Promise.resolve({
      ok: true,
      stdout: `[Preview simulation] Would run (${shellKind}): ${command}`,
      stderr: "",
      exitCode: 0,
      message: `Simulated ${shellKind} command in non-Windows preview.`,
    });
  }

  const exe = shellKind === "cmd" ? "cmd.exe" : "powershell.exe";
  const args =
    shellKind === "cmd"
      ? ["/d", "/s", "/c", command]
      : ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command];

  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      { windowsHide: true, timeout: safeTimeout, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        const out = String(stdout || "").trim().slice(0, safeMaxOut);
        const errText = String(stderr || "").trim().slice(0, 3000);
        const code = err && typeof err.code === "number" ? err.code : err ? 1 : 0;
        resolve({
          ok: !err,
          stdout: out,
          stderr: errText,
          exitCode: code,
          message: !err
            ? out || `Command completed (exit code 0).`
            : errText || err.message || `Command exited with code ${code}.`,
        });
      }
    );
  });
}

async function getSystemSnapshot() {
  const baseInfo = {
    hostname: os.hostname(),
    platform: process.platform,
    release: os.release(),
    arch: process.arch,
    cpus: os.cpus().length,
    totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
    freeMemMB: Math.round(os.freemem() / (1024 * 1024)),
    uptimeMinutes: Math.round(os.uptime() / 60),
    isElevated: await checkIsElevated(),
    processes: [],
  };

  if (process.platform !== "win32") {
    return baseInfo;
  }

  const ps =
    "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 25 Id,ProcessName,@{N='MainWindowTitle';E={if($_.MainWindowTitle -and $_.MainWindowTitle.Length -gt 80){$_.MainWindowTitle.Substring(0,80)}else{$_.MainWindowTitle}}},@{N='MemoryMB';E={[math]::Round($_.WorkingSet64/1MB,1)}},@{N='CpuSec';E={[math]::Round($_.CPU,1)}} | ConvertTo-Json -Compress";
  const res = await runWindowsShellCommand(ps, "powershell", 8000, 32768);
  if (res.ok && res.stdout) {
    try {
      const parsed = JSON.parse(res.stdout);
      baseInfo.processes = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      baseInfo.processes = [];
    }
  }
  return baseInfo;
}

async function executeGodModeAction(payload) {
  const toolName = payload?.toolName;
  const args = payload?.args || {};

  try {
    if (toolName === "runShell") {
      const cmd = String(args.command || "").trim();
      if (!cmd) return { ok: false, message: "Empty command." };
      if (isCatastrophicShellCommand(cmd)) {
        return {
          ok: false,
          message:
            "Blocked catastrophic OS/disk command (format/diskpart/partition/boot wipe) to protect your Windows system.",
        };
      }
      const shellKind = String(args.shell || "powershell").toLowerCase() === "cmd" ? "cmd" : "powershell";
      const res = await runWindowsShellCommand(cmd, shellKind, args.timeoutMs);
      const summary = [
        res.stdout ? `STDOUT:\n${res.stdout}` : "",
        res.stderr ? `STDERR:\n${res.stderr}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      return {
        ok: res.ok,
        stdout: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
        message: summary || res.message,
      };
    }

    if (toolName === "manageProcess") {
      const op = String(args.operation || "list").toLowerCase();
      if (op === "list") {
        const snap = await getSystemSnapshot();
        const lines = snap.processes.slice(0, 20).map(
          (p) => `${p.Id} · ${p.ProcessName} (${p.MemoryMB} MB)${p.MainWindowTitle ? ` — ${p.MainWindowTitle}` : ""}`
        );
        return {
          ok: true,
          processes: snap.processes,
          message:
            lines.length > 0
              ? `Top Windows processes:\n${lines.join("\n")}`
              : `Host ${snap.hostname}: ${snap.freeMemMB}/${snap.totalMemMB} MB free RAM.`,
        };
      }
      if (op === "focus") {
        const target = String(args.target || "").trim();
        if (!target) return { ok: false, message: "Specify window title to focus." };
        return executeWindowsInputAction({ actionType: "focusWindow", textOrKeys: target });
      }
      if (op === "windowstate" || op === "windowState") {
        if (process.platform !== "win32") {
          return { ok: true, message: `Simulated window ${args.windowMode || "maximize"} (${process.platform} preview).` };
        }
        const primary = screen.getPrimaryDisplay();
        const wa = primary.workArea;
        return await sendToPsWorker({
          op: "windowState",
          title: String(args.target || "").trim(),
          mode: String(args.windowMode || "maximize").trim(),
          waX: wa.x,
          waY: wa.y,
          waW: wa.width,
          waH: wa.height,
          excludePid: process.pid,
        });
      }
      if (op === "kill") {
        const rawTarget = String(args.target || "").trim();
        if (!rawTarget) return { ok: false, message: "Process name or PID is required." };
        const blocked = checkPermissionBlocked("app", rawTarget);
        if (blocked) return { ok: false, message: blocked };
        if (process.platform !== "win32") {
          return { ok: true, message: `Simulated terminating process '${rawTarget}' (${process.platform} preview).` };
        }
        const asPid = Number(rawTarget);
        if (Number.isInteger(asPid) && asPid > 0) {
          if (
            asPid <= 4 ||
            asPid === process.pid ||
            asPid === process.ppid ||
            (psWorker && asPid === psWorker.pid)
          ) {
            return { ok: false, message: "Refused terminating critical system or active Skydive process." };
          }
          const nameRes = await runWindowsShellCommand(
            `(Get-Process -Id ${asPid} -ErrorAction SilentlyContinue).ProcessName`,
            "powershell",
            4000
          );
          const resolvedName = String(nameRes.stdout || "").trim().toLowerCase();
          if (resolvedName && PROTECTED_PROCESS_NAMES.has(resolvedName)) {
            return {
              ok: false,
              message: `Refused terminating protected Windows process '${resolvedName}' (PID ${asPid}).`,
            };
          }
          return await runWindowsShellCommand(`Stop-Process -Id ${asPid} -Force`, "powershell", 6000);
        }
        const cleanName = rawTarget.replace(/\.exe$/i, "");
        if (PROTECTED_PROCESS_NAMES.has(cleanName.toLowerCase())) {
          return { ok: false, message: `Refused terminating protected Windows process '${cleanName}'.` };
        }
        const safeName = cleanName.replace(/'/g, "''");
        return await runWindowsShellCommand(`Stop-Process -Name '${safeName}' -Force`, "powershell", 6000);
      }
      return { ok: false, message: `Unknown process operation: ${op}` };
    }

    if (toolName === "fileSystemOp") {
      const op = String(args.operation || "list").toLowerCase();
      const targetPath = resolveUserFilePath(args.path || "%USERPROFILE%");
      const blockedPath = checkPermissionBlocked("folder", targetPath);
      if (blockedPath) return { ok: false, message: blockedPath };

      if (op === "list") {
        if (!fs.existsSync(targetPath)) {
          return { ok: false, message: `Directory not found: ${targetPath}` };
        }
        const entries = fs.readdirSync(targetPath, { withFileTypes: true }).slice(0, 60);
        const formatted = entries.map((ent) => `${ent.isDirectory() ? "[DIR]" : "[FILE]"} ${ent.name}`);
        return {
          ok: true,
          message: `Contents of ${targetPath} (${entries.length} shown):\n${formatted.join("\n")}`,
        };
      }
      if (op === "read") {
        if (!fs.existsSync(targetPath)) {
          return { ok: false, message: `File not found: ${targetPath}` };
        }
        const stat = fs.statSync(targetPath);
        if (stat.isDirectory()) {
          return { ok: false, message: `${targetPath} is a directory. Use operation='list'.` };
        }
        const readCap = Math.min(stat.size, 16384);
        const buf = Buffer.alloc(readCap);
        const fd = fs.openSync(targetPath, "r");
        try {
          fs.readSync(fd, buf, 0, readCap, 0);
        } finally {
          fs.closeSync(fd);
        }
        const text = buf.toString("utf8");
        const truncatedSuffix = stat.size > 16384 ? "\n... [truncated to first 16 KB]" : "";
        return { ok: true, message: `File ${targetPath} (${stat.size} bytes):\n${text}${truncatedSuffix}` };
      }
      if (op === "write") {
        const winRoot = (process.env.WINDIR || "C:\\Windows").toLowerCase();
        const normalizedTarget = targetPath.toLowerCase();
        if (
          normalizedTarget.startsWith(`${winRoot}\\system32`) ||
          normalizedTarget.startsWith(`${winRoot}\\syswow64`)
        ) {
          return {
            ok: false,
            message: `Refused direct file write inside protected Windows system directory: ${targetPath}`,
          };
        }
        const backupNote = createFileBackupSnapshot(targetPath, "write");
        const content = String(args.content ?? "");
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, content, "utf8");
        return {
          ok: true,
          message: `Wrote ${content.length} characters to ${targetPath}.${backupNote}`,
        };
      }
      if (op === "delete") {
        const winRoot = (process.env.WINDIR || "C:\\Windows").toLowerCase();
        const normalizedTarget = targetPath.toLowerCase();
        if (
          normalizedTarget.startsWith(`${winRoot}\\system32`) ||
          normalizedTarget.startsWith(`${winRoot}\\syswow64`)
        ) {
          return {
            ok: false,
            message: `Refused delete inside protected Windows system directory: ${targetPath}`,
          };
        }
        if (!fs.existsSync(targetPath)) {
          return { ok: false, message: `File not found: ${targetPath}` };
        }
        const backupNote = createFileBackupSnapshot(targetPath, "delete");
        fs.unlinkSync(targetPath);
        return {
          ok: true,
          message: `Deleted ${targetPath}.${backupNote}`,
        };
      }
      if (op === "mkdir") {
        fs.mkdirSync(targetPath, { recursive: true });
        return { ok: true, message: `Created folder ${targetPath}.` };
      }
      if (op === "reveal") {
        if (!fs.existsSync(targetPath)) {
          return { ok: false, message: `Path not found: ${targetPath}` };
        }
        const stat = fs.statSync(targetPath);
        if (stat.isDirectory()) {
          await shell.openPath(targetPath);
        } else {
          shell.showItemInFolder(targetPath);
        }
        return { ok: true, message: `Opened ${targetPath} in Explorer.` };
      }
      return { ok: false, message: `Unknown fileSystemOp operation: ${op}` };
    }

    if (toolName === "uiAutomation") {
      const op = String(args.operation || "findElements");
      if (process.platform !== "win32") {
        return {
          ok: true,
          message: `UI Automation '${op}' simulated (${process.platform} preview).`,
          elements: [],
        };
      }
      if (op === "findElements") {
        return await sendToPsWorker({
          op: "uiaFind",
          name: String(args.name || ""),
          controlType: String(args.controlType || ""),
        });
      }
      if (op === "invokeByName") {
        return await sendToPsWorker({
          op: "uiaInvoke",
          name: String(args.name || ""),
          controlType: String(args.controlType || ""),
        });
      }
      if (op === "setValueByName") {
        return await sendToPsWorker({
          op: "uiaSetValue",
          name: String(args.name || ""),
          value: String(args.value || ""),
        });
      }
      return { ok: false, message: `Unknown uiAutomation operation: ${op}` };
    }

    if (toolName === "systemControl") {
      const action = String(args.action || "").trim();
      const mediaVkMap = {
        volumeMute: 0xad,
        volumeDown: 0xae,
        volumeUp: 0xaf,
        mediaNext: 0xb0,
        mediaPrev: 0xb1,
        mediaPlayPause: 0xb3,
      };
      if (mediaVkMap[action] !== undefined) {
        if (process.platform !== "win32") {
          return { ok: true, message: `Simulated ${action} (${process.platform} preview).` };
        }
        return await sendToPsWorker({
          op: "hotkey",
          mods: [],
          mainVk: mediaVkMap[action],
          combo: action,
        });
      }
      if (action === "openGodModeFolder") {
        if (process.platform !== "win32") {
          return { ok: true, message: "Simulated opening Windows Master Control Panel (GodMode)." };
        }
        return await runWindowsShellCommand(
          "Start-Process explorer.exe -ArgumentList 'shell:::{ED7BA470-8E54-465E-825C-99712043E01C}'",
          "powershell",
          5000
        );
      }
      if (action === "openTaskManager") {
        return executeWindowsInputAction({ actionType: "launch", textOrKeys: "taskmgr.exe" });
      }
      if (action === "openDeviceManager") {
        return executeWindowsInputAction({ actionType: "launch", textOrKeys: "devmgmt.msc" });
      }
      if (action === "openSystemSettings") {
        if (process.platform !== "win32") {
          return { ok: true, message: "Simulated opening Windows Settings." };
        }
        await shell.openExternal("ms-settings:");
        return { ok: true, message: "Opened Windows Settings." };
      }
      if (action === "lockWorkstation") {
        if (process.platform !== "win32") {
          return { ok: true, message: "Simulated locking Windows workstation." };
        }
        return await sendToPsWorker({ op: "lockWorkstation" });
      }
      if (action === "captureScreenToFile") {
        let sources = [];
        try {
          sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 1920, height: 1080 },
          });
        } catch {
          sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 1280, height: 720 },
          });
        }
        const src = sources[0];
        if (!src || src.thumbnail.isEmpty()) {
          return { ok: false, message: "No readable screen source available." };
        }
        clipboard.writeImage(src.thumbnail);
        const outPath = path.join(app.getPath("desktop"), `Skydive-Capture-${Date.now()}.png`);
        fs.writeFileSync(outPath, src.thumbnail.toPNG());
        return { ok: true, message: `Saved screenshot to ${outPath} and copied to clipboard.` };
      }
      return { ok: false, message: `Unsupported systemControl action: ${action}` };
    }

    return { ok: false, message: `Unknown God Mode tool: ${toolName}` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Failed executing God Mode action.",
    };
  }
}

function getBackupPaths() {
  const dir = path.join(app.getPath("userData"), "backups");
  return { dir, indexPath: path.join(dir, "index.json") };
}

function loadBackupIndex() {
  const { indexPath } = getBackupPaths();
  try {
    if (!fs.existsSync(indexPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBackupIndex(list) {
  const { dir, indexPath } = getBackupPaths();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(list.slice(0, 40), null, 2), "utf8");
}

function createFileBackupSnapshot(targetPath, operation) {
  try {
    if (!fs.existsSync(targetPath)) return "";
    const stat = fs.statSync(targetPath);
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return "";
    const { dir } = getBackupPaths();
    fs.mkdirSync(dir, { recursive: true });
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const backupPath = path.join(dir, `${id}.bak`);
    fs.copyFileSync(targetPath, backupPath);
    const list = loadBackupIndex();
    list.unshift({
      id,
      originalPath: targetPath,
      backupPath,
      operation,
      sizeBytes: stat.size,
      createdAt: new Date().toISOString(),
    });
    const pruned = list.slice(40);
    for (const old of pruned) {
      try {
        if (old?.backupPath && fs.existsSync(old.backupPath)) fs.unlinkSync(old.backupPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    saveBackupIndex(list);
    return " (Backup saved for rollback.)";
  } catch {
    return "";
  }
}

function getAuditLogPath() {
  return path.join(app.getPath("userData"), "audit-log.json");
}

let activePermissionRules = [];
let clipboardHistoryTimer = null;
let lastObservedClipboard = "";
let lastCpuTotals = null;

function checkPermissionBlocked(kind, value) {
  const haystack = String(value || "").toLowerCase();
  if (!haystack) return "";
  for (const rule of activePermissionRules) {
    if (!rule || !rule.enabled || rule.kind !== kind) continue;
    const pattern = String(rule.pattern || "").trim().toLowerCase();
    if (!pattern) continue;
    if (rule.mode === "block" && haystack.includes(pattern)) {
      return `Blocked by your Per-App Permission Rule (${kind}: "${rule.pattern}").`;
    }
  }
  return "";
}

function getClipboardHistoryPath() {
  return path.join(app.getPath("userData"), "clipboard-history.json");
}

function loadClipboardHistory() {
  try {
    const p = getClipboardHistoryPath();
    if (!fs.existsSync(p)) return [];
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

function saveClipboardHistory(items) {
  try {
    fs.writeFileSync(getClipboardHistoryPath(), JSON.stringify(items.slice(0, 30), null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

function recordClipboardText(text) {
  const clean = String(text || "");
  if (!clean.trim() || clean === lastObservedClipboard) return;
  lastObservedClipboard = clean;
  const list = loadClipboardHistory().filter((it) => it.text !== clean);
  list.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: clean.slice(0, 4000),
    copiedAt: new Date().toISOString(),
  });
  saveClipboardHistory(list.slice(0, 30));
}

function startClipboardMonitor() {
  if (clipboardHistoryTimer) return;
  try {
    lastObservedClipboard = clipboard.readText() || "";
  } catch {
    lastObservedClipboard = "";
  }
  clipboardHistoryTimer = setInterval(() => {
    try {
      const current = clipboard.readText();
      if (current && current !== lastObservedClipboard) {
        recordClipboardText(current);
      }
    } catch {
      // Ignore transient clipboard lock errors on Windows
    }
  }, 1500);
}

function stopClipboardMonitor() {
  if (clipboardHistoryTimer) {
    clearInterval(clipboardHistoryTimer);
    clipboardHistoryTimer = null;
  }
}

function computeCpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  let pct = 0;
  if (lastCpuTotals && total > lastCpuTotals.total) {
    const dIdle = idle - lastCpuTotals.idle;
    const dTotal = total - lastCpuTotals.total;
    pct = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
  }
  lastCpuTotals = { idle, total };
  return pct;
}

function getSystemHealthSnapshot() {
  const totalMemMB = Math.round(os.totalmem() / (1024 * 1024));
  const freeMemMB = Math.round(os.freemem() / (1024 * 1024));
  const ramUsedPercent =
    totalMemMB > 0 ? Math.round(((totalMemMB - freeMemMB) / totalMemMB) * 100) : 0;
  const cpuPercent = computeCpuPercent();
  let diskFreeGB = null;
  let diskTotalGB = null;
  const driveLabel = process.platform === "win32" ? "C:\\" : "/";
  try {
    if (typeof fs.statfsSync === "function") {
      const st = fs.statfsSync(driveLabel);
      diskFreeGB = Math.round(((st.bavail * st.bsize) / (1024 ** 3)) * 10) / 10;
      diskTotalGB = Math.round(((st.blocks * st.bsize) / (1024 ** 3)) * 10) / 10;
    }
  } catch {
    diskFreeGB = null;
    diskTotalGB = null;
  }
  return {
    cpuPercent,
    ramUsedPercent,
    totalMemMB,
    freeMemMB,
    diskFreeGB,
    diskTotalGB,
    driveLabel,
    sampledAt: new Date().toISOString(),
  };
}

function runPowerShellJson(script, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, message: (stderr || err.message || "PowerShell call failed.").trim() });
          return;
        }
        const raw = String(stdout || "").trim();
        try {
          resolve({ ok: true, data: raw ? JSON.parse(raw) : null });
        } catch {
          resolve({ ok: true, text: raw });
        }
      }
    );
  });
}

async function getForegroundWindowInfo() {
  if (process.platform !== "win32") {
    return {
      ok: true,
      title: "Skydive Preview Window",
      processName: process.platform,
      pid: process.pid,
    };
  }
  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class SkyFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$h = [SkyFg]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][SkyFg]::GetWindowText($h, $sb, 512)
$p = 0
[void][SkyFg]::GetWindowThreadProcessId($h, [ref]$p)
$name = ""
try { $name = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch {}
@{ title = $sb.ToString(); processName = $name; pid = $p } | ConvertTo-Json -Compress
`;
  const res = await runPowerShellJson(ps, 6000);
  if (res.ok && res.data) {
    return {
      ok: true,
      title: String(res.data.title || ""),
      processName: String(res.data.processName || ""),
      pid: Number(res.data.pid || 0),
    };
  }
  return { ok: false, title: "", processName: "" };
}

async function ocrActiveWindow() {
  if (process.platform !== "win32") {
    return {
      ok: false,
      engine: "unavailable",
      text: "",
      message: "Active window OCR requires Windows 10/11 (WinRT OCR / UI Automation).",
    };
  }
  const fg = await getForegroundWindowInfo();
  // Try Windows UI Automation text extraction first for fast zero-screenshot reading.
  const uiRes = await sendToPsWorker({
    op: "uiaFind",
    name: "",
    controlType: "",
  }).catch(() => null);
  const uiTextLines = (uiRes?.elements || [])
    .map((el) => String(el.name || "").trim())
    .filter((s) => s.length > 0);
  if (uiTextLines.length > 0) {
    return {
      ok: true,
      engine: "UI Automation",
      windowTitle: fg.title,
      text: Array.from(new Set(uiTextLines)).slice(0, 120).join("\n"),
    };
  }
  // Fallback to WinRT Windows.Media.Ocr over a temporary desktop frame
  const ps = `
$tmp = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "skydive_ocr_$PID.png")
$bmp = $null; $g = $null; $stream = $null
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $bmp.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $g = $null
  $bmp.Dispose(); $bmp = $null
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime]
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($op, $type) { $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $task.Wait(); return $task.Result }
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $swBmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) {
    @{ ok = $false; message = "Windows OCR language pack is not installed in this Windows profile." } | ConvertTo-Json -Compress
  } else {
    $ocrRes = Await ($engine.RecognizeAsync($swBmp)) ([Windows.Media.Ocr.OcrResult])
    @{ ok = $true; engine = "WinRT OCR"; text = $ocrRes.Text } | ConvertTo-Json -Compress
  }
} catch {
  @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
} finally {
  if ($null -ne $stream) { try { $stream.Dispose() } catch {} }
  if ($null -ne $g) { try { $g.Dispose() } catch {} }
  if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}
`;
  const res = await runPowerShellJson(ps, 20000);
  if (res.ok && res.data && res.data.ok) {
    return {
      ok: true,
      engine: String(res.data.engine || "WinRT OCR"),
      windowTitle: fg.title,
      text: String(res.data.text || ""),
    };
  }
  return {
    ok: false,
    engine: "WinRT OCR",
    windowTitle: fg.title,
    text: "",
    message: res.data?.message || res.message || "OCR could not extract text from the active window.",
  };
}

async function runOutlookAction(payload) {
  const op = String(payload?.operation || "listInbox");
  if (process.platform !== "win32") {
    return {
      ok: false,
      message: "Local Outlook integration requires Windows with Microsoft Outlook installed.",
    };
  }
  const safeTo = String(payload?.to || "").replace(/'/g, "''");
  const safeSubj = String(payload?.subject || "").replace(/'/g, "''");
  const safeBody = String(payload?.body || "").replace(/'/g, "''");
  const maxN = Math.max(1, Math.min(20, Number(payload?.maxResults || 10)));

  let bodyPs = "";
  if (op === "listInbox") {
    bodyPs = `
$inbox = $ns.GetDefaultFolder(6)
$items = @($inbox.Items | Sort-Object ReceivedTime -Descending | Select-Object -First ${maxN})
$out = foreach ($m in $items) { @{ subject = "$($m.Subject)"; from = "$($m.SenderName)"; date = "$($m.ReceivedTime)"; unread = [bool]$m.UnRead } }
@{ ok = $true; items = @($out); message = "Loaded $($out.Count) Outlook emails." } | ConvertTo-Json -Depth 4 -Compress
`;
  } else if (op === "listCalendar") {
    bodyPs = `
$cal = $ns.GetDefaultFolder(9)
$now = Get-Date
$end = $now.AddDays(7)
$items = @($cal.Items | Where-Object { $_.Start -ge $now -and $_.Start -le $end } | Sort-Object Start | Select-Object -First ${maxN})
$out = foreach ($e in $items) { @{ summary = "$($e.Subject)"; start = "$($e.Start)"; end = "$($e.End)"; location = "$($e.Location)" } }
@{ ok = $true; items = @($out); message = "Loaded $($out.Count) Outlook events." } | ConvertTo-Json -Depth 4 -Compress
`;
  } else if (op === "draftEmail" || op === "sendEmail") {
    const actionLine = op === "sendEmail" ? "$mail.Send()" : "$mail.Save()";
    bodyPs = `
$mail = $ol.CreateItem(0)
$mail.To = '${safeTo}'
$mail.Subject = '${safeSubj}'
$mail.Body = '${safeBody}'
${actionLine}
@{ ok = $true; message = "${op === "sendEmail" ? "Sent email via Outlook" : "Saved draft in Outlook"}." } | ConvertTo-Json -Compress
`;
  } else {
    return { ok: false, message: `Unknown Outlook operation: ${op}` };
  }

  const ps = `
try {
  $ol = New-Object -ComObject Outlook.Application
  $ns = $ol.GetNamespace("MAPI")
  ${bodyPs}
} catch {
  @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;
  const res = await runPowerShellJson(ps, 15000);
  if (res.ok && res.data) return res.data;
  return { ok: false, message: res.message || "Outlook COM action failed." };
}

function loadPersistentAuditLog() {
  const filePath = getAuditLogPath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePersistentAuditLog(entries) {
  try {
    const filePath = getAuditLogPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(entries.slice(0, 200), null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

function setTakeoverMonitor(enabled) {
  if (takeoverTimer) {
    clearInterval(takeoverTimer);
    takeoverTimer = null;
  }
  if (!enabled) return false;

  lastCursorPos = screen.getCursorScreenPoint();
  takeoverTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const threshold = Math.max(18, Math.min(200, Number(inputIntegrityConfig.takeoverThresholdPx) || 48));
    if (isExecutingAction || Date.now() - lastProgrammaticAt < 900) {
      lastCursorPos = screen.getCursorScreenPoint();
      return;
    }
    const cur = screen.getCursorScreenPoint();
    if (lastCursorPos) {
      const dist = Math.hypot(cur.x - lastCursorPos.x, cur.y - lastCursorPos.y);
      if (dist > threshold) {
        lastCursorPos = cur;
        lastInputTick = Date.now();
        if (process.platform === "win32" && psWorker && psWorkerReady) {
          void sendToPsWorker({ op: "releaseAll" }).catch(() => {});
        }
        hideAiCursor();
        mainWindow.webContents.send("skydive:physical-takeover");
        return;
      }
    }
    lastCursorPos = cur;
  }, 140);
  return true;
}

function buildValidPng16x16() {
  const width = 16;
  const height = 16;
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x++) {
      const idx = y * stride + 1 + x * 4;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const r = Math.hypot(dx, dy);
      if (r <= 7.2) {
        if (r <= 2.4) {
          raw[idx] = 11;
          raw[idx + 1] = 15;
          raw[idx + 2] = 23;
          raw[idx + 3] = 255;
        } else {
          raw[idx] = 56;
          raw[idx + 1] = 189;
          raw[idx + 2] = 248;
          raw[idx + 3] = 255;
        }
      } else {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      }
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(crcBuf), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function createTray() {
  try {
    const icon = nativeImage.createFromBuffer(buildValidPng16x16());
    tray = new Tray(icon);
    tray.setToolTip("Skydive Desktop (Admin)");

    const contextMenu = Menu.buildFromTemplate([
      {
        label: "Show / Hide Overlay",
        click: () => {
          if (!mainWindow) return;
          if (mainWindow.isVisible()) mainWindow.hide();
          else {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: "Quick Command Palette",
        click: () => {
          if (!mainWindow) return;
          if (!mainWindow.isVisible()) mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send("skydive:toggle-quick-palette");
        },
      },
      {
        label: "Unlock Click-Through",
        click: () => {
          if (!mainWindow) return;
          isClickThroughLocked = false;
          mainWindow.setIgnoreMouseEvents(false, { forward: true });
          mainWindow.webContents.send("skydive:shortcut-triggered", "unlockClickThrough");
          mainWindow.webContents.send("skydive:window-state-sync", { clickThrough: false });
        },
      },
      {
        id: "alwaysOnTop",
        label: "Toggle Always On Top",
        type: "checkbox",
        checked: isAlwaysOnTopState,
        click: (menuItem) => {
          if (!mainWindow) return;
          isAlwaysOnTopState = Boolean(menuItem.checked);
          mainWindow.setAlwaysOnTop(isAlwaysOnTopState, "screen-saver");
          mainWindow.webContents.send("skydive:window-state-sync", {
            alwaysOnTop: isAlwaysOnTopState,
          });
        },
      },
      {
        label: "Opacity",
        submenu: [
          {
            label: "Ghost (30%)",
            click: () => {
              if (!mainWindow) return;
              mainWindow.setOpacity(0.3);
              mainWindow.webContents.send("skydive:window-state-sync", { opacity: 0.3 });
            },
          },
          {
            label: "Balanced (75%)",
            click: () => {
              if (!mainWindow) return;
              mainWindow.setOpacity(0.75);
              mainWindow.webContents.send("skydive:window-state-sync", { opacity: 0.75 });
            },
          },
          {
            label: "Solid (100%)",
            click: () => {
              if (!mainWindow) return;
              mainWindow.setOpacity(1.0);
              mainWindow.webContents.send("skydive:window-state-sync", { opacity: 1.0 });
            },
          },
        ],
      },
      { type: "separator" },
      {
        label: "Quit Skydive",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

    trayContextMenu = contextMenu;
    tray.setContextMenu(contextMenu);
    tray.on("click", () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible()) mainWindow.hide();
      else {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch {
    tray = null;
  }
}

function configureSessionPermissions() {
  const allowedPermissions = new Set([
    "media",
    "display-capture",
    "clipboard-read",
    "clipboard-sanitized-write",
    "notifications",
  ]);

  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return allowedPermissions.has(permission);
  });

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });

  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      let settled = false;
      const safeCallback = (options) => {
        if (settled) return;
        settled = true;
        try {
          callback(options);
        } catch {
          // Ignore callback race if request was aborted
        }
      };

      const wantAudio =
        process.platform === "win32" &&
        Boolean(request && request.audioRequested) &&
        !disableLoopbackNextDisplayMedia;
      disableLoopbackNextDisplayMedia = false;

      try {
        const wantsWindow =
          typeof preferredDisplaySourceId === "string" &&
          preferredDisplaySourceId.startsWith("window:");
        // Use thumbnailSize 0x0 to avoid Windows 11 Electron/Chromium capture crashes
        let sources = [];
        try {
          sources = await desktopCapturer.getSources({
            types: wantsWindow ? ["screen", "window"] : ["screen"],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
        } catch {
          sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
        }

        if ((!sources || sources.length === 0) && !wantsWindow) {
          sources = await desktopCapturer.getSources({
            types: ["window"],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
        }

        if (!sources || sources.length === 0) {
          safeCallback({});
          return;
        }

        let chosen = null;
        if (preferredDisplaySourceId) {
          chosen = sources.find((s) => s.id === preferredDisplaySourceId) || null;
        }
        if (!chosen) {
          chosen = sources.find((s) => s.id.startsWith("screen:")) || sources[0];
        }

        if (wantAudio) {
          safeCallback({ video: chosen, audio: "loopback" });
        } else {
          safeCallback({ video: chosen });
        }
      } catch {
        safeCallback({});
      }
    },
    { useSystemPicker: false }
  );
}

async function ensureAppUrl() {
  if (process.env.SKYDIVE_URL) {
    activeAppUrl = process.env.SKYDIVE_URL;
    return activeAppUrl;
  }

  const embeddedPath = path.join(__dirname, "embedded-server.cjs");
  const shouldStartEmbedded =
    app.isPackaged || (process.env.NODE_ENV === "production" && fs.existsSync(embeddedPath));

  if (!shouldStartEmbedded) {
    activeAppUrl = "http://localhost:3000";
    return activeAppUrl;
  }

  if (!fs.existsSync(embeddedPath)) {
    throw new Error("Embedded server bundle not found. Run npm run build:server first.");
  }

  process.env.SKYDIVE_EMBEDDED = "1";
  process.env.NODE_ENV = "production";
  const distPath = path.join(__dirname, "..", "dist");
  const { startServer } = require(embeddedPath);

  embeddedServerHandle = await startServer({
    isProd: true,
    distPath,
    port: 3000,
    host: "127.0.0.1",
    allowPortFallback: true,
  });

  activeAppUrl = `http://127.0.0.1:${embeddedServerHandle.port}`;
  return activeAppUrl;
}

function createWindow(urlToLoad) {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { x: waX, y: waY, width: screenW, height: screenH } = primaryDisplay.workArea;
  const winW = Math.max(360, Math.min(1240, screenW - 40));
  const winH = Math.max(160, Math.min(800, screenH - 40));

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    minWidth: 360,
    minHeight: 160,
    x: waX + Math.max(0, Math.round((screenW - winW) / 2)),
    y: waY + Math.max(0, Math.round((screenH - winH) / 2)),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    hasShadow: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === "win32") {
    mainWindow.setAlwaysOnTop(true, "screen-saver");
  }

  mainWindow.loadURL(urlToLoad);

  if (process.env.OPEN_DEVTOOLS === "true") {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  mainWindow.on("close", (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerShortcuts(shortcutMap) {
  for (const acc of registeredAccelerators) {
    try {
      globalShortcut.unregister(acc);
    } catch {
      // Ignore invalid unregister
    }
  }
  registeredAccelerators = [];

  if (!shortcutMap || typeof shortcutMap !== "object") return { ok: true, failed: [] };

  const failed = [];
  for (const [actionId, combo] of Object.entries(shortcutMap)) {
    const accelerator = toElectronAccelerator(combo);
    if (!accelerator) continue;
    try {
      const success = globalShortcut.register(accelerator, () => {
        if (!mainWindow) return;
        if (actionId === "toggleOverlay") {
          if (mainWindow.isVisible()) {
            mainWindow.hide();
          } else {
            mainWindow.show();
            mainWindow.focus();
          }
        }
        mainWindow.webContents.send("skydive:shortcut-triggered", actionId);
      });
      if (success) {
        registeredAccelerators.push(accelerator);
      } else {
        failed.push({ actionId, combo });
      }
    } catch {
      failed.push({ actionId, combo });
    }
  }
  return { ok: failed.length === 0, failed };
}

if (gotSingleInstanceLock) {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (!mainWindow.isVisible()) mainWindow.show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    loadDotEnvFiles();
    configureSessionPermissions();

  if (process.platform === "win32") {
    ensurePsWorker().catch(() => {});
  }

  let urlToLoad = activeAppUrl;
  try {
    urlToLoad = await ensureAppUrl();
  } catch (err) {
    dialog.showErrorBox(
      "Skydive Startup Error",
      err instanceof Error ? err.message : "Failed to start local Skydive backend."
    );
    app.quit();
    return;
  }

  createWindow(urlToLoad);
  createTray();
  startClipboardMonitor();
  computeCpuPercent();

  ipcMain.handle("skydive:get-runtime", async () => ({
    isElectron: true,
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    openAtLogin: app.getLoginItemSettings().openAtLogin,
    isElevated: await checkIsElevated(),
    serverUrl: activeAppUrl,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
  }));

  ipcMain.handle("skydive:relaunch-as-admin", async () => {
    return relaunchAsAdmin();
  });

  ipcMain.handle("skydive:set-always-on-top", (_evt, enabled) => {
    if (!mainWindow) return false;
    mainWindow.setAlwaysOnTop(Boolean(enabled), "screen-saver");
    isAlwaysOnTopState = mainWindow.isAlwaysOnTop();
    const trayItem = trayContextMenu?.getMenuItemById("alwaysOnTop");
    if (trayItem) trayItem.checked = isAlwaysOnTopState;
    return isAlwaysOnTopState;
  });

  ipcMain.handle("skydive:set-opacity", (_evt, opacity) => {
    if (!mainWindow) return 1;
    const clamped = Math.max(0.15, Math.min(1, Number(opacity) || 1));
    mainWindow.setOpacity(clamped);
    return clamped;
  });

  ipcMain.handle("skydive:set-click-through", (_evt, enabled) => {
    if (!mainWindow) return false;
    isClickThroughLocked = Boolean(enabled);
    mainWindow.setIgnoreMouseEvents(isClickThroughLocked, { forward: true });
    return isClickThroughLocked;
  });

  ipcMain.handle("skydive:set-compact-mode", (_evt, compact) => {
    if (!mainWindow) return;
    const isCompact = Boolean(compact);
    if (lastCompactMode === null) {
      lastCompactMode = isCompact;
      if (!isCompact) return;
    } else if (lastCompactMode === isCompact) {
      return;
    }
    lastCompactMode = isCompact;

    const primaryDisplay = screen.getPrimaryDisplay();
    const { x: waX, y: waY, width: screenW, height: screenH } = primaryDisplay.workArea;
    if (isCompact) {
      mainWindow.setSize(480, 270, true);
      mainWindow.setPosition(waX + Math.max(0, screenW - 504), waY + 24, true);
    } else {
      const w = Math.max(360, Math.min(1240, screenW - 40));
      const h = Math.max(160, Math.min(800, screenH - 40));
      mainWindow.setSize(w, h, true);
      mainWindow.setPosition(
        waX + Math.max(0, Math.round((screenW - w) / 2)),
        waY + Math.max(0, Math.round((screenH - h) / 2)),
        true
      );
    }
  });

  ipcMain.handle("skydive:set-launch-on-startup", (_evt, enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.handle("skydive:execute-desktop-action", (_evt, payload) => {
    return executeWindowsInputAction(payload);
  });

  ipcMain.handle("skydive:execute-god-action", (_evt, payload) => {
    return executeGodModeAction(payload);
  });

  ipcMain.handle("skydive:get-system-snapshot", () => {
    return getSystemSnapshot();
  });

  ipcMain.handle("skydive:read-clipboard-text", () => {
    return clipboard.readText();
  });

  ipcMain.handle("skydive:write-clipboard-text", (_evt, text) => {
    clipboard.writeText(String(text ?? ""));
    return true;
  });

  ipcMain.handle("skydive:show-notification", (_evt, title, body) => {
    try {
      if (Notification.isSupported()) {
        new Notification({
          title: String(title || "Skydive"),
          body: String(body || ""),
        }).show();
        return true;
      }
    } catch {
      // Ignore notification error
    }
    return false;
  });

  ipcMain.handle("skydive:list-file-backups", () => {
    return loadBackupIndex();
  });

  ipcMain.handle("skydive:restore-file-backup", (_evt, backupId) => {
    try {
      const list = loadBackupIndex();
      const entry = list.find((b) => b.id === backupId);
      if (!entry || !entry.backupPath || !fs.existsSync(entry.backupPath)) {
        return { ok: false, message: "Backup file not found." };
      }
      fs.mkdirSync(path.dirname(entry.originalPath), { recursive: true });
      fs.copyFileSync(entry.backupPath, entry.originalPath);
      return { ok: true, message: `Restored ${entry.originalPath} from backup.` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Failed to restore backup.",
      };
    }
  });

  ipcMain.handle("skydive:get-audit-log", () => {
    return loadPersistentAuditLog();
  });

  ipcMain.handle("skydive:append-audit-log", (_evt, entry) => {
    const list = loadPersistentAuditLog();
    list.unshift(entry);
    return savePersistentAuditLog(list);
  });

  ipcMain.handle("skydive:clear-audit-log", () => {
    return savePersistentAuditLog([]);
  });

  ipcMain.handle("skydive:check-for-updates", async () => {
    if (!app.isPackaged) {
      return {
        ok: true,
        updateAvailable: false,
        version: app.getVersion(),
        message: `Running dev build v${app.getVersion()}. Auto-updates activate once packaged with electron-updater and a publish URL.`,
      };
    }
    try {
      const { autoUpdater } = require("electron-updater");
      autoUpdater.autoDownload = false;
      const res = await autoUpdater.checkForUpdates();
      const nextVer = res?.updateInfo?.version;
      const available = Boolean(nextVer && nextVer !== app.getVersion());
      return {
        ok: true,
        updateAvailable: available,
        version: nextVer || app.getVersion(),
        message: available
          ? `Update available: v${nextVer}`
          : `You are on the latest version (v${app.getVersion()}).`,
      };
    } catch {
      return {
        ok: false,
        updateAvailable: false,
        version: app.getVersion(),
        message: `Installed version v${app.getVersion()}. Uncomment the publish block in electron-builder.yml and push a GitHub Release to enable one-click updates.`,
      };
    }
  });

  ipcMain.handle("skydive:download-update", async () => {
    if (!app.isPackaged) {
      return { ok: false, message: "Download updates requires a packaged Windows build." };
    }
    try {
      const { autoUpdater } = require("electron-updater");
      await autoUpdater.downloadUpdate();
      return { ok: true, message: "Update downloaded. Click Install & Restart to apply." };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Failed to download update.",
      };
    }
  });

  ipcMain.handle("skydive:install-update", () => {
    if (!app.isPackaged) {
      return { ok: false, message: "Install update requires a packaged Windows build." };
    }
    try {
      const { autoUpdater } = require("electron-updater");
      isQuitting = true;
      autoUpdater.quitAndInstall(false, true);
      return { ok: true, message: "Restarting to install update..." };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Failed to launch updater.",
      };
    }
  });

  ipcMain.handle("skydive:get-foreground-app", () => {
    return getForegroundWindowInfo();
  });

  ipcMain.handle("skydive:ocr-active-window", () => {
    return ocrActiveWindow();
  });

  ipcMain.handle("skydive:outlook-action", (_evt, payload) => {
    return runOutlookAction(payload);
  });

  ipcMain.handle("skydive:office-action", (_evt, payload) => {
    return sendOfficeCommand(
      String(payload?.target || "context"),
      String(payload?.op || "context"),
      payload?.args && typeof payload.args === "object" ? payload.args : {},
      typeof payload?.timeoutMs === "number" ? payload.timeoutMs : 25000
    );
  });

  ipcMain.handle("skydive:file-engine-action", (_evt, payload) => {
    return executeFileEngineAction(payload && typeof payload === "object" ? payload : {}, {
      resolvePath: resolveUserFilePath,
      checkBlocked: checkPermissionBlocked,
      backupFile: createFileBackupSnapshot,
    });
  });

  ipcMain.handle("skydive:get-system-health", () => {
    return getSystemHealthSnapshot();
  });

  ipcMain.handle("skydive:read-file-text", (_evt, filePath) => {
    try {
      const resolved = resolveUserFilePath(String(filePath || ""));
      if (!fs.existsSync(resolved)) {
        return { ok: true, exists: false, content: "" };
      }
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        return { ok: false, exists: true, content: "", message: "Target is a directory." };
      }
      const cap = 65536;
      const readLen = Math.min(stat.size, cap);
      const buf = Buffer.alloc(readLen);
      const fd = fs.openSync(resolved, "r");
      try {
        fs.readSync(fd, buf, 0, readLen, 0);
      } finally {
        fs.closeSync(fd);
      }
      return {
        ok: true,
        exists: true,
        content: buf.toString("utf8"),
        truncated: stat.size > cap,
      };
    } catch (err) {
      return {
        ok: false,
        exists: false,
        content: "",
        message: err instanceof Error ? err.message : "Could not read file.",
      };
    }
  });

  ipcMain.handle("skydive:get-clipboard-history", () => {
    return loadClipboardHistory();
  });

  ipcMain.handle("skydive:clear-clipboard-history", () => {
    return saveClipboardHistory([]);
  });

  ipcMain.handle("skydive:set-permission-rules", (_evt, rules) => {
    activePermissionRules = Array.isArray(rules) ? rules : [];
    return true;
  });

  ipcMain.handle("skydive:set-takeover-monitor", (_evt, enabled) => {
    return setTakeoverMonitor(Boolean(enabled));
  });

  ipcMain.handle("skydive:set-ai-cursor-config", (_evt, cfg) => {
    return setAiCursorConfig(cfg);
  });

  ipcMain.handle("skydive:release-all-inputs", async () => {
    if (process.platform !== "win32") {
      return { ok: true, message: "Released virtual inputs (browser/non-Windows preview)." };
    }
    try {
      return await sendToPsWorker({ op: "releaseAll" });
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Failed to release inputs." };
    }
  });

  ipcMain.handle("skydive:set-input-config", (_evt, patch) => {
    if (patch && typeof patch === "object") {
      if (["fast", "balanced", "compatible"].includes(patch.profile)) {
        inputIntegrityConfig.profile = patch.profile;
      }
      if (["auto", "unicode", "clipboard"].includes(patch.typingMode)) {
        inputIntegrityConfig.typingMode = patch.typingMode;
      }
      if (typeof patch.clipboardThreshold === "number") {
        inputIntegrityConfig.clipboardThreshold = Math.max(20, Math.min(2000, Math.round(patch.clipboardThreshold)));
      }
      if (typeof patch.restoreClipboard === "boolean") {
        inputIntegrityConfig.restoreClipboard = patch.restoreClipboard;
      }
      if (typeof patch.takeoverThresholdPx === "number") {
        inputIntegrityConfig.takeoverThresholdPx = Math.max(18, Math.min(200, Math.round(patch.takeoverThresholdPx)));
      }
    }
    return { ...inputIntegrityConfig };
  });

  ipcMain.handle("skydive:get-input-diagnostics", async () => {
    const primary = screen.getPrimaryDisplay();
    const cur = screen.getCursorScreenPoint();
    const nearest = screen.getDisplayNearestPoint(cur) || primary;
    if (process.platform !== "win32") {
      return {
        ok: true,
        isWindows: false,
        cursorX: cur.x,
        cursorY: cur.y,
        dpiScale: nearest.scaleFactor || 1,
        displayLabel: `${nearest.bounds.width}x${nearest.bounds.height} @ ${Math.round((nearest.scaleFactor || 1) * 100)}%`,
        virtualBounds: nearest.bounds,
        foregroundTitle: "Browser Preview",
        underTitle: "Skydive Web UI",
        underIsSelf: true,
        held: { ctrl: false, shift: false, alt: false, win: false, mouseLeft: false, mouseRight: false, mouseMiddle: false, escape: false },
        idleMs: Math.max(0, Date.now() - lastInputTick),
        config: { ...inputIntegrityConfig },
      };
    }
    try {
      const diag = await sendToPsWorker({ op: "diagnostics", excludePid: process.pid });
      return {
        ...diag,
        isWindows: true,
        dpiScale: nearest.scaleFactor || 1,
        displayLabel: `${nearest.size.width}x${nearest.size.height} @ ${Math.round((nearest.scaleFactor || 1) * 100)}%`,
        config: { ...inputIntegrityConfig },
      };
    } catch (err) {
      return {
        ok: false,
        isWindows: true,
        cursorX: cur.x,
        cursorY: cur.y,
        dpiScale: nearest.scaleFactor || 1,
        displayLabel: `${nearest.size.width}x${nearest.size.height}`,
        message: err instanceof Error ? err.message : "Diagnostics unavailable.",
        config: { ...inputIntegrityConfig },
      };
    }
  });

  ipcMain.handle("skydive:register-shortcuts", (_evt, shortcutMap) => {
    return registerShortcuts(shortcutMap);
  });

  ipcMain.handle("skydive:set-preferred-source", (_evt, sourceId) => {
    preferredDisplaySourceId = typeof sourceId === "string" ? sourceId : null;
    return preferredDisplaySourceId;
  });

  ipcMain.handle("skydive:set-capture-loopback-disabled", (_evt, disabled) => {
    disableLoopbackNextDisplayMedia = Boolean(disabled);
    return disableLoopbackNextDisplayMedia;
  });

  ipcMain.handle("skydive:get-desktop-sources", async (_evt, opts) => {
    const includeThumbnails = opts?.includeThumbnails !== false;
    const mapSources = (list) =>
      (list || []).map((s) => ({
        id: s.id,
        name: s.name,
        displayId: s.display_id || undefined,
        thumbnailDataUrl:
          includeThumbnails && s.thumbnail && !s.thumbnail.isEmpty()
            ? s.thumbnail.toDataURL()
            : "",
        isScreen: s.id.startsWith("screen:"),
      }));

    if (!includeThumbnails) {
      try {
        const list = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
          fetchWindowIcons: false,
        });
        return mapSources(list);
      } catch {
        const screensOnly = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 0, height: 0 },
          fetchWindowIcons: false,
        });
        return mapSources(screensOnly);
      }
    }

    try {
      const list = await desktopCapturer.getSources({
        types: ["screen", "window"],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      });
      return mapSources(list);
    } catch {
      try {
        const screensOnly = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 320, height: 180 },
          fetchWindowIcons: false,
        });
        return mapSources(screensOnly);
      } catch {
        const minimal = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 0, height: 0 },
          fetchWindowIcons: false,
        });
        return mapSources(minimal);
      }
    }
  });

  ipcMain.handle("skydive:capture-screen-frame", async (_evt, sourceId) => {
    try {
      const wantWindow = typeof sourceId === "string" && sourceId.startsWith("window:");
      let sources = [];
      try {
        sources = await desktopCapturer.getSources({
          types: wantWindow ? ["screen", "window"] : ["screen"],
          thumbnailSize: { width: 1280, height: 720 },
          fetchWindowIcons: false,
        });
      } catch {
        sources = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 1280, height: 720 },
          fetchWindowIcons: false,
        });
      }
      if (!sources || sources.length === 0) {
        return { ok: false, message: "No screen capture sources found." };
      }
      const chosen =
        (sourceId && sources.find((s) => s.id === sourceId)) ||
        sources.find((s) => s.id.startsWith("screen:")) ||
        sources[0];
      if (!chosen || !chosen.thumbnail || chosen.thumbnail.isEmpty()) {
        return { ok: false, message: "Captured screen frame was empty." };
      }
      const size = chosen.thumbnail.getSize();
      const jpegBuf = chosen.thumbnail.toJPEG(78);
      return {
        ok: true,
        dataUrl: `data:image/jpeg;base64,${jpegBuf.toString("base64")}`,
        width: size.width,
        height: size.height,
        displayId: chosen.display_id || undefined,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Screen frame capture failed.",
      };
    }
  });

  ipcMain.handle("skydive:window-control", (_evt, action) => {
    if (!mainWindow) return;
    if (action === "minimize") mainWindow.minimize();
    else if (action === "hide") mainWindow.hide();
    else if (action === "maximize") {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === "close") {
      isQuitting = true;
      mainWindow.close();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(activeAppUrl);
  });
  });
}

app.on("before-quit", async () => {
  isQuitting = true;
  setTakeoverMonitor(false);
  stopClipboardMonitor();
  destroyAiCursorWindow();
  globalShortcut.unregisterAll();
  resetPsWorker();
  resetOfficeWorker();
  if (embeddedServerHandle) {
    try {
      await embeddedServerHandle.close();
    } catch {
      // Ignore server shutdown error
    }
    embeddedServerHandle = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
