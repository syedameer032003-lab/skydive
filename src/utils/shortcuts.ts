import type { ShortcutBinding, WorkflowProfile } from "../types/skydive";

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  {
    id: "toggleOverlay",
    label: "Show / Hide Overlay",
    description: "Toggle visibility of the always-on-top Skydive control panel.",
    combo: "Ctrl+Shift+Space",
    defaultCombo: "Ctrl+Shift+Space",
    category: "Overlay",
  },
  {
    id: "toggleVoice",
    label: "Toggle Voice Stream",
    description: "Start or stop live bidirectional microphone streaming.",
    combo: "Ctrl+Shift+V",
    defaultCombo: "Ctrl+Shift+V",
    category: "Capture",
  },
  {
    id: "toggleScreenShare",
    label: "Toggle Screen Share",
    description: "Start or stop sharing your active Windows monitor or window.",
    combo: "Ctrl+Shift+S",
    defaultCombo: "Ctrl+Shift+S",
    category: "Capture",
  },
  {
    id: "snipRegion",
    label: "Snip Screen Region",
    description: "Draw a selection box on the shared screen to inspect a focused area.",
    combo: "Ctrl+Shift+X",
    defaultCombo: "Ctrl+Shift+X",
    category: "Capture",
  },
  {
    id: "captureAndAsk",
    label: "Analyze Current Screen",
    description: "Snap the current screen frame and run instant visual inspection.",
    combo: "Ctrl+Shift+A",
    defaultCombo: "Ctrl+Shift+A",
    category: "Capture",
  },
  {
    id: "toggleCompactMode",
    label: "Compact / Expanded Dock",
    description: "Collapse the overlay into a slim multitasking bar or expand it.",
    combo: "Ctrl+Shift+M",
    defaultCombo: "Ctrl+Shift+M",
    category: "Overlay",
  },
  {
    id: "toggleClickThrough",
    label: "Lock Click-Through",
    description: "Let mouse clicks pass straight through the overlay to apps underneath.",
    combo: "Ctrl+Shift+L",
    defaultCombo: "Ctrl+Shift+L",
    category: "Transparency",
  },
  {
    id: "opacityUp",
    label: "Increase Opacity (+10%)",
    description: "Make the floating overlay window more opaque.",
    combo: "Ctrl+Alt+Up",
    defaultCombo: "Ctrl+Alt+Up",
    category: "Transparency",
  },
  {
    id: "opacityDown",
    label: "Decrease Opacity (-10%)",
    description: "Make the floating overlay window more transparent.",
    combo: "Ctrl+Alt+Down",
    defaultCombo: "Ctrl+Alt+Down",
    category: "Transparency",
  },
];

export const WORKFLOW_PROFILES: WorkflowProfile[] = [
  {
    id: "general",
    name: "General",
    description: "Balanced desktop assistant for everyday browsing and multitasking.",
    suggestedOpacity: 0.86,
    systemInstruction:
      "You are Skydive, a sharp Windows desktop assistant running in a floating overlay. Keep responses brief, direct, and grounded in the shared screen context.",
    quickPrompts: [
      "Summarize what is on my screen",
      "What should I do next here?",
    ],
  },
  {
    id: "coding",
    name: "Code & Debug",
    description: "Focused on stack traces, terminal logs, IDE diffs, and architecture.",
    suggestedOpacity: 0.8,
    systemInstruction:
      "You are Skydive in Code & Debug mode. Read stack traces, IDE buffers, and terminal output carefully. Give exact fixes, root causes, and concise command snippets.",
    quickPrompts: [
      "Explain this error and fix it",
      "Review the visible code for bugs",
    ],
  },
  {
    id: "data",
    name: "Sheets & Data",
    description: "Optimized for Excel formulas, tables, charts, and numeric verification.",
    suggestedOpacity: 0.72,
    systemInstruction:
      "You are Skydive in Sheets & Data mode. Help with Excel/spreadsheet formulas, anomaly spotting, and table comparisons accurately and concisely.",
    quickPrompts: [
      "Write the Excel formula for this",
      "Spot outliers in this table",
    ],
  },
  {
    id: "writing",
    name: "Writing & Docs",
    description: "Crisp editing, email drafting, and document review over open apps.",
    suggestedOpacity: 0.9,
    systemInstruction:
      "You are Skydive in Writing & Docs mode. Improve clarity, tighten prose, and draft concise replies matching the document on screen.",
    quickPrompts: [
      "Tighten and proofread this draft",
      "Draft a concise reply",
    ],
  },
];

const IGNORED_KEYS = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "OS",
  "CapsLock",
  "NumLock",
  "ScrollLock",
]);

function normalizeKeyName(key: string, code?: string): string {
  if (key === " " || code === "Space") return "Space";
  if (key === "ArrowUp") return "Up";
  if (key === "ArrowDown") return "Down";
  if (key === "ArrowLeft") return "Left";
  if (key === "ArrowRight") return "Right";
  if (key === "Escape") return "Esc";
  if (code) {
    if (code.startsWith("Key") && code.length === 4) {
      return code.slice(3).toUpperCase();
    }
    if (code.startsWith("Digit") && code.length === 6) {
      return code.slice(5);
    }
  }
  if (key.length === 1) return key.toUpperCase();
  return key;
}

export function formatKeyboardEventCombo(e: KeyboardEvent): string | null {
  if (IGNORED_KEYS.has(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  const mainKey = normalizeKeyName(e.key, e.code);
  if (parts.length === 0 && !/^F\d{1,2}$/.test(mainKey)) {
    return null;
  }

  parts.push(mainKey);
  return parts.join("+");
}

export function matchesShortcutCombo(e: KeyboardEvent, combo: string): boolean {
  if (!combo) return false;
  const parts = combo.split("+").map((p) => p.trim().toLowerCase());
  const wantCtrl = parts.includes("ctrl") || parts.includes("control");
  const wantAlt = parts.includes("alt");
  const wantShift = parts.includes("shift");
  const targetKey = parts.find(
    (p) => p !== "ctrl" && p !== "control" && p !== "alt" && p !== "shift"
  );
  if (!targetKey) return false;

  const hasCtrl = e.ctrlKey || e.metaKey;
  if (hasCtrl !== wantCtrl) return false;
  if (e.altKey !== wantAlt) return false;
  if (e.shiftKey !== wantShift) return false;

  return normalizeKeyName(e.key, e.code).toLowerCase() === targetKey;
}
