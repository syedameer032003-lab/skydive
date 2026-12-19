const { BrowserWindow, screen } = require("electron");

/**
 * Native Windows transparent click-through always-on-top AI cursor overlay window.
 * Renders the user's chosen futuristic reticle (Orbital, Plasma, Beacon, Prism),
 * glowing motion ribbon trail, and click shockwave ripple directly over the real
 * Windows cursor whenever Skydive controls the mouse — without risking OS cursor
 * corruption via SetSystemCursor.
 */

let cursorWin = null;
let cursorWinReady = false;
let pendingCursorEv = null;
let hideTimer = null;
let currentConfig = {
  enabled: true,
  style: "orbital",
  accent: "cyan",
};

const OVERLAY_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100vw; height: 100vh;
    overflow: hidden; background: transparent !important;
    pointer-events: none; user-select: none;
  }
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
  #reticle {
    position: fixed; top: 0; left: 0; pointer-events: none;
    display: flex; align-items: flex-start; gap: 6px;
    opacity: 0; transition: opacity 140ms ease;
    will-change: transform, opacity;
  }
  #tag {
    margin-top: 6px; padding: 2px 7px; border-radius: 4px;
    background: rgba(3, 7, 18, 0.88);
    border: 1px solid rgba(34, 211, 238, 0.55);
    color: #e2f5ff; font: 600 10px/1.3 "Consolas", monospace;
    letter-spacing: 0.08em; white-space: nowrap;
    box-shadow: 0 0 12px rgba(34, 211, 238, 0.28);
  }
  .ripple {
    position: fixed; width: 48px; height: 48px; border-radius: 999px;
    border: 2px solid #22d3ee; pointer-events: none;
    animation: pulse 520ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  @keyframes pulse {
    0% { transform: scale(0.4); opacity: 0.95; }
    100% { transform: scale(2.2); opacity: 0; }
  }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  @keyframes spinRev { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
  .spin { animation: spin 3.2s linear infinite; transform-origin: center; }
  .spin-rev { animation: spinRev 2.3s linear infinite; transform-origin: center; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<div id="reticle">
  <div id="glyph"></div>
  <div id="tag">AI</div>
</div>
<script>
const PALETTES = {
  cyan: { hex: "#22d3ee", rgb: "34,211,238" },
  amber: { hex: "#fbbf24", rgb: "251,191,36" },
  emerald: { hex: "#34d399", rgb: "52,211,153" },
  violet: { hex: "#a78bfa", rgb: "167,139,250" }
};
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const reticle = document.getElementById("reticle");
const glyph = document.getElementById("glyph");
const tag = document.getElementById("tag");
let trail = [];
let rgb = PALETTES.cyan.rgb;
let currentStyle = "";
let currentAccent = "";
let rafId = 0;
let lastFrameTs = 0;
let isActive = false;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

function makeSvgEl(tagName, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tagName);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

function renderGlyph(style, accent) {
  const p = PALETTES[accent] || PALETTES.cyan;
  rgb = p.rgb;
  const col = p.hex;
  tag.style.borderColor = "rgba(" + p.rgb + ",0.6)";
  tag.style.boxShadow = "0 0 12px rgba(" + p.rgb + ",0.35)";
  const svg = makeSvgEl("svg", { width: "56", height: "56", viewBox: "0 0 56 56", fill: "none" });
  svg.style.filter = "drop-shadow(0 0 " + (style === "orbital" || !["plasma", "beacon", "prism"].includes(style) ? "10px" : "9px") + " " + col + ")";
  if (style === "plasma") {
    svg.appendChild(makeSvgEl("path", { d: "M10 8L46 24L30 30L24 46L10 8Z", fill: "rgba(4,12,24,0.8)", stroke: col, "stroke-width": "2.2", "stroke-linejoin": "round" }));
    svg.appendChild(makeSvgEl("circle", { cx: "10", cy: "8", r: "3", fill: "#fff" }));
  } else if (style === "beacon") {
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "21", stroke: col, "stroke-opacity": "0.35", "stroke-width": "1.5" }));
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "14", stroke: col, "stroke-width": "2", "stroke-dasharray": "10 6", class: "spin" }));
    svg.appendChild(makeSvgEl("line", { x1: "28", y1: "3", x2: "28", y2: "12", stroke: col, "stroke-width": "2" }));
    svg.appendChild(makeSvgEl("line", { x1: "28", y1: "44", x2: "28", y2: "53", stroke: col, "stroke-width": "2" }));
    svg.appendChild(makeSvgEl("line", { x1: "3", y1: "28", x2: "12", y2: "28", stroke: col, "stroke-width": "2" }));
    svg.appendChild(makeSvgEl("line", { x1: "44", y1: "28", x2: "53", y2: "28", stroke: col, "stroke-width": "2" }));
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "3", fill: "#fff" }));
  } else if (style === "prism") {
    const g1 = makeSvgEl("g", { class: "spin" });
    g1.appendChild(makeSvgEl("rect", { x: "14", y: "14", width: "28", height: "28", rx: "3", transform: "rotate(45 28 28)", stroke: col, "stroke-width": "1.8", fill: "rgba(4,12,24,0.35)" }));
    const g2 = makeSvgEl("g", { class: "spin-rev" });
    g2.appendChild(makeSvgEl("rect", { x: "19", y: "19", width: "18", height: "18", rx: "2", stroke: "#e0f2fe", "stroke-opacity": "0.85", "stroke-width": "1.4" }));
    svg.appendChild(g1);
    svg.appendChild(g2);
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "3", fill: "#fff" }));
  } else {
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "21", stroke: col, "stroke-width": "1.8", "stroke-dasharray": "18 9 6 9", class: "spin" }));
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "13", stroke: "#e0f2fe", "stroke-opacity": "0.72", "stroke-width": "1.3", "stroke-dasharray": "10 12", class: "spin-rev" }));
    svg.appendChild(makeSvgEl("path", { d: "M28 22L34 28L28 34L22 28Z", fill: col, "fill-opacity": "0.35", stroke: "#fff", "stroke-width": "1.4" }));
    svg.appendChild(makeSvgEl("circle", { cx: "28", cy: "28", r: "2.5", fill: "#fff" }));
  }
  glyph.replaceChildren(svg);
}

function ensureLoop() {
  if (!rafId) {
    lastFrameTs = performance.now();
    rafId = requestAnimationFrame(loop);
  }
}

window.__skydiveCursorUpdate = function(ev) {
  if (!ev || !ev.active) {
    isActive = false;
    reticle.style.opacity = "0";
    return;
  }
  isActive = true;
  const st = ev.style || "orbital";
  const ac = ev.accent || "cyan";
  if (st !== currentStyle || ac !== currentAccent) {
    currentStyle = st;
    currentAccent = ac;
    renderGlyph(st, ac);
  }
  const ox = st === "plasma" ? -10 : -28;
  const oy = st === "plasma" ? -8 : -28;
  reticle.style.opacity = "1";
  reticle.style.transform = "translate3d(" + (ev.x + ox) + "px," + (ev.y + oy) + "px,0)";
  tag.textContent = (ev.action || "AI") + " · " + Math.round(ev.x) + "," + Math.round(ev.y);
  trail.unshift({ x: ev.x, y: ev.y, life: 1 });
  if (trail.length > 26) trail.pop();
  if (ev.clicked) {
    const p = PALETTES[ac] || PALETTES.cyan;
    const r = document.createElement("div");
    r.className = "ripple";
    r.style.left = (ev.x - 24) + "px";
    r.style.top = (ev.y - 24) + "px";
    r.style.borderColor = p.hex;
    r.style.boxShadow = "0 0 16px rgba(" + p.rgb + ",0.7)";
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 540);
  }
  ensureLoop();
};

function loop(now) {
  rafId = 0;
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
  lastFrameTs = now;
  const decay = dt * 2.7; // ~0.37s smooth fade regardless of monitor Hz
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = trail.length - 1; i >= 0; i--) {
    trail[i].life -= decay;
    if (trail[i].life <= 0) trail.splice(i, 1);
  }
  if (trail.length > 1) {
    for (let i = 0; i < trail.length - 1; i++) {
      const a = Math.max(0, Math.min(0.68, trail[i].life * (1 - i / trail.length) * 0.72));
      ctx.beginPath();
      ctx.moveTo(trail[i].x, trail[i].y);
      ctx.lineTo(trail[i + 1].x, trail[i + 1].y);
      ctx.strokeStyle = "rgba(" + rgb + "," + a.toFixed(3) + ")";
      ctx.lineWidth = Math.max(1.2, (1 - i / trail.length) * 5);
      ctx.lineCap = "round";
      ctx.shadowBlur = 12;
      ctx.shadowColor = "rgba(" + rgb + ",0.75)";
      ctx.stroke();
    }
  }
  if (isActive || trail.length > 0) {
    rafId = requestAnimationFrame(loop);
  }
}
</script>
</body>
</html>`;

function setAiCursorConfig(cfg) {
  if (!cfg || typeof cfg !== "object") return false;
  if (typeof cfg.enabled === "boolean") currentConfig.enabled = cfg.enabled;
  if (["orbital", "plasma", "beacon", "prism"].includes(cfg.style)) currentConfig.style = cfg.style;
  if (["cyan", "amber", "emerald", "violet"].includes(cfg.accent)) currentConfig.accent = cfg.accent;
  if (!currentConfig.enabled) hideAiCursor();
  return true;
}

function getAiCursorConfig() {
  return { ...currentConfig };
}

function safeSerializeForScript(obj) {
  return JSON.stringify(obj)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/</g, "\\u003c");
}

function ensureCursorWindow(displayBounds) {
  const b = displayBounds || screen.getPrimaryDisplay().bounds;
  if (cursorWin && !cursorWin.isDestroyed()) {
    cursorWin.setBounds(b);
    return cursorWin;
  }
  cursorWin = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    transparent: true,
    frame: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  cursorWin.setIgnoreMouseEvents(true, { forward: true });
  cursorWin.setAlwaysOnTop(true, "screen-saver");
  cursorWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  cursorWinReady = false;
  pendingCursorEv = null;
  cursorWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`);
  cursorWin.webContents.once("did-finish-load", () => {
    cursorWinReady = true;
    if (pendingCursorEv && cursorWin && !cursorWin.isDestroyed()) {
      const evToFlush = pendingCursorEv;
      pendingCursorEv = null;
      const serialized = safeSerializeForScript(evToFlush);
      cursorWin.webContents
        .executeJavaScript(`window.__skydiveCursorUpdate && window.__skydiveCursorUpdate(${serialized})`, true)
        .catch(() => {});
    }
  });
  cursorWin.on("closed", () => {
    cursorWin = null;
    cursorWinReady = false;
    pendingCursorEv = null;
  });
  return cursorWin;
}

function toDipPoint(payload) {
  if (Number.isFinite(Number(payload.dipX)) && Number.isFinite(Number(payload.dipY))) {
    return { x: Number(payload.dipX), y: Number(payload.dipY) };
  }
  const phys = { x: Math.round(Number(payload.x) || 0), y: Math.round(Number(payload.y) || 0) };
  if (process.platform === "win32" && typeof screen.screenToDipPoint === "function") {
    try {
      return screen.screenToDipPoint(phys);
    } catch {
      return phys;
    }
  }
  return phys;
}

function emitAiCursorEvent(mainWindow, payload) {
  if (!currentConfig.enabled) return;
  const full = {
    active: Boolean(payload.active),
    x: Number(payload.x) || 0,
    y: Number(payload.y) || 0,
    action: String(payload.action || "AI"),
    clicked: Boolean(payload.clicked),
    style: currentConfig.style,
    accent: currentConfig.accent,
  };

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("skydive:ai-cursor-event", full);
  }

  if (!full.active) {
    hideAiCursor();
    return;
  }

  if (process.platform === "win32") {
    try {
      const dipPt = toDipPoint(payload);
      const display = screen.getDisplayNearestPoint({ x: Math.round(dipPt.x), y: Math.round(dipPt.y) }) || screen.getPrimaryDisplay();
      const win = ensureCursorWindow(display.bounds);
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      const localEv = {
        ...full,
        x: dipPt.x - display.bounds.x,
        y: dipPt.y - display.bounds.y,
      };
      if (!win.isVisible()) win.showInactive();
      if (cursorWinReady) {
        const serialized = safeSerializeForScript(localEv);
        win.webContents
          .executeJavaScript(`window.__skydiveCursorUpdate && window.__skydiveCursorUpdate(${serialized})`, true)
          .catch(() => {});
      } else {
        pendingCursorEv = localEv;
      }

      hideTimer = setTimeout(() => {
        hideAiCursor();
      }, 1500);
    } catch {
      // Ignore overlay failures so automation itself never breaks
    }
  }
}

function hideAiCursor() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  pendingCursorEv = null;
  if (cursorWin && !cursorWin.isDestroyed()) {
    if (cursorWinReady) {
      cursorWin.webContents
        .executeJavaScript(`window.__skydiveCursorUpdate && window.__skydiveCursorUpdate({active:false})`, true)
        .catch(() => {});
    }
    cursorWin.hide();
  }
}

function destroyAiCursorWindow() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  pendingCursorEv = null;
  cursorWinReady = false;
  if (cursorWin && !cursorWin.isDestroyed()) {
    try {
      cursorWin.destroy();
    } catch {
      // Ignore
    }
  }
  cursorWin = null;
}

module.exports = {
  setAiCursorConfig,
  getAiCursorConfig,
  emitAiCursorEvent,
  hideAiCursor,
  destroyAiCursorWindow,
};
