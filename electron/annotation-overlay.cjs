const { BrowserWindow, screen } = require("electron");

/**
 * Full-desktop transparent click-through always-on-top annotation & ghost target
 * overlay window. Renders circles, boxes, arrows, numbered tutorial pins, text
 * callouts, smooth freehand ink paths, and pre-action ghost target highlights
 * directly across the active Windows monitor without stealing focus.
 */

let annWin = null;
let annWinReady = false;
let currentDisplayId = null;
let lastAnnotations = [];
let lastGhostTarget = null;
let flushTimer = null;

const OVERLAY_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100vw; height: 100vh;
    overflow: hidden; background: transparent !important;
    pointer-events: none; user-select: none;
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  }
  svg#layer {
    position: fixed; inset: 0; width: 100%; height: 100%;
    pointer-events: none; display: block;
  }
  #dom-layer {
    position: fixed; inset: 0; pointer-events: none;
  }
  .ann-badge {
    position: fixed;
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 700;
    line-height: 1.25;
    white-space: nowrap;
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 4px 16px rgba(0,0,0,0.45);
    color: #020617;
  }
  .pin-wrap {
    position: fixed;
    display: flex;
    align-items: center;
    gap: 6px;
    transform: translate(-14px, -14px);
  }
  .pin-dot {
    width: 28px; height: 28px; border-radius: 999px;
    display: flex; align-items: center; justify-content: center;
    font: 800 12px/1 "Consolas", monospace;
    color: #020617;
    box-shadow: 0 0 0 3px rgba(2,6,23,0.75), 0 0 18px rgba(56,189,248,0.65);
  }
  .callout-wrap {
    position: fixed;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transform: translate(-5px, -50%);
  }
  .callout-dot {
    width: 10px; height: 10px; border-radius: 999px;
    flex-shrink: 0;
    box-shadow: 0 0 0 3px rgba(2,6,23,0.7), 0 0 12px currentColor;
  }
  .callout-card {
    padding: 5px 10px;
    border-radius: 8px;
    background: rgba(2, 12, 6, 0.9);
    border: 1px solid rgba(52, 211, 153, 0.55);
    color: #ecfdf5;
    font-size: 11.5px;
    font-weight: 600;
    max-width: 280px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.55);
  }
  @keyframes ghostPulse {
    0% { transform: translate(-50%, -50%) scale(0.92); opacity: 0.95; }
    50% { transform: translate(-50%, -50%) scale(1.1); opacity: 0.55; }
    100% { transform: translate(-50%, -50%) scale(0.92); opacity: 0.95; }
  }
  .ghost-ring {
    position: fixed;
    width: 54px; height: 54px; border-radius: 999px;
    border: 2.5px solid #fbbf24;
    background: rgba(251, 191, 36, 0.14);
    box-shadow: 0 0 22px rgba(251, 191, 36, 0.55);
    animation: ghostPulse 1.15s ease-in-out infinite;
  }
  .ghost-core {
    position: fixed;
    width: 8px; height: 8px; border-radius: 999px;
    background: #fef3c7;
    transform: translate(-50%, -50%);
    box-shadow: 0 0 10px #fbbf24;
  }
  .ghost-tag {
    position: fixed;
    transform: translate(-50%, calc(-100% - 34px));
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(20, 14, 0, 0.94);
    border: 1px solid rgba(251, 191, 36, 0.75);
    color: #fef3c7;
    font: 700 10.5px/1.3 "Consolas", monospace;
    white-space: nowrap;
    box-shadow: 0 4px 18px rgba(0,0,0,0.6);
  }
</style>
</head>
<body>
<svg id="layer"></svg>
<div id="dom-layer"></div>
<script>
const PALETTES = {
  sky: { hex: "#38bdf8", fill: "rgba(56,189,248,0.12)" },
  amber: { hex: "#fbbf24", fill: "rgba(251,191,36,0.12)" },
  emerald: { hex: "#34d399", fill: "rgba(52,211,153,0.12)" },
  rose: { hex: "#fb7185", fill: "rgba(251,113,133,0.14)" }
};

const svg = document.getElementById("layer");
const domLayer = document.getElementById("dom-layer");

function svgEl(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function toPxX(n) { return (Math.max(0, Math.min(1000, Number(n) || 0)) / 1000) * window.innerWidth; }
function toPxY(n) { return (Math.max(0, Math.min(1000, Number(n) || 0)) / 1000) * window.innerHeight; }

function buildSmoothPath(points) {
  if (!Array.isArray(points) || points.length < 2) return "";
  let d = "M " + toPxX(points[0].x).toFixed(1) + " " + toPxY(points[0].y).toFixed(1);
  for (let i = 1; i < points.length - 1; i++) {
    const cx = toPxX(points[i].x);
    const cy = toPxY(points[i].y);
    const nx = toPxX(points[i + 1].x);
    const ny = toPxY(points[i + 1].y);
    d += " Q " + cx.toFixed(1) + " " + cy.toFixed(1) + " " + ((cx + nx) / 2).toFixed(1) + " " + ((cy + ny) / 2).toFixed(1);
  }
  const last = points[points.length - 1];
  d += " L " + toPxX(last.x).toFixed(1) + " " + toPxY(last.y).toFixed(1);
  return d;
}

window.__skydiveAnnotationsRender = function(payload) {
  svg.replaceChildren();
  domLayer.replaceChildren();
  const annotations = Array.isArray(payload && payload.annotations) ? payload.annotations : [];
  const ghost = payload && payload.ghost ? payload.ghost : null;

  for (let i = 0; i < annotations.length; i++) {
    const a = annotations[i];
    const pal = PALETTES[a.color] || PALETTES.sky;
    const x = toPxX(a.x);
    const y = toPxY(a.y);
    const w = Math.max(24, toPxX(a.width || 120));
    const h = Math.max(24, toPxY(a.height || 80));
    const label = String(a.label || "").trim();

    if (a.shape === "freehand" && Array.isArray(a.points) && a.points.length >= 2) {
      const pathData = buildSmoothPath(a.points);
      svg.appendChild(svgEl("path", {
        d: pathData,
        fill: "none",
        stroke: pal.hex,
        "stroke-width": "3.5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        style: "filter: drop-shadow(0 0 8px " + pal.hex + ");"
      }));
      if (label) {
        const b = document.createElement("div");
        b.className = "ann-badge";
        b.style.left = Math.min(window.innerWidth - 180, Math.max(8, toPxX(a.points[0].x))) + "px";
        b.style.top = Math.max(8, toPxY(a.points[0].y) - 28) + "px";
        b.style.background = pal.hex;
        b.textContent = label;
        domLayer.appendChild(b);
      }
    } else if (a.shape === "pin") {
      const wrap = document.createElement("div");
      wrap.className = "pin-wrap";
      const flipLeft = x > window.innerWidth - 240;
      wrap.style.left = Math.max(14, Math.min(window.innerWidth - 14, x)) + "px";
      wrap.style.top = Math.max(16, Math.min(window.innerHeight - 24, y)) + "px";
      if (flipLeft) {
        wrap.style.flexDirection = "row-reverse";
        wrap.style.transform = "translate(calc(-100% + 14px), -14px)";
      }
      const dot = document.createElement("div");
      dot.className = "pin-dot";
      dot.style.background = pal.hex;
      dot.textContent = String(a.stepNumber || (i + 1));
      wrap.appendChild(dot);
      if (label) {
        const card = document.createElement("div");
        card.className = "callout-card";
        card.style.borderColor = pal.hex;
        card.textContent = label;
        wrap.appendChild(card);
      }
      domLayer.appendChild(wrap);
    } else if (a.shape === "callout") {
      const wrap = document.createElement("div");
      wrap.className = "callout-wrap";
      const flipLeft = x > window.innerWidth - 260;
      wrap.style.left = Math.max(8, Math.min(window.innerWidth - 8, x)) + "px";
      wrap.style.top = Math.max(20, Math.min(window.innerHeight - 20, y)) + "px";
      if (flipLeft) {
        wrap.style.flexDirection = "row-reverse";
        wrap.style.transform = "translate(calc(-100% + 5px), -50%)";
      }
      const dot = document.createElement("div");
      dot.className = "callout-dot";
      dot.style.background = pal.hex;
      dot.style.color = pal.hex;
      wrap.appendChild(dot);
      const card = document.createElement("div");
      card.className = "callout-card";
      card.style.borderColor = pal.hex;
      card.textContent = label || "Look here";
      wrap.appendChild(card);
      domLayer.appendChild(wrap);
    } else if (a.shape === "arrow") {
      const tipX = Math.max(8, Math.min(window.innerWidth - 8, x));
      const tipY = Math.max(8, Math.min(window.innerHeight - 8, y));
      const dx = tipX > window.innerWidth - 140 ? -46 : 46;
      const dy = tipY > window.innerHeight - 90 ? -36 : 36;
      const tx = Math.max(8, Math.min(window.innerWidth - 8, tipX + dx));
      const ty = Math.max(8, Math.min(window.innerHeight - 8, tipY + dy));
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const p1x = tipX + ux * 15 - uy * 6;
      const p1y = tipY + uy * 15 + ux * 6;
      const p2x = tipX + ux * 15 + uy * 6;
      const p2y = tipY + uy * 15 - ux * 6;
      svg.appendChild(svgEl("line", {
        x1: tx, y1: ty, x2: tipX + ux * 8, y2: tipY + uy * 8,
        stroke: pal.hex, "stroke-width": "3.2", "stroke-linecap": "round",
        style: "filter: drop-shadow(0 0 8px " + pal.hex + ");"
      }));
      svg.appendChild(svgEl("polygon", {
        points: tipX + "," + tipY + " " + p1x.toFixed(1) + "," + p1y.toFixed(1) + " " + p2x.toFixed(1) + "," + p2y.toFixed(1),
        fill: pal.hex
      }));
      if (label) {
        const b = document.createElement("div");
        b.className = "ann-badge";
        b.style.left = Math.min(window.innerWidth - 200, Math.max(8, dx < 0 ? tx - 140 : tx + 4)) + "px";
        b.style.top = Math.max(8, Math.min(window.innerHeight - 32, ty - 12)) + "px";
        b.style.background = pal.hex;
        b.textContent = label;
        domLayer.appendChild(b);
      }
    } else if (a.shape === "circle") {
      svg.appendChild(svgEl("ellipse", {
        cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2,
        fill: pal.fill, stroke: pal.hex, "stroke-width": "2.6",
        style: "filter: drop-shadow(0 0 8px " + pal.hex + ");"
      }));
      if (label) {
        const b = document.createElement("div");
        b.className = "ann-badge";
        b.style.left = Math.min(window.innerWidth - 180, Math.max(8, x)) + "px";
        b.style.top = Math.max(8, y - 26) + "px";
        b.style.background = pal.hex;
        b.textContent = label;
        domLayer.appendChild(b);
      }
    } else {
      svg.appendChild(svgEl("rect", {
        x: x, y: y, width: w, height: h, rx: "8",
        fill: pal.fill, stroke: pal.hex, "stroke-width": "2.5",
        style: "filter: drop-shadow(0 0 8px " + pal.hex + ");"
      }));
      if (label) {
        const b = document.createElement("div");
        b.className = "ann-badge";
        b.style.left = Math.min(window.innerWidth - 180, Math.max(8, x)) + "px";
        b.style.top = Math.max(8, y - 26) + "px";
        b.style.background = pal.hex;
        b.textContent = label;
        domLayer.appendChild(b);
      }
    }
  }

  if (ghost && ghost.active) {
    const gx = toPxX(ghost.x);
    const gy = toPxY(ghost.y);

    if (typeof ghost.endX === "number" && typeof ghost.endY === "number") {
      const ex = toPxX(ghost.endX);
      const ey = toPxY(ghost.endY);
      svg.appendChild(svgEl("line", {
        x1: gx, y1: gy, x2: ex, y2: ey,
        stroke: "#fbbf24", "stroke-width": "2.5", "stroke-dasharray": "8 6",
        "stroke-linecap": "round"
      }));
      const endRing = document.createElement("div");
      endRing.className = "ghost-ring";
      endRing.style.left = ex + "px";
      endRing.style.top = ey + "px";
      endRing.style.borderColor = "#34d399";
      endRing.style.background = "rgba(52,211,153,0.12)";
      domLayer.appendChild(endRing);
    }

    const ring = document.createElement("div");
    ring.className = "ghost-ring";
    ring.style.left = gx + "px";
    ring.style.top = gy + "px";
    domLayer.appendChild(ring);

    const core = document.createElement("div");
    core.className = "ghost-core";
    core.style.left = gx + "px";
    core.style.top = gy + "px";
    domLayer.appendChild(core);

    const tag = document.createElement("div");
    tag.className = "ghost-tag";
    tag.style.left = Math.min(window.innerWidth - 130, Math.max(130, gx)) + "px";
    tag.style.top = Math.max(60, gy) + "px";
    tag.textContent = String(ghost.label || ghost.actionType || "Pending action").slice(0, 48);
    domLayer.appendChild(tag);
  }
};
</script>
</body>
</html>`;

function resolveTargetDisplay(displayId) {
  const displays = screen.getAllDisplays();
  if (displayId) {
    const match = displays.find((d) => String(d.id) === String(displayId));
    if (match) return match;
  }
  return screen.getPrimaryDisplay();
}

function ensureAnnotationWindow(displayId) {
  const target = resolveTargetDisplay(displayId || currentDisplayId);
  const b = target.bounds;

  if (annWin && !annWin.isDestroyed()) {
    const cur = annWin.getBounds();
    const boundsChanged =
      String(currentDisplayId) !== String(target.id) ||
      cur.x !== b.x ||
      cur.y !== b.y ||
      cur.width !== b.width ||
      cur.height !== b.height;
    if (boundsChanged) {
      currentDisplayId = target.id;
      annWin.setBounds(b, false);
    }
    return { win: annWin, resized: boundsChanged };
  }

  currentDisplayId = target.id;
  annWinReady = false;
  annWin = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  annWin.setIgnoreMouseEvents(true, { forward: true });
  annWin.setAlwaysOnTop(true, "screen-saver");
  try {
    annWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // Ignore on platforms that don't support this option
  }

  annWin.once("ready-to-show", () => {
    annWinReady = true;
    flushRender();
  });
  annWin.on("closed", () => {
    annWin = null;
    annWinReady = false;
  });

  void annWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`);
  return { win: annWin, resized: false };
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function executeRender(win) {
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return;
  const payloadJson = safeJsonForScript({
    annotations: lastAnnotations,
    ghost: lastGhostTarget,
  });
  if (!win.isVisible()) {
    win.showInactive();
  }
  win.webContents
    .executeJavaScript(`window.__skydiveAnnotationsRender(${payloadJson})`)
    .catch(() => {});
}

function flushRender() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  const hasContent =
    lastAnnotations.length > 0 || Boolean(lastGhostTarget && lastGhostTarget.active);

  if (!hasContent) {
    if (annWin && !annWin.isDestroyed()) {
      if (annWinReady && annWin.webContents && !annWin.webContents.isDestroyed()) {
        annWin.webContents
          .executeJavaScript("window.__skydiveAnnotationsRender({annotations:[],ghost:null})")
          .catch(() => {});
      }
      annWin.hide();
    }
    return;
  }

  const targetDisplayId =
    (lastGhostTarget && lastGhostTarget.displayId) ||
    (lastAnnotations.length > 0 && lastAnnotations[lastAnnotations.length - 1].displayId) ||
    currentDisplayId;

  const { win, resized } = ensureAnnotationWindow(targetDisplayId);
  if (!annWinReady) return;

  if (resized) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (annWin && !annWin.isDestroyed() && annWinReady) {
        executeRender(annWin);
      }
    }, 60);
    return;
  }
  executeRender(win);
}

function setDesktopAnnotations(annotations) {
  lastAnnotations = Array.isArray(annotations) ? annotations.slice(0, 24) : [];
  flushRender();
  return { ok: true, count: lastAnnotations.length };
}

function setGhostTarget(ghost) {
  lastGhostTarget =
    ghost &&
    ghost.active &&
    typeof ghost.x === "number" &&
    Number.isFinite(ghost.x) &&
    typeof ghost.y === "number" &&
    Number.isFinite(ghost.y)
      ? ghost
      : null;
  flushRender();
  return { ok: true };
}

function clearDesktopOverlay() {
  lastAnnotations = [];
  lastGhostTarget = null;
  flushRender();
  return { ok: true };
}

function destroyAnnotationWindow() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  lastAnnotations = [];
  lastGhostTarget = null;
  if (annWin && !annWin.isDestroyed()) {
    annWin.destroy();
  }
  annWin = null;
  annWinReady = false;
}

module.exports = {
  setDesktopAnnotations,
  setGhostTarget,
  clearDesktopOverlay,
  destroyAnnotationWindow,
};
