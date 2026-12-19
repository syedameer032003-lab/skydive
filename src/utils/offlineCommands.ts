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

  const focusMatch = input.match(/^(?:switch to|focus|bring up|show)\s+([a-z0-9][a-z0-9 ._+&-]{1,48})$/i);
  if (focusMatch) {
    const appQuery = focusMatch[1].replace(/^(?:the|my)\s+/i, "").trim();
    const isConversational =
      !appQuery ||
      /^(?:it|that|this|them|me|up|something|anything)$/i.test(appQuery) ||
      /\b(?:and|then|with|for|to|from|about|into|where|that|which)\b/i.test(appQuery);
    if (!isConversational) {
      return {
        label: `Focus ${appQuery}`,
        run: async () => {
          if (!bridge) {
            return { ok: false, message: `Focusing ${appQuery} requires the Windows desktop app.` };
          }
          const res = await bridge.executeDesktopAction({
            actionType: "focusWindow",
            textOrKeys: appQuery,
          });
          return { ok: res.ok, message: res.message };
        },
      };
    }
  }

  const launchMatch = input.match(/^(?:open|launch|start)\s+([a-z0-9][a-z0-9 ._+&-]{1,48})$/i);
  if (launchMatch) {
    const appQuery = launchMatch[1].replace(/^(?:the|my)\s+/i, "").trim();
    const isConversational =
      !appQuery ||
      /^(?:it|that|this|them|me|up|something|anything|new tab|file|folder)$/i.test(appQuery) ||
      /\b(?:and|then|with|for|to|from|about|into|where|that|which|file|folder|document|email|tab|website)\b/i.test(
        appQuery
      );
    if (!isConversational) {
      return {
        label: `Open ${appQuery}`,
        run: async () => {
          if (!bridge) {
            return { ok: false, message: `Launching ${appQuery} requires the Windows desktop app.` };
          }
          if (typeof bridge.launchApp === "function") {
            const res = await bridge.launchApp({ target: appQuery, focusIfRunning: true });
            return { ok: res.ok, message: res.message };
          }
          const res = await bridge.executeDesktopAction({
            actionType: "launch",
            textOrKeys: appQuery,
          });
          return { ok: res.ok, message: res.message };
        },
      };
    }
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
  "open spotify",
  "open discord",
  "open vscode",
  "open word",
  "switch to chrome",
];
