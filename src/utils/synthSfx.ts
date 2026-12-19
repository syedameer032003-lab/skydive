export type SynthCue =
  | "voiceConnect"
  | "voiceDisconnect"
  | "commandDone"
  | "approvalNeeded"
  | "error"
  | "toggleTab";

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctx();
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "sine",
  offsetSec = 0
): void {
  const now = ctx.currentTime + offsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.014, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playSynthCue(cue: SynthCue, enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (cue) {
      case "voiceConnect":
        playTone(ctx, 420, 620, 0.09, 0.032, "sine", 0);
        playTone(ctx, 640, 880, 0.14, 0.028, "triangle", 0.06);
        break;
      case "voiceDisconnect":
        playTone(ctx, 560, 290, 0.14, 0.026, "sine", 0);
        break;
      case "commandDone":
        playTone(ctx, 740, 980, 0.075, 0.022, "triangle", 0);
        break;
      case "approvalNeeded":
        playTone(ctx, 520, 520, 0.09, 0.034, "triangle", 0);
        playTone(ctx, 680, 680, 0.12, 0.03, "triangle", 0.11);
        break;
      case "error":
        playTone(ctx, 220, 145, 0.18, 0.03, "sawtooth", 0);
        break;
      case "toggleTab":
        playTone(ctx, 520, 660, 0.055, 0.016, "sine", 0);
        break;
    }
  } catch {
    // Ignore Web Audio autoplay blocks
  }
}
