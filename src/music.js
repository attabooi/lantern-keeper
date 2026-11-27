// 배경 음악: WebAudio 로 실시간 생성 (음원 파일 없음).
// 밤의 앰비언트 패드 + 잔잔한 아르페지오. intensity(0~1)가 오르면 필터가 열리고 저음 박동이 붙는다.
// 빛이 적을 때 심장 박동, 새벽(승리)에는 장조로 바뀐다.

const BPM = 84;
const BEAT = 60 / BPM;
// 단조 진행 (A minor 계열): Am - F - Dm - E  /  새벽: C - G - Am - F
const NIGHT = [
  [57, 60, 64],
  [53, 57, 60],
  [50, 53, 57],
  [52, 56, 59],
];
const DAWN = [
  [60, 64, 67],
  [55, 59, 62],
  [57, 60, 64],
  [53, 57, 60],
];
const ARP = [0, 1, 2, 1, 2, 0, 1, 2];

function hz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export function createMusic(ac, destination) {
  const out = ac.createGain();
  out.gain.value = 0;
  out.connect(destination);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  lp.Q.value = 0.7;
  lp.connect(out);

  const state = {
    running: false,
    intensity: 0,
    lowLight: 0,
    dawn: false,
    step: 0,
    nextTime: 0,
    timer: null,
    volume: 0.55,
  };

  function pad(time, notes, dur) {
    for (const m of notes) {
      for (const det of [-6, 6]) {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(m - 12);
        o.detune.value = det;
        const g = ac.createGain();
        g.gain.setValueAtTime(0, time);
        g.gain.linearRampToValueAtTime(0.035, time + 0.8);
        g.gain.setValueAtTime(0.035, time + dur - 0.9);
        g.gain.linearRampToValueAtTime(0, time + dur);
        o.connect(g);
        g.connect(lp);
        o.start(time);
        o.stop(time + dur + 0.05);
      }
    }
  }

  function pluck(time, m, vol) {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz(m + 12);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.45);
    o.connect(g);
    g.connect(lp);
    o.start(time);
    o.stop(time + 0.5);
  }

  function thump(time, vol, f0 = 90) {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, time);
    o.frequency.exponentialRampToValueAtTime(38, time + 0.18);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.25);
    o.connect(g);
    g.connect(out); // 필터를 거치지 않아 또렷하게
    o.start(time);
    o.stop(time + 0.3);
  }

  function schedule() {
    const ahead = ac.currentTime + 0.25;
    while (state.nextTime < ahead) {
      const t = state.nextTime;
      const s = state.step;
      const prog = state.dawn ? DAWN : NIGHT;
      const bar = Math.floor(s / 8) % prog.length;
      const chord = prog[bar];
      const eighth = s % 8;
      if (eighth === 0) pad(t, chord, BEAT * 4);
      // 아르페지오: 강도가 낮을 땐 드문드문
      const density = 0.45 + state.intensity * 0.55;
      if (eighth % 2 === 0 || Math.random() < density * 0.6) {
        pluck(t, chord[ARP[eighth]], 0.025 + state.intensity * 0.02);
      }
      // 위험: 저음 박동
      if (state.intensity > 0.45 && eighth % 4 === 0) thump(t, 0.12 + (state.intensity - 0.45) * 0.3);
      if (state.intensity > 0.8 && eighth % 4 === 2) thump(t, 0.08, 70);
      // 빛이 적을 때: 심장 박동 (두 번 쿵쿵)
      if (state.lowLight > 0 && eighth % 4 === 0) {
        thump(t, 0.1 + state.lowLight * 0.18, 70);
        thump(t + 0.16, 0.07 + state.lowLight * 0.12, 60);
      }
      state.nextTime += BEAT / 2;
      state.step++;
    }
    // 필터는 강도에 따라 천천히 열림
    const target = state.dawn ? 2400 : 600 + state.intensity * 1600;
    lp.frequency.setTargetAtTime(target, ac.currentTime, 0.8);
  }

  return {
    start() {
      if (state.running) return;
      state.running = true;
      state.nextTime = ac.currentTime + 0.1;
      out.gain.cancelScheduledValues(ac.currentTime);
      out.gain.setTargetAtTime(state.volume, ac.currentTime, 0.6);
      state.timer = setInterval(schedule, 100);
      schedule();
    },
    stop() {
      if (!state.running) return;
      state.running = false;
      clearInterval(state.timer);
      out.gain.cancelScheduledValues(ac.currentTime);
      out.gain.setTargetAtTime(0, ac.currentTime, 0.3);
    },
    set(params) {
      if (params.intensity != null) state.intensity = Math.max(0, Math.min(1, params.intensity));
      if (params.lowLight != null) state.lowLight = Math.max(0, Math.min(1, params.lowLight));
      if (params.dawn != null) state.dawn = !!params.dawn;
    },
    setVolume(v) {
      state.volume = v;
      if (state.running) out.gain.setTargetAtTime(v, ac.currentTime, 0.2);
    },
    get running() {
      return state.running;
    },
  };
}
