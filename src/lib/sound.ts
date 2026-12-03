export type SoundCueKind = "completed" | "attention" | "failed";

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

export function playAlertCue(kind: SoundCueKind, volume = 0.45): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0.01) return;

  const gainLevel = Math.min(0.32, Math.max(0.02, volume * 0.25));
  const now = ctx.currentTime;

  if (kind === "completed") {
    // Crisp gentle ascending fifth (C5 -> G5)
    scheduleTone(ctx, 523.25, now, 0.14, gainLevel, "sine");
    scheduleTone(ctx, 783.99, now + 0.09, 0.22, gainLevel * 0.85, "sine");
  } else if (kind === "attention") {
    // Warm amber double-ping (A5 -> A5)
    scheduleTone(ctx, 880, now, 0.11, gainLevel * 0.9, "triangle");
    scheduleTone(ctx, 1046.5, now + 0.13, 0.16, gainLevel * 0.8, "triangle");
  } else {
    // Low restrained descending tone (D4 -> A3)
    scheduleTone(ctx, 293.66, now, 0.14, gainLevel, "sine");
    scheduleTone(ctx, 220.0, now + 0.11, 0.24, gainLevel * 0.9, "sine");
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startAt: number,
  duration: number,
  peakGain: number,
  type: OscillatorType,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}
