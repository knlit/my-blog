const STORAGE_KEY = "arcade-sfx-muted";

let audioCtx = null;
let muted = (() => {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
})();

function getContext() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(freq, duration = 0.08, type = "square", volume = 0.08, delay = 0, slideTo = null) {
  const ctx = getContext();
  if (!ctx) return;

  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), start + duration);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.01);
}

function noise(duration = 0.16, volume = 0.1, cutoff = 900) {
  const ctx = getContext();
  if (!ctx) return;

  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start();
  src.stop(ctx.currentTime + duration + 0.01);
}

export const sfx = {
  isMuted() {
    return muted;
  },
  toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // ignore storage failure
    }
    if (!muted) this.click();
    return muted;
  },
  click() {
    tone(660, 0.04, "square", 0.05);
  },
  blip() {
    tone(520 + Math.random() * 140, 0.032, "square", 0.04);
  },
  coin() {
    tone(988, 0.075, "square", 0.08, 0);
    tone(1319, 0.18, "square", 0.08, 0.075);
  },
  move() {
    tone(320, 0.03, "triangle", 0.05);
  },
  rotate() {
    tone(480, 0.045, "square", 0.055, 0, 680);
  },
  drop() {
    tone(180, 0.07, "triangle", 0.09, 0, 90);
  },
  lineClear(lines = 1) {
    const notes = lines >= 4 ? [523, 659, 784, 1047, 1319] : [440, 587, 784];
    notes.forEach((n, idx) => tone(n, 0.08, "square", 0.075, idx * 0.055));
  },
  shoot() {
    tone(820, 0.07, "square", 0.06, 0, 220);
  },
  hit() {
    tone(260, 0.06, "sawtooth", 0.06, 0, 140);
  },
  explode() {
    noise(0.22, 0.12, 1100);
    tone(130, 0.18, "sawtooth", 0.07, 0, 48);
  },
  eat() {
    tone(440, 0.035, "square", 0.045, 0, 620);
  },
  power() {
    [392, 523, 659, 784].forEach((n, idx) => tone(n, 0.065, "square", 0.07, idx * 0.045));
  },
  bounce() {
    tone(520, 0.045, "square", 0.06, 0, 600);
  },
  brick() {
    tone(720, 0.05, "square", 0.065, 0, 460);
  },
  win() {
    [523, 659, 784, 1047].forEach((n, idx) => tone(n, 0.11, "square", 0.08, idx * 0.09));
  },
  gameOver() {
    [392, 349, 311, 261].forEach((n, idx) => tone(n, 0.14, "sawtooth", 0.075, idx * 0.12));
  },
};
