const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

/**
 * Universal Windows App Catalog & Smart Launcher.
 * Resolves friendly names/aliases, Registry App Paths, well-known install directories,
 * Start Menu / Microsoft Store (UWP shell:AppsFolder) apps, and URI schemes so
 * launching or focusing any desktop app works smoothly without duplicate windows.
 */
const APP_CATALOG = [
  // Browsers
  {
    id: "chrome",
    name: "Google Chrome",
    category: "Browsers",
    aliases: ["chrome", "google chrome", "browser"],
    exes: ["chrome.exe"],
    paths: [
      "%PROGRAMFILES%\\Google\\Chrome\\Application\\chrome.exe",
      "%PROGRAMFILES(X86)%\\Google\\Chrome\\Application\\chrome.exe",
      "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe",
    ],
    processNames: ["chrome"],
    windowTitleHint: "Chrome",
  },
  {
    id: "edge",
    name: "Microsoft Edge",
    category: "Browsers",
    aliases: ["edge", "msedge", "microsoft edge"],
    exes: ["msedge.exe"],
    paths: [
      "%PROGRAMFILES(X86)%\\Microsoft\\Edge\\Application\\msedge.exe",
      "%PROGRAMFILES%\\Microsoft\\Edge\\Application\\msedge.exe",
    ],
    uri: "microsoft-edge:",
    processNames: ["msedge"],
    windowTitleHint: "Edge",
  },
  {
    id: "firefox",
    name: "Mozilla Firefox",
    category: "Browsers",
    aliases: ["firefox", "mozilla", "ff"],
    exes: ["firefox.exe"],
    paths: [
      "%PROGRAMFILES%\\Mozilla Firefox\\firefox.exe",
      "%PROGRAMFILES(X86)%\\Mozilla Firefox\\firefox.exe",
    ],
    processNames: ["firefox"],
    windowTitleHint: "Firefox",
  },
  {
    id: "brave",
    name: "Brave Browser",
    category: "Browsers",
    aliases: ["brave", "brave browser"],
    exes: ["brave.exe"],
    paths: [
      "%PROGRAMFILES%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "%LOCALAPPDATA%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    ],
    processNames: ["brave"],
    windowTitleHint: "Brave",
  },

  // Productivity & Office
  {
    id: "word",
    name: "Microsoft Word",
    category: "Productivity",
    aliases: ["word", "winword", "microsoft word", "ms word"],
    exes: ["winword.exe"],
    paths: [
      "%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\WINWORD.EXE",
      "%PROGRAMFILES(X86)%\\Microsoft Office\\root\\Office16\\WINWORD.EXE",
    ],
    processNames: ["winword"],
    windowTitleHint: "Word",
  },
  {
    id: "excel",
    name: "Microsoft Excel",
    category: "Productivity",
    aliases: ["excel", "microsoft excel", "ms excel", "spreadsheet"],
    exes: ["excel.exe"],
    paths: [
      "%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\EXCEL.EXE",
      "%PROGRAMFILES(X86)%\\Microsoft Office\\root\\Office16\\EXCEL.EXE",
    ],
    processNames: ["excel"],
    windowTitleHint: "Excel",
  },
  {
    id: "powerpoint",
    name: "Microsoft PowerPoint",
    category: "Productivity",
    aliases: ["powerpoint", "ppt", "powerpnt", "microsoft powerpoint", "slides"],
    exes: ["powerpnt.exe"],
    paths: [
      "%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\POWERPNT.EXE",
      "%PROGRAMFILES(X86)%\\Microsoft Office\\root\\Office16\\POWERPNT.EXE",
    ],
    processNames: ["powerpnt"],
    windowTitleHint: "PowerPoint",
  },
  {
    id: "outlook",
    name: "Microsoft Outlook",
    category: "Productivity",
    aliases: ["outlook", "email", "mail", "microsoft outlook"],
    exes: ["outlook.exe", "olk.exe"],
    paths: [
      "%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE",
      "%PROGRAMFILES(X86)%\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE",
    ],
    uri: "outlookmail:",
    processNames: ["outlook", "olk"],
    windowTitleHint: "Outlook",
  },
  {
    id: "onenote",
    name: "OneNote",
    category: "Productivity",
    aliases: ["onenote", "notes"],
    exes: ["onenote.exe"],
    paths: ["%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\ONENOTE.EXE"],
    uri: "onenote:",
    processNames: ["onenote"],
    windowTitleHint: "OneNote",
  },
  {
    id: "notion",
    name: "Notion",
    category: "Productivity",
    aliases: ["notion"],
    exes: ["Notion.exe"],
    paths: ["%LOCALAPPDATA%\\Programs\\Notion\\Notion.exe"],
    uri: "notion:",
    processNames: ["Notion"],
    windowTitleHint: "Notion",
  },
  {
    id: "obsidian",
    name: "Obsidian",
    category: "Productivity",
    aliases: ["obsidian"],
    exes: ["Obsidian.exe"],
    paths: [
      "%LOCALAPPDATA%\\Obsidian\\Obsidian.exe",
      "%LOCALAPPDATA%\\Programs\\Obsidian\\Obsidian.exe",
    ],
    uri: "obsidian:",
    processNames: ["Obsidian"],
    windowTitleHint: "Obsidian",
  },
  {
    id: "notepad",
    name: "Notepad",
    category: "Productivity",
    aliases: ["notepad", "text editor"],
    exes: ["notepad.exe"],
    paths: ["%WINDIR%\\System32\\notepad.exe"],
    processNames: ["notepad"],
    windowTitleHint: "Notepad",
  },
  {
    id: "calculator",
    name: "Calculator",
    category: "Productivity",
    aliases: ["calculator", "calc"],
    exes: ["calc.exe"],
    uri: "calculator:",
    processNames: ["CalculatorApp", "calc"],
    windowTitleHint: "Calculator",
  },

  // Dev & Terminal
  {
    id: "vscode",
    name: "Visual Studio Code",
    category: "Dev",
    aliases: ["vscode", "vs code", "code", "visual studio code"],
    exes: ["code.cmd", "Code.exe"],
    paths: [
      "%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe",
      "%PROGRAMFILES%\\Microsoft VS Code\\Code.exe",
    ],
    uri: "vscode:",
    processNames: ["Code"],
    windowTitleHint: "Visual Studio Code",
  },
  {
    id: "cursor",
    name: "Cursor",
    category: "Dev",
    aliases: ["cursor", "cursor ide"],
    exes: ["Cursor.exe"],
    paths: ["%LOCALAPPDATA%\\Programs\\cursor\\Cursor.exe"],
    uri: "cursor:",
    processNames: ["Cursor"],
    windowTitleHint: "Cursor",
  },
  {
    id: "terminal",
    name: "Windows Terminal",
    category: "Dev",
    aliases: ["terminal", "wt", "windows terminal"],
    exes: ["wt.exe"],
    uri: "wt:",
    processNames: ["WindowsTerminal"],
    windowTitleHint: "Terminal",
  },
  {
    id: "powershell",
    name: "PowerShell",
    category: "Dev",
    aliases: ["powershell", "pwsh", "ps"],
    exes: ["pwsh.exe", "powershell.exe"],
    processNames: ["pwsh", "powershell"],
    windowTitleHint: "PowerShell",
  },
  {
    id: "cmd",
    name: "Command Prompt",
    category: "Dev",
    aliases: ["cmd", "command prompt"],
    exes: ["cmd.exe"],
    processNames: ["cmd"],
    windowTitleHint: "Command Prompt",
  },
  {
    id: "gitbash",
    name: "Git Bash",
    category: "Dev",
    aliases: ["git bash", "gitbash", "bash"],
    exes: ["git-bash.exe"],
    paths: [
      "%PROGRAMFILES%\\Git\\git-bash.exe",
      "%LOCALAPPDATA%\\Programs\\Git\\git-bash.exe",
    ],
    processNames: ["mintty"],
    windowTitleHint: "MINGW",
  },
  {
    id: "postman",
    name: "Postman",
    category: "Dev",
    aliases: ["postman"],
    exes: ["Postman.exe"],
    paths: ["%LOCALAPPDATA%\\Postman\\Postman.exe"],
    processNames: ["Postman"],
    windowTitleHint: "Postman",
  },
  {
    id: "docker",
    name: "Docker Desktop",
    category: "Dev",
    aliases: ["docker", "docker desktop"],
    exes: ["Docker Desktop.exe"],
    paths: ["%PROGRAMFILES%\\Docker\\Docker\\Docker Desktop.exe"],
    processNames: ["Docker Desktop"],
    windowTitleHint: "Docker Desktop",
  },

  // Communication
  {
    id: "teams",
    name: "Microsoft Teams",
    category: "Communication",
    aliases: ["teams", "ms teams", "microsoft teams"],
    exes: ["ms-teams.exe", "Teams.exe"],
    paths: ["%LOCALAPPDATA%\\Microsoft\\Teams\\current\\Teams.exe"],
    uri: "msteams:",
    processNames: ["ms-teams", "Teams"],
    windowTitleHint: "Teams",
  },
  {
    id: "slack",
    name: "Slack",
    category: "Communication",
    aliases: ["slack"],
    exes: ["slack.exe"],
    paths: ["%LOCALAPPDATA%\\slack\\slack.exe"],
    uri: "slack:",
    processNames: ["slack"],
    windowTitleHint: "Slack",
  },
  {
    id: "discord",
    name: "Discord",
    category: "Communication",
    aliases: ["discord"],
    exes: ["Discord.exe"],
    paths: ["%LOCALAPPDATA%\\Discord\\Update.exe"],
    uri: "discord:",
    processNames: ["Discord"],
    windowTitleHint: "Discord",
  },
  {
    id: "zoom",
    name: "Zoom",
    category: "Communication",
    aliases: ["zoom", "zoom workplace"],
    exes: ["Zoom.exe"],
    paths: [
      "%APPDATA%\\Zoom\\bin\\Zoom.exe",
      "%PROGRAMFILES%\\Zoom\\bin\\Zoom.exe",
    ],
    uri: "zoommtg:",
    processNames: ["Zoom"],
    windowTitleHint: "Zoom",
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    category: "Communication",
    aliases: ["whatsapp", "wa"],
    exes: ["WhatsApp.exe"],
    uri: "whatsapp:",
    processNames: ["WhatsApp"],
    windowTitleHint: "WhatsApp",
  },
  {
    id: "telegram",
    name: "Telegram",
    category: "Communication",
    aliases: ["telegram", "tg"],
    exes: ["Telegram.exe"],
    paths: ["%APPDATA%\\Telegram Desktop\\Telegram.exe"],
    uri: "tg:",
    processNames: ["Telegram"],
    windowTitleHint: "Telegram",
  },

  // Media & Creative
  {
    id: "spotify",
    name: "Spotify",
    category: "Media",
    aliases: ["spotify", "music"],
    exes: ["Spotify.exe"],
    paths: ["%APPDATA%\\Spotify\\Spotify.exe"],
    uri: "spotify:",
    processNames: ["Spotify"],
    windowTitleHint: "Spotify",
  },
  {
    id: "vlc",
    name: "VLC Media Player",
    category: "Media",
    aliases: ["vlc", "vlc player", "media player"],
    exes: ["vlc.exe"],
    paths: [
      "%PROGRAMFILES%\\VideoLAN\\VLC\\vlc.exe",
      "%PROGRAMFILES(X86)%\\VideoLAN\\VLC\\vlc.exe",
    ],
    processNames: ["vlc"],
    windowTitleHint: "VLC",
  },
  {
    id: "figma",
    name: "Figma",
    category: "Media",
    aliases: ["figma"],
    exes: ["Figma.exe"],
    paths: ["%LOCALAPPDATA%\\Figma\\Figma.exe"],
    uri: "figma:",
    processNames: ["Figma"],
    windowTitleHint: "Figma",
  },
  {
    id: "paint",
    name: "Paint",
    category: "Media",
    aliases: ["paint", "mspaint"],
    exes: ["mspaint.exe"],
    processNames: ["mspaint"],
    windowTitleHint: "Paint",
  },
  {
    id: "obs",
    name: "OBS Studio",
    category: "Media",
    aliases: ["obs", "obs studio"],
    exes: ["obs64.exe"],
    paths: ["%PROGRAMFILES%\\obs-studio\\bin\\64bit\\obs64.exe"],
    processNames: ["obs64"],
    windowTitleHint: "OBS",
  },
  {
    id: "steam",
    name: "Steam",
    category: "Media",
    aliases: ["steam"],
    exes: ["steam.exe"],
    paths: [
      "%PROGRAMFILES(X86)%\\Steam\\steam.exe",
      "%PROGRAMFILES%\\Steam\\steam.exe",
    ],
    uri: "steam:",
    processNames: ["steam"],
    windowTitleHint: "Steam",
  },
  {
    id: "photos",
    name: "Photos",
    category: "Media",
    aliases: ["photos", "gallery"],
    exes: [],
    uri: "ms-photos:",
    processNames: ["Microsoft.Photos"],
    windowTitleHint: "Photos",
  },

  // Windows System
  {
    id: "explorer",
    name: "File Explorer",
    category: "System",
    aliases: ["explorer", "file explorer", "files", "my computer"],
    exes: ["explorer.exe"],
    processNames: ["explorer"],
    windowTitleHint: "File Explorer",
  },
  {
    id: "settings",
    name: "Windows Settings",
    category: "System",
    aliases: ["settings", "windows settings", "system settings"],
    exes: [],
    uri: "ms-settings:",
    processNames: ["SystemSettings"],
    windowTitleHint: "Settings",
  },
  {
    id: "taskmgr",
    name: "Task Manager",
    category: "System",
    aliases: ["taskmgr", "task manager"],
    exes: ["taskmgr.exe"],
    processNames: ["Taskmgr"],
    windowTitleHint: "Task Manager",
  },
  {
    id: "store",
    name: "Microsoft Store",
    category: "System",
    aliases: ["store", "microsoft store", "ms store"],
    exes: [],
    uri: "ms-windows-store:",
    processNames: ["WinStore.App"],
    windowTitleHint: "Microsoft Store",
  },
  {
    id: "snippingtool",
    name: "Snipping Tool",
    category: "System",
    aliases: ["snipping tool", "snip", "screenshot tool"],
    exes: ["SnippingTool.exe"],
    uri: "ms-screenclip:",
    processNames: ["SnippingTool"],
    windowTitleHint: "Snipping Tool",
  },
  {
    id: "devmgmt",
    name: "Device Manager",
    category: "System",
    aliases: ["device manager", "devmgmt"],
    exes: ["devmgmt.msc"],
    processNames: ["mmc"],
    windowTitleHint: "Device Manager",
  },
  {
    id: "controlpanel",
    name: "Control Panel",
    category: "System",
    aliases: ["control panel", "control"],
    exes: ["control.exe"],
    processNames: ["explorer"],
    windowTitleHint: "Control Panel",
  },
];

let installedAppsCache = null;
let installedAppsCachedAt = 0;
const CACHE_TTL_MS = 60_000;

function expandWindowsEnv(p) {
  return String(p || "").replace(/%([^%]+)%/g, (_m, key) => {
    const val = process.env[key] || process.env[key.toUpperCase()];
    return val || `%${key}%`;
  });
}

function resolveAppAlias(rawTarget) {
  const q = String(rawTarget || "").trim().toLowerCase().replace(/\.exe$/i, "");
  if (!q) return null;
  for (const app of APP_CATALOG) {
    if (
      app.id === q ||
      app.name.toLowerCase() === q ||
      app.aliases.some((a) => a === q)
    ) {
      return app;
    }
  }
  for (const app of APP_CATALOG) {
    if (
      app.name.toLowerCase().includes(q) ||
      app.aliases.some((a) => q.length >= 3 && a.includes(q))
    ) {
      return app;
    }
  }
  return null;
}

function runPowerShellJson(script, timeoutMs = 8000) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        const text = String(stdout || "").trim();
        if (!text) {
          resolve({ ok: false, data: null, message: err ? err.message : "No output." });
          return;
        }
        try {
          const parsed = JSON.parse(text);
          resolve({ ok: true, data: parsed, message: "" });
        } catch (parseErr) {
          resolve({ ok: false, data: null, message: parseErr.message });
        }
      }
    );
  });
}

async function listInstalledApps({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (process.platform !== "win32") {
    return {
      ok: true,
      isWindows: false,
      apps: APP_CATALOG.map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
        launchTarget: a.id,
        running: false,
        source: "catalog",
      })),
    };
  }

  let discovered = null;
  if (!forceRefresh && installedAppsCache && now - installedAppsCachedAt < CACHE_TTL_MS) {
    discovered = installedAppsCache;
  } else {
    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$startApps = @(Get-StartApps | Select-Object -First 250 Name, AppID)
$procs = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object ProcessName, MainWindowTitle)
@{ startApps = $startApps; procs = $procs } | ConvertTo-Json -Depth 3 -Compress
`;
    const res = await runPowerShellJson(ps, 10_000);
    if (res.ok && res.data) {
      discovered = res.data;
      installedAppsCache = res.data;
      installedAppsCachedAt = now;
    }
  }

  const startApps = Array.isArray(discovered?.startApps) ? discovered.startApps : [];
  const runningProcs = Array.isArray(discovered?.procs) ? discovered.procs : [];
  const runningNames = new Set(
    runningProcs.map((p) => String(p.ProcessName || "").toLowerCase()).filter(Boolean)
  );
  const runningTitles = runningProcs
    .map((p) => String(p.MainWindowTitle || "").toLowerCase())
    .filter(Boolean);

  const merged = [];
  const seenNames = new Set();

  for (const item of APP_CATALOG) {
    const isRunning =
      item.processNames.some((pn) => runningNames.has(pn.toLowerCase())) ||
      (item.windowTitleHint &&
        runningTitles.some((t) => t.includes(item.windowTitleHint.toLowerCase())));
    const hasPath = (item.paths || []).some((p) => {
      const expanded = expandWindowsEnv(p);
      return !expanded.includes("%") && fs.existsSync(expanded);
    });
    const hasStartEntry = startApps.some((sa) =>
      String(sa.Name || "").toLowerCase().includes(item.name.toLowerCase().split(" ")[0])
    );
    merged.push({
      id: item.id,
      name: item.name,
      category: item.category,
      launchTarget: item.id,
      running: Boolean(isRunning),
      installed: Boolean(hasPath || hasStartEntry || item.uri || isRunning),
      processHint: item.processNames[0] || "",
      source: "catalog",
    });
    seenNames.add(item.name.toLowerCase());
  }

  for (const sa of startApps) {
    const name = String(sa?.Name || "").trim();
    const appId = String(sa?.AppID || "").trim();
    if (!name || !appId || seenNames.has(name.toLowerCase())) continue;
    seenNames.add(name.toLowerCase());
    const nameLower = name.toLowerCase();
    const isRunning =
      runningNames.has(nameLower) ||
      runningTitles.some((t) => t.includes(nameLower));
    merged.push({
      id: `uwp:${appId}`,
      name,
      category: "Installed",
      launchTarget: `shell:AppsFolder\\${appId}`,
      running: Boolean(isRunning),
      installed: true,
      processHint: name,
      source: "startmenu",
    });
  }

  merged.sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    if (a.source !== b.source) return a.source === "catalog" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return { ok: true, isWindows: true, apps: merged };
}

async function smartLaunchApp(rawTarget, options = {}) {
  const target = String(rawTarget || "").trim();
  if (!target || /[\r\n\0]/.test(target)) {
    return { ok: false, message: "Invalid launch target." };
  }

  const {
    args = "",
    focusIfRunning = true,
    forceNew = false,
    shell,
    focusWindowFn,
  } = options;

  // Direct external URLs / URI schemes
  if (/^(https?|mailto|ms-[a-z0-9-]+|microsoft-edge|spotify|discord|slack|msteams|whatsapp|tg|vscode|cursor|notion|obsidian|figma|zoommtg|steam|wt|calculator|onenote|outlookmail):/i.test(target)) {
    if (shell?.openExternal) {
      await shell.openExternal(target);
      return { ok: true, method: "uri", message: `Opened ${target}` };
    }
  }

  // Direct shell:AppsFolder UWP launch
  if (/^shell:AppsFolder\\/i.test(target) && process.platform === "win32") {
    const argB64 = Buffer.from(target, "utf8").toString("base64");
    const ps = `
try {
  $t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${argB64}'))
  Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $t + '"')
  @{ ok = $true; method = 'appsfolder'; message = "Launched $t" } | ConvertTo-Json -Compress
} catch {
  @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;
    const res = await runPowerShellJson(ps, 7000);
    return res.ok && res.data
      ? res.data
      : { ok: false, message: res.message || `Failed to launch ${target}.` };
  }

  const alias = resolveAppAlias(target);

  if (process.platform !== "win32") {
    return {
      ok: true,
      method: "preview",
      message: `Prepared launch for ${alias ? alias.name : target} (native launch runs on Windows).`,
    };
  }

  // Direct existing file or folder path
  if (!args && (target.includes("\\") || target.includes("/")) && fs.existsSync(target) && shell?.openPath) {
    const err = await shell.openPath(target);
    if (!err) {
      return { ok: true, method: "shell.openPath", message: `Opened ${path.basename(target) || target}` };
    }
  }

  // Focus already-running window smoothly when no explicit args or forceNew requested
  if (focusIfRunning && !forceNew && !args && typeof focusWindowFn === "function") {
    const titleHint = alias?.windowTitleHint || target.replace(/\.exe$/i, "");
    try {
      const focusRes = await focusWindowFn(titleHint);
      if (focusRes?.ok) {
        return {
          ok: true,
          method: "focus",
          message: `Switched to running ${alias ? alias.name : target}.`,
        };
      }
    } catch {
      // Fall through to launch
    }
  }

  // Direct known install path check (fast path, skips PowerShell StartApps scan)
  if (alias?.paths) {
    for (const rawPath of alias.paths) {
      const expanded = expandWindowsEnv(rawPath);
      if (!expanded.includes("%") && fs.existsSync(expanded)) {
        const exeB64 = Buffer.from(expanded, "utf8").toString("base64");
        const argsB64 = Buffer.from(String(args || ""), "utf8").toString("base64");
        const ps = `
try {
  $exe = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${exeB64}'))
  $a = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${argsB64}'))
  if ($exe -like '*Discord\\Update.exe' -and -not $a) {
    Start-Process -FilePath $exe -ArgumentList '--processStart','Discord.exe'
  } elseif ($a) {
    Start-Process -FilePath $exe -ArgumentList $a
  } else {
    Start-Process -FilePath $exe
  }
  @{ ok = $true; method = 'known_path'; message = "Launched ${alias.name.replace(/"/g, "'")}." } | ConvertTo-Json -Compress
} catch {
  @{ ok = $false; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;
        const res = await runPowerShellJson(ps, 7000);
        if (res.ok && res.data?.ok) return res.data;
      }
    }
  }

  // Multi-tier PowerShell resolver: PATH -> Registry App Paths -> Start Menu / UWP -> URI -> direct Start-Process
  const candidateExes = Array.from(
    new Set([...(alias?.exes || []), target, /\.exe$/i.test(target) ? target : `${target}.exe`])
  );
  const queryNames = Array.from(new Set([alias?.name || "", target].filter(Boolean)));
  const payload = {
    target,
    displayName: alias?.name || target,
    exes: candidateExes,
    queries: queryNames,
    uri: alias?.uri || "",
    args: String(args || ""),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");

  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payloadB64}'))
$p = $json | ConvertFrom-Json
$label = [string]$p.displayName
$extraArgs = [string]$p.args

# 1. Check PATH via Get-Command
foreach ($exe in @($p.exes)) {
  if (-not $exe) { continue }
  $cmd = Get-Command $exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd -and $cmd.Source) {
    try {
      if ($extraArgs) { Start-Process -FilePath $cmd.Source -ArgumentList $extraArgs }
      else { Start-Process -FilePath $cmd.Source }
      @{ ok = $true; method = 'path'; message = "Launched $label." } | ConvertTo-Json -Compress
      exit 0
    } catch {}
  }
}

# 2. Check Windows Registry App Paths (HKCU + HKLM)
foreach ($exe in @($p.exes)) {
  if (-not $exe) { continue }
  $exeFile = if ($exe -match '\\.(exe|cmd|msc)$') { $exe } else { "$exe.exe" }
  foreach ($hive in @('HKCU:', 'HKLM:')) {
    $regPath = "$hive\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$exeFile"
    if (Test-Path $regPath) {
      $val = (Get-ItemProperty -Path $regPath -ErrorAction SilentlyContinue).'(default)'
      if ($val -and (Test-Path $val)) {
        try {
          if ($extraArgs) { Start-Process -FilePath $val -ArgumentList $extraArgs }
          else { Start-Process -FilePath $val }
          @{ ok = $true; method = 'registry'; message = "Launched $label." } | ConvertTo-Json -Compress
          exit 0
        } catch {}
      }
    }
  }
}

# 3. Check Start Menu / Microsoft Store (UWP) apps via Get-StartApps
$allStart = @(Get-StartApps)
foreach ($q in @($p.queries)) {
  if (-not $q) { continue }
  $match = $allStart | Where-Object { $_.Name -ieq $q } | Select-Object -First 1
  if (-not $match) {
    $match = $allStart | Where-Object { $_.Name -like "*$q*" } | Select-Object -First 1
  }
  if ($match -and $match.AppID) {
    try {
      Start-Process -FilePath 'explorer.exe' -ArgumentList ('"shell:AppsFolder\\' + $match.AppID + '"')
      @{ ok = $true; method = 'startapps'; message = "Launched $($match.Name)." } | ConvertTo-Json -Compress
      exit 0
    } catch {}
  }
}

# 4. Try URI scheme fallback
if ($p.uri) {
  try {
    Start-Process -FilePath ([string]$p.uri)
    @{ ok = $true; method = 'uri'; message = "Opened $label." } | ConvertTo-Json -Compress
    exit 0
  } catch {}
}

# 5. Final fallback: direct Start-Process
try {
  if ($extraArgs) { Start-Process -FilePath ([string]$p.target) -ArgumentList $extraArgs -ErrorAction Stop }
  else { Start-Process -FilePath ([string]$p.target) -ErrorAction Stop }
  @{ ok = $true; method = 'direct'; message = "Launched $label." } | ConvertTo-Json -Compress
} catch {
  @{ ok = $false; message = "Could not find or launch '$label' on this PC." } | ConvertTo-Json -Compress
}
`;

  const res = await runPowerShellJson(ps, 10_000);
  if (res.ok && res.data) return res.data;
  return { ok: false, message: res.message || `Failed to launch ${target}.` };
}

module.exports = {
  APP_CATALOG,
  resolveAppAlias,
  listInstalledApps,
  smartLaunchApp,
};
