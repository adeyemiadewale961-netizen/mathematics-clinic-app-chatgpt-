let shared: AudioContext | null = null;

export function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!shared) shared = new Ctor();
  if (shared.state === "suspended") void shared.resume();
  return shared;
}

function tone(
  ctx: AudioContext,
  freq: number,
  start: number,
  dur: number,
  gain: number,
  type: OscillatorType = "sine",
) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(Math.min(0.9, gain * 1.8), start + 0.03);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/** Two-second thinking tone: a low consideration, a fifth, then a clear clinic chime. */
export function playThinking() {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime + 0.02;
  tone(ctx, 196, now, 1.15, 0.05);
  tone(ctx, 247, now + 0.28, 0.9, 0.035);
  tone(ctx, 330, now + 0.72, 0.7, 0.03);
  tone(ctx, 988, now + 1.55, 0.18, 0.02, "triangle");
  tone(ctx, 392, now + 1.72, 0.4, 0.04);
  tone(ctx, 494, now + 1.72, 0.45, 0.03);
  tone(ctx, 587, now + 1.78, 0.4, 0.028);
}

/** Congratulatory figure, finished inside half a second. */
export function playCorrect(volume = 1) {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  tone(ctx, 523.25, now, 0.22, 0.06 * volume);
  tone(ctx, 659.25, now + 0.08, 0.22, 0.05 * volume);
  tone(ctx, 783.99, now + 0.16, 0.28, 0.045 * volume);
}

export function playWrong(volume = 1) {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  tone(ctx, 196, now, 0.22, 0.04 * volume, "triangle");
  tone(ctx, 155, now + 0.08, 0.24, 0.03 * volume, "triangle");
}

/** Distinct descending, slightly dissonant error sound for a wrong answer. */
export function playTimeUp(volume = 1) {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  tone(ctx, 330, now, 0.18, 0.045 * volume, "square");
  tone(ctx, 247, now + 0.16, 0.22, 0.04 * volume, "square");
  tone(ctx, 165, now + 0.34, 0.32, 0.045 * volume, "triangle");
}

/** Short lock click so the header padlock is obvious. */
export function playLock() {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  tone(ctx, 220, now, 0.08, 0.05, "square");
  tone(ctx, 140, now + 0.09, 0.16, 0.04, "triangle");
}

/** A clearly audible in-app notification chime. */
export function playNotification() {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime + 0.02;
  tone(ctx, 784, now, 0.18, 0.16, "triangle");
  tone(ctx, 988, now + 0.14, 0.22, 0.18, "triangle");
  tone(ctx, 1174.66, now + 0.30, 0.30, 0.18, "sine");
}
