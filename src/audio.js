// 등불지기 — 효과음: WebAudio 로 실시간 합성 (음원 파일 없음)
let ac = null;
let master = null;
let muted = false;
const last = {};

export function initAudio() {
  if (ac) {
    if (ac.state === 'suspended') ac.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = muted ? 0 : 0.35;
  master.connect(ac.destination);
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.35;
}
export function isMuted() {
  return muted;
}
export function suspendAudio() {
  if (ac && ac.state === 'running') ac.suspend();
}
export function resumeAudio() {
  if (ac && ac.state === 'suspended') ac.resume();
}

function tone({ f0, f1 = f0, dur = 0.1, type = 'square', vol = 0.3, noise = false }) {
  if (!ac || muted) return;
  const t = ac.currentTime;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(master);
  if (noise) {
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    src.connect(flt);
    flt.connect(g);
    src.start(t);
    src.stop(t + dur);
  } else {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur);
  }
}

const SFX = {
  shoot: { gap: 0.07, p: () => tone({ f0: 900, f1: 500, dur: 0.05, type: 'triangle', vol: 0.08 }) },
  hit: { gap: 0.05, p: () => tone({ f0: 2000, f1: 400, dur: 0.05, noise: true, vol: 0.12 }) },
  kill: { gap: 0.04, p: () => tone({ f0: 300, f1: 90, dur: 0.12, type: 'square', vol: 0.08 }) },
  pickup: { gap: 0.03, p: () => tone({ f0: 1200 + Math.random() * 300, f1: 1800, dur: 0.05, type: 'sine', vol: 0.1 }) },
  hurt: { gap: 0.2, p: () => tone({ f0: 180, f1: 60, dur: 0.25, type: 'sawtooth', vol: 0.25 }) },
  levelup: {
    gap: 0.2,
    p: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone({ f0: f, dur: 0.12, type: 'triangle', vol: 0.18 }), i * 60)),
  },
  pick: { gap: 0.1, p: () => tone({ f0: 660, f1: 1320, dur: 0.12, type: 'triangle', vol: 0.15 }) },
  nova: { gap: 0.2, p: () => tone({ f0: 3000, f1: 200, dur: 0.35, noise: true, vol: 0.18 }) },
  boss: { gap: 1, p: () => tone({ f0: 70, f1: 40, dur: 1.2, type: 'sawtooth', vol: 0.3 }) },
  bosskill: { gap: 1, p: () => tone({ f0: 1500, f1: 60, dur: 0.8, noise: true, vol: 0.35 }) },
  dead: { gap: 1, p: () => tone({ f0: 400, f1: 50, dur: 1.0, type: 'triangle', vol: 0.3 }) },
  won: {
    gap: 1,
    p: () => [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone({ f0: f, dur: 0.3, type: 'sine', vol: 0.22 }), i * 120)),
  },
};

export function playEvent(name) {
  const s = SFX[name];
  if (!s || !ac) return;
  const now = ac.currentTime;
  if (last[name] && now - last[name] < s.gap) return;
  last[name] = now;
  s.p();
}
