// 등불지기 — 효과음: WebAudio 로 실시간 합성 (음원 파일 없음)
// 음소거 채널 3개: 플레이어 토글 / 광고 재생 중 / 포털 설정(CrazyGames muteAudio). 하나라도 켜지면 무음.
let ac = null;
let master = null;
let muted = false; // 플레이어 토글 (저장됨)
let adMuted = false; // 광고 재생 중
let sdkMuted = false; // 포털 설정 — 플레이어 토글보다 우선
const last = {};
const noiseCache = new Map();

const silent = () => muted || adMuted || sdkMuted;
function applyGain() {
  if (master) master.gain.value = silent() ? 0 : 0.35;
}

export function initAudio() {
  if (ac) {
    // iOS 는 백그라운드/전화 뒤 'interrupted' 상태가 됨 → 'suspended' 만 보면 영영 무음
    if (ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ac = new AC();
  } catch {
    ac = null;
    return;
  }
  master = ac.createGain();
  master.connect(ac.destination);
  applyGain();
}

export function setMuted(m) {
  muted = m;
  applyGain();
}
export function setAdMuted(m) {
  adMuted = m;
  applyGain();
}
export function setSdkMuted(m) {
  sdkMuted = m;
  applyGain();
}
export function isMuted() {
  return muted;
}
export function isSilent() {
  return silent();
}
export function audioContext() {
  return ac;
}
export function audioMaster() {
  return master;
}
export function suspendAudio() {
  if (ac && ac.state === 'running') ac.suspend().catch(() => {});
}
export function resumeAudio() {
  if (ac && ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
}

function noiseBuffer(dur) {
  const key = Math.round(dur * 100);
  let buf = noiseCache.get(key);
  if (!buf) {
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noiseCache.set(key, buf);
  }
  return buf;
}

function tone({ f0, f1 = f0, dur = 0.1, type = 'square', vol = 0.3, noise = false }) {
  if (!ac || silent() || ac.state !== 'running') return;
  const t = ac.currentTime;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(master);
  if (noise) {
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(dur);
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
  ring: { gap: 1, p: () => tone({ f0: 220, f1: 110, dur: 0.6, type: 'sawtooth', vol: 0.18 }) },
  spit: { gap: 0.25, p: () => tone({ f0: 500, f1: 180, dur: 0.12, type: 'sine', vol: 0.06 }) },
  charge: { gap: 0.3, p: () => tone({ f0: 160, f1: 420, dur: 0.18, type: 'square', vol: 0.06 }) },
  bossring: { gap: 1, p: () => tone({ f0: 120, f1: 60, dur: 0.5, type: 'sawtooth', vol: 0.16 }) },
  chest: {
    gap: 0.5,
    p: () => [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone({ f0: f, dur: 0.1, type: 'triangle', vol: 0.16 }), i * 50)),
  },
  elitekill: { gap: 0.3, p: () => tone({ f0: 900, f1: 1800, dur: 0.25, type: 'triangle', vol: 0.15 }) },
  evolve: {
    gap: 1,
    p: () => [523, 784, 1046, 1568, 2093].forEach((f, i) => setTimeout(() => tone({ f0: f, dur: 0.18, type: 'triangle', vol: 0.2 }), i * 70)),
  },
  revive: { gap: 1, p: () => tone({ f0: 200, f1: 1200, dur: 0.6, type: 'triangle', vol: 0.25 }) },
  reroll: { gap: 0.1, p: () => tone({ f0: 500, f1: 900, dur: 0.1, type: 'square', vol: 0.08 }) },
  buy: { gap: 0.05, p: () => tone({ f0: 880, f1: 1760, dur: 0.12, type: 'triangle', vol: 0.15 }) },
  nightfall: { gap: 1, p: () => tone({ f0: 600, f1: 70, dur: 1.4, type: 'sine', vol: 0.25 }) },
  start: { gap: 0.5, p: () => tone({ f0: 330, f1: 660, dur: 0.25, type: 'triangle', vol: 0.15 }) },
  endless: { gap: 1, p: () => tone({ f0: 110, f1: 55, dur: 1.0, type: 'sawtooth', vol: 0.2 }) },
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
