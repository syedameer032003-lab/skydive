export type PlaybookActionKind = "hotkey" | "offline" | "prompt";

export interface AppPlaybookAction {
  id: string;
  label: string;
  description: string;
  kind: PlaybookActionKind;
  value: string;
  /** Optional safe-hint for hotkey display */
  combo?: string;
}

export interface AppPlaybook {
  id: string;
  appName: string;
  /** Lowercase substrings matched against processName or window title */
  matchers: string[];
  accent: "emerald" | "cyan" | "amber" | "violet";
  actions: AppPlaybookAction[];
}

export const APP_PLAYBOOKS: AppPlaybook[] = [
  {
    id: "browser",
    appName: "Browser",
    matchers: ["chrome", "msedge", "edge", "firefox", "brave", "arc", "opera"],
    accent: "cyan",
    actions: [
      {
        id: "browser-reopen",
        label: "Reopen Tab",
        description: "Reopen the most recently closed browser tab",
        kind: "hotkey",
        value: "ctrl+shift+t",
        combo: "Ctrl+Shift+T",
      },
      {
        id: "browser-summarize",
        label: "Summarize Page",
        description: "Read and summarize the active webpage on screen",
        kind: "prompt",
        value: "Summarize the key points on this active browser page concisely.",
      },
      {
        id: "browser-find",
        label: "Find",
        description: "Open find-in-page bar",
        kind: "hotkey",
        value: "ctrl+f",
        combo: "Ctrl+F",
      },
      {
        id: "browser-snap-left",
        label: "Snap Left",
        description: "Snap browser window to left half of screen",
        kind: "offline",
        value: "snap left",
      },
    ],
  },
  {
    id: "vscode",
    appName: "Code Editor",
    matchers: ["code", "visual studio code", "cursor", "windsurf", "devenv", "webstorm", "intellij"],
    accent: "emerald",
    actions: [
      {
        id: "code-palette",
        label: "Cmd Palette",
        description: "Open editor command palette",
        kind: "hotkey",
        value: "ctrl+shift+p",
        combo: "Ctrl+Shift+P",
      },
      {
        id: "code-review",
        label: "Review Code",
        description: "Inspect visible code for bugs or improvements",
        kind: "prompt",
        value: "Review the code visible on my screen for bugs, edge cases, and quick fixes.",
      },
      {
        id: "code-terminal",
        label: "Terminal",
        description: "Toggle integrated terminal",
        kind: "hotkey",
        value: "ctrl+`",
        combo: "Ctrl+`",
      },
      {
        id: "code-quick-open",
        label: "Quick Open",
        description: "Jump to a file by name",
        kind: "hotkey",
        value: "ctrl+p",
        combo: "Ctrl+P",
      },
    ],
  },
  {
    id: "excel",
    appName: "Excel",
    matchers: ["excel", "libreoffice calc", "sheets"],
    accent: "emerald",
    actions: [
      {
        id: "excel-analyze",
        label: "Analyze Sheet",
        description: "Summarize trends and totals from the active spreadsheet",
        kind: "prompt",
        value: "Analyze the visible Excel spreadsheet and highlight key totals, outliers, and next steps.",
      },
      {
        id: "excel-filter",
        label: "Filter",
        description: "Toggle auto-filter on selected range",
        kind: "hotkey",
        value: "ctrl+shift+l",
        combo: "Ctrl+Shift+L",
      },
      {
        id: "excel-formula",
        label: "Suggest Formula",
        description: "Ask for a formula based on the current sheet layout",
        kind: "prompt",
        value: "Suggest the best Excel formula for what I am looking at right now.",
      },
      {
        id: "excel-autosum",
        label: "AutoSum",
        description: "Insert SUM formula for adjacent cells",
        kind: "hotkey",
        value: "alt+=",
        combo: "Alt+=",
      },
    ],
  },
  {
    id: "word",
    appName: "Word",
    matchers: ["winword", "microsoft word", "wordpad", "google docs"],
    accent: "cyan",
    actions: [
      {
        id: "word-polish",
        label: "Polish Draft",
        description: "Tighten grammar and clarity for the visible text",
        kind: "prompt",
        value: "Read the visible document text and give me a cleaner, more concise rewrite.",
      },
      {
        id: "word-summarize",
        label: "Key Takeaways",
        description: "Extract bullet-point summary from the document",
        kind: "prompt",
        value: "Extract the top 5 takeaways from the document on screen.",
      },
      {
        id: "word-find",
        label: "Find",
        description: "Open document search panel",
        kind: "hotkey",
        value: "ctrl+f",
        combo: "Ctrl+F",
      },
      {
        id: "word-save",
        label: "Save",
        description: "Save the active document",
        kind: "hotkey",
        value: "ctrl+s",
        combo: "Ctrl+S",
      },
    ],
  },
  {
    id: "powerpoint",
    appName: "PowerPoint",
    matchers: ["powerpnt", "powerpoint"],
    accent: "amber",
    actions: [
      {
        id: "ppt-critique",
        label: "Critique Slide",
        description: "Review layout, clarity, and copy on the active slide",
        kind: "prompt",
        value: "Critique the active PowerPoint slide for clarity, visual balance, and tighter wording.",
      },
      {
        id: "ppt-notes",
        label: "Speaker Notes",
        description: "Draft concise speaker notes for this slide",
        kind: "prompt",
        value: "Write concise 30-second speaker notes for the slide visible on my screen.",
      },
      {
        id: "ppt-new-slide",
        label: "New Slide",
        description: "Insert a new slide",
        kind: "hotkey",
        value: "ctrl+m",
        combo: "Ctrl+M",
      },
      {
        id: "ppt-present",
        label: "Present",
        description: "Start slideshow from current slide",
        kind: "hotkey",
        value: "shift+f5",
        combo: "Shift+F5",
      },
    ],
  },
  {
    id: "outlook",
    appName: "Outlook / Mail",
    matchers: ["outlook", "olk", "thunderbird", "gmail", "mail"],
    accent: "cyan",
    actions: [
      {
        id: "mail-reply",
        label: "Draft Reply",
        description: "Draft a concise, polite reply to the open email",
        kind: "prompt",
        value: "Draft a short, polite, clear reply to the email currently visible on screen.",
      },
      {
        id: "mail-summarize",
        label: "Summarize",
        description: "Summarize the active email thread and action items",
        kind: "prompt",
        value: "Summarize this email thread and list every action item or deadline.",
      },
      {
        id: "mail-new",
        label: "New Email",
        description: "Open a new email composer",
        kind: "hotkey",
        value: "ctrl+n",
        combo: "Ctrl+N",
      },
      {
        id: "mail-search",
        label: "Search",
        description: "Focus inbox search bar",
        kind: "hotkey",
        value: "ctrl+e",
        combo: "Ctrl+E",
      },
    ],
  },
  {
    id: "chat",
    appName: "Meetings & Chat",
    matchers: ["teams", "ms-teams", "slack", "discord", "zoom", "whatsapp", "telegram"],
    accent: "violet",
    actions: [
      {
        id: "chat-mute",
        label: "Mute Audio",
        description: "Toggle system volume mute",
        kind: "offline",
        value: "mute",
      },
      {
        id: "chat-recap",
        label: "Recap Thread",
        description: "Summarize visible messages and open questions",
        kind: "prompt",
        value: "Summarize the visible chat messages and list any decisions or questions directed at me.",
      },
      {
        id: "chat-reply",
        label: "Quick Reply",
        description: "Suggest a concise response to the latest message",
        kind: "prompt",
        value: "Suggest a crisp, friendly reply to the last visible message.",
      },
      {
        id: "chat-search",
        label: "Jump / Search",
        description: "Open quick switcher or search",
        kind: "hotkey",
        value: "ctrl+k",
        combo: "Ctrl+K",
      },
    ],
  },
  {
    id: "spotify",
    appName: "Spotify / Media",
    matchers: ["spotify", "vlc", "music", "media player"],
    accent: "emerald",
    actions: [
      {
        id: "media-play",
        label: "Play / Pause",
        description: "Toggle media playback",
        kind: "offline",
        value: "play pause",
      },
      {
        id: "media-next",
        label: "Next Track",
        description: "Skip to the next track",
        kind: "offline",
        value: "next track",
      },
      {
        id: "media-prev",
        label: "Prev Track",
        description: "Go to previous track",
        kind: "offline",
        value: "previous track",
      },
      {
        id: "media-mute",
        label: "Mute",
        description: "Toggle system audio mute",
        kind: "offline",
        value: "mute",
      },
    ],
  },
  {
    id: "terminal",
    appName: "Terminal",
    matchers: ["windowsterminal", "powershell", "pwsh", "cmd", "mintty", "bash"],
    accent: "emerald",
    actions: [
      {
        id: "term-explain",
        label: "Explain Output",
        description: "Diagnose the latest error or output visible in terminal",
        kind: "prompt",
        value: "Read the terminal output on my screen, explain any error clearly, and give the exact fix command.",
      },
      {
        id: "term-snap-right",
        label: "Snap Right",
        description: "Snap terminal window to right half",
        kind: "offline",
        value: "snap right",
      },
      {
        id: "term-clear",
        label: "Clear View",
        description: "Clear terminal scrollback/prompt line",
        kind: "hotkey",
        value: "ctrl+l",
        combo: "Ctrl+L",
      },
      {
        id: "term-copy",
        label: "Copy Selection",
        description: "Copy selected text to clipboard",
        kind: "hotkey",
        value: "ctrl+shift+c",
        combo: "Ctrl+Shift+C",
      },
    ],
  },
  {
    id: "explorer",
    appName: "File Explorer",
    matchers: ["explorer", "file explorer"],
    accent: "amber",
    actions: [
      {
        id: "exp-new-folder",
        label: "New Folder",
        description: "Create a new folder in the current view",
        kind: "hotkey",
        value: "ctrl+shift+n",
        combo: "Ctrl+Shift+N",
      },
      {
        id: "exp-organize",
        label: "Organize Plan",
        description: "Suggest how to clean up and organize the visible folder",
        kind: "prompt",
        value: "Look at the open File Explorer folder and suggest a clean folder structure without deleting anything.",
      },
      {
        id: "exp-address",
        label: "Path Bar",
        description: "Focus the Explorer address bar",
        kind: "hotkey",
        value: "alt+d",
        combo: "Alt+D",
      },
      {
        id: "exp-refresh",
        label: "Refresh",
        description: "Refresh current directory listing",
        kind: "hotkey",
        value: "f5",
        combo: "F5",
      },
    ],
  },
  {
    id: "figma",
    appName: "Figma",
    matchers: ["figma"],
    accent: "violet",
    actions: [
      {
        id: "figma-quick",
        label: "Quick Actions",
        description: "Open Figma Quick Actions search",
        kind: "hotkey",
        value: "ctrl+/",
        combo: "Ctrl+/",
      },
      {
        id: "figma-critique",
        label: "Critique UI",
        description: "Review spacing, hierarchy, and contrast on screen",
        kind: "prompt",
        value: "Critique the visible Figma design for spacing, contrast, typography hierarchy, and UX clarity.",
      },
      {
        id: "figma-autolayout",
        label: "Auto Layout",
        description: "Wrap selection in Auto Layout",
        kind: "hotkey",
        value: "shift+a",
        combo: "Shift+A",
      },
      {
        id: "figma-frame",
        label: "Frame Tool",
        description: "Switch to Frame tool",
        kind: "hotkey",
        value: "f",
        combo: "F",
      },
    ],
  },
  {
    id: "photoshop",
    appName: "Photoshop",
    matchers: ["photoshop", "adobe photoshop"],
    accent: "cyan",
    actions: [
      {
        id: "ps-layers",
        label: "Layers",
        description: "Toggle Layers panel",
        kind: "hotkey",
        value: "f7",
        combo: "F7",
      },
      {
        id: "ps-critique",
        label: "Edit Tips",
        description: "Suggest color/composition edits for the open image",
        kind: "prompt",
        value: "Look at my Photoshop canvas and suggest practical lighting, contrast, and cleanup steps.",
      },
      {
        id: "ps-transform",
        label: "Free Transform",
        description: "Open Free Transform on active layer",
        kind: "hotkey",
        value: "ctrl+t",
        combo: "Ctrl+T",
      },
      {
        id: "ps-fit",
        label: "Fit Canvas",
        description: "Fit image to screen",
        kind: "hotkey",
        value: "ctrl+0",
        combo: "Ctrl+0",
      },
    ],
  },
  {
    id: "illustrator",
    appName: "Illustrator",
    matchers: ["illustrator", "adobe illustrator"],
    accent: "amber",
    actions: [
      {
        id: "ai-pen",
        label: "Pen Tool",
        description: "Activate vector Pen tool",
        kind: "hotkey",
        value: "p",
        combo: "P",
      },
      {
        id: "ai-outline",
        label: "Outline View",
        description: "Toggle vector outline wireframe mode",
        kind: "hotkey",
        value: "ctrl+y",
        combo: "Ctrl+Y",
      },
      {
        id: "ai-group",
        label: "Group",
        description: "Group selected vector shapes",
        kind: "hotkey",
        value: "ctrl+g",
        combo: "Ctrl+G",
      },
      {
        id: "ai-review",
        label: "Review Logo",
        description: "Review alignment and balance on the artboard",
        kind: "prompt",
        value: "Review the vector artwork on my Illustrator artboard for balance, alignment, and polish.",
      },
    ],
  },
  {
    id: "premiere",
    appName: "Premiere / Video",
    matchers: ["adobe premiere", "premiere", "davinci", "resolve", "capcut"],
    accent: "violet",
    actions: [
      {
        id: "vid-play",
        label: "Play / Pause",
        description: "Toggle timeline playback",
        kind: "hotkey",
        value: "space",
        combo: "Space",
      },
      {
        id: "vid-razor",
        label: "Cut / Razor",
        description: "Add edit cut at playhead",
        kind: "hotkey",
        value: "ctrl+k",
        combo: "Ctrl+K",
      },
      {
        id: "vid-fit",
        label: "Fit Timeline",
        description: "Zoom timeline to fit full sequence",
        kind: "hotkey",
        value: "\\",
        combo: "\\",
      },
      {
        id: "vid-notes",
        label: "Pacing Tips",
        description: "Suggest cuts or pacing improvements",
        kind: "prompt",
        value: "Inspect my visible video timeline and suggest tighter pacing or audio cleanup steps.",
      },
    ],
  },
];

export const GENERAL_PLAYBOOK: AppPlaybook = {
  id: "general",
  appName: "Desktop",
  matchers: [],
  accent: "emerald",
  actions: [
    {
      id: "gen-screenshot",
      label: "Screenshot",
      description: "Save a full screenshot to Desktop",
      kind: "offline",
      value: "screenshot",
    },
    {
      id: "gen-snap-left",
      label: "Snap Left",
      description: "Snap active window left",
      kind: "offline",
      value: "snap left",
    },
    {
      id: "gen-maximize",
      label: "Maximize",
      description: "Maximize active window",
      kind: "offline",
      value: "maximize",
    },
    {
      id: "gen-mute",
      label: "Mute",
      description: "Toggle system volume mute",
      kind: "offline",
      value: "mute",
    },
  ],
};

function matchesToken(text: string, token: string): boolean {
  if (!text || !token) return false;
  if (token.length <= 4 && /^[a-z]+$/.test(token)) {
    const re = new RegExp(`(^|[^a-z0-9])${token}([^a-z0-9]|$)`, "i");
    return re.test(text);
  }
  return text.includes(token);
}

export function matchPlaybookForApp(
  processName?: string | null,
  windowTitle?: string | null
): AppPlaybook {
  const proc = String(processName || "").trim().toLowerCase().replace(/\.exe$/i, "");
  const title = String(windowTitle || "").trim().toLowerCase();
  if (!proc && !title) return GENERAL_PLAYBOOK;

  // Always prefer exact/substring processName match across all playbooks first
  if (proc) {
    for (const pb of APP_PLAYBOOKS) {
      if (pb.matchers.some((m) => proc === m || matchesToken(proc, m))) {
        return pb;
      }
    }
  }
  // Fall back to window title matching using word boundaries for short tokens
  if (title) {
    for (const pb of APP_PLAYBOOKS) {
      if (pb.matchers.some((m) => matchesToken(title, m))) {
        return pb;
      }
    }
  }
  return GENERAL_PLAYBOOK;
}

const RISKY_HOTKEY_PATTERNS = [
  /^alt\+f4$/i,
  /^ctrl\+w$/i,
  /^ctrl\+shift\+w$/i,
  /^shift\+del(ete)?$/i,
  /^ctrl\+shift\+del(ete)?$/i,
  /^ctrl\+alt\+del(ete)?$/i,
  /^win\+l$/i,
  /^win\+r$/i,
  /^win\+x$/i,
  /^del(ete)?$/i,
];

/**
 * Classifies whether a desktop input action is risky enough to require user
 * confirmation under "Auto-run safe actions, prompt only risky" mode.
 */
export function isRiskyInputHotkey(textOrKeys?: string): boolean {
  const raw = String(textOrKeys || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!raw) return false;
  return RISKY_HOTKEY_PATTERNS.some((re) => re.test(raw));
}
