import type { GodToolName } from "../types/skydive";

export interface OfflineCommandMatch {
  label: string;
  run: () => Promise<{ ok: boolean; message: string }>;
}

/**
 * Matches common instant/offline Windows commands so Skydive can execute them
 * locally with zero cloud latency or when disconnected from the internet.
 */
export function matchOfflineCommand(rawInput: string): OfflineCommandMatch | null {
  const input = rawInput.trim().toLowerCase();
  if (!input) return null;
  const bridge = window.skydiveDesktop;

  const sys = (action: string, label: string): OfflineCommandMatch => ({
    label,
    run: async () => {
      if (!bridge) {
        return {
          ok: false,
          message: `"${label}" requires the Skydive Windows desktop app.`,
        };
      }
      const res = await bridge.executeGodAction({
        toolName: "systemControl" as GodToolName,
        args: { action },
      });
      return { ok: res.ok, message: res.message || `${label} executed.` };
    },
  });

  const snap = (windowMode: string, label: string): OfflineCommandMatch => ({
    label,
    run: async () => {
      if (!bridge) {
        return { ok: false, message: `"${label}" requires the Skydive Windows desktop app.` };
      }
      const res = await bridge.executeGodAction({
        toolName: "manageProcess" as GodToolName,
        args: { operation: "windowState", windowMode, target: "" },
      });
      return { ok: res.ok, message: res.message || `${label} applied.` };
    },
  });

  if (/^(mute|volume mute|toggle mute|unmute)$/.test(input)) {
    return sys("volumeMute", "Toggle Volume Mute");
  }
  if (/^(volume up|louder|turn up volume)$/.test(input)) {
    return sys("volumeUp", "Volume Up");
  }
  if (/^(volume down|quieter|turn down volume|lower volume)$/.test(input)) {
    return sys("volumeDown", "Volume Down");
  }
  if (/^(play|pause|play pause|media play|media pause)$/.test(input)) {
    return sys("mediaPlayPause", "Play / Pause Media");
  }
  if (/^(next track|skip song|next song)$/.test(input)) {
    return sys("mediaNext", "Next Media Track");
  }
  if (/^(previous track|prev song|previous song)$/.test(input)) {
    return sys("mediaPrev", "Previous Media Track");
  }
  if (/^(lock|lock pc|lock screen|lock computer|lock workstation)$/.test(input)) {
    return sys("lockWorkstation", "Lock Workstation");
  }
  if (/^(screenshot|take screenshot|capture screen|snap screen)$/.test(input)) {
    return sys("captureScreenToFile", "Save Screenshot to Desktop");
  }
  if (/^(open )?(task manager|taskmgr)$/.test(input)) {
    return sys("openTaskManager", "Open Task Manager");
  }
  if (/^(open )?(settings|windows settings|system settings)$/.test(input)) {
    return sys("openSystemSettings", "Open Windows Settings");
  }
  if (/^(open )?(device manager)$/.test(input)) {
    return sys("openDeviceManager", "Open Device Manager");
  }
  if (/^(open )?(god mode|godmode|master control panel)$/.test(input)) {
    return sys("openGodModeFolder", "Open Windows GodMode Folder");
  }
  if (/^(snap left|window left|move left)$/.test(input)) {
    return snap("left", "Snap Active Window Left");
  }
  if (/^(snap right|window right|move right)$/.test(input)) {
    return snap("right", "Snap Active Window Right");
  }
  if (/^(maximize|maximize window)$/.test(input)) {
    return snap("maximize", "Maximize Active Window");
  }
  if (/^(minimize|minimize window)$/.test(input)) {
    return snap("minimize", "Minimize Active Window");
  }
  if (/^(center window|snap center)$/.test(input)) {
    return snap("center", "Center Active Window");
  }

  const launchMatch = input.match(/^(?:open|launch|start)\s+(notepad|calculator|calc|chrome|edge|explorer|cmd|powershell|vscode|code|outlook)$/);
  if (launchMatch) {
    const appToken = launchMatch[1];
    const targetMap: Record<string, string> = {
      notepad: "notepad",
      calculator: "calc",
      calc: "calc",
      chrome: "chrome",
      edge: "msedge",
      explorer: "explorer",
      cmd: "cmd",
      powershell: "powershell",
      vscode: "code",
      code: "code",
      outlook: "outlook",
    };
    const exe = targetMap[appToken] || appToken;
    return {
      label: `Launch ${appToken}`,
      run: async () => {
        if (!bridge) {
          return { ok: false, message: `Launching ${appToken} requires the Windows desktop app.` };
        }
        const res = await bridge.executeDesktopAction({
          actionType: "launch",
          textOrKeys: exe,
        });
        return { ok: res.ok, message: res.message };
      },
    };
  }

  return null;
}

export const OFFLINE_COMMAND_EXAMPLES = [
  "mute",
  "volume up",
  "volume down",
  "play pause",
  "lock pc",
  "screenshot",
  "snap left",
  "snap right",
  "maximize",
  "open task manager",
  "open settings",
  "open notepad",
  "open calculator",
  "open chrome",
];
