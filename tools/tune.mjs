// 밸런스 탐색: node tools/tune.mjs [seeds=20]
// 두 가지 가상 플레이어로 여러 시드를 돌려 승률·생존 시간·레벨을 본다.
//  - bot: 회피 잘하는 숙련자 근사 (sim.botInput)
//  - novice: 반응이 늦고 덜 피하는 초보 근사
import { createGame, update, botInput, botChoose, chooseUpgrade, TUNE } from '../src/sim.js';
import { metaMods } from '../src/meta.js';

const SEEDS = Number(process.argv[2]) || 20;

function noviceInput(g, memo) {
  // 0.25초마다만 방향을 바꾸고, 가까운 적(110 이내)만 신경 쓰며, 불씨 욕심이 적다
  if (memo.t > 0) {
    memo.t -= 1 / 60;
    return memo.dir;
  }
  memo.t = 0.25;
  const p = g.player;
  let fx = 0, fy = 0;
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 110 * 110) {
      const w = (e.type === 'boss' ? 4 : 1) / Math.max(d2, 50);
      fx += dx * w;
      fy += dy * w;
    }
  }
  for (const o of g.orbs) {
    const dx = p.x - o.x, dy = p.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 60 * 60) {
      fx += (dx / Math.max(d2, 40)) * 1.5;
      fy += (dy / Math.max(d2, 40)) * 1.5;
    }
  }
  let best = null, bd = 1e12;
  for (const em of g.embers) {
    const d = (em.x - p.x) ** 2 + (em.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = em;
    }
  }
  if (best) {
    const d = Math.sqrt(bd) || 1;
    fx += ((best.x - p.x) / d) * 0.01;
    fy += ((best.y - p.y) / d) * 0.01;
  }
  const l = Math.hypot(fx, fy);
  memo.dir = l > 0 ? { x: fx / l, y: fy / l } : { x: 0, y: 0 };
  return memo.dir;
}

function policyInput(g, policy, memo) {
  if (policy === 'novice') return noviceInput(g, memo);
  if (policy === 'circle') return { x: Math.cos(g.time * 0.7), y: Math.sin(g.time * 0.45) }; // 단순 리사주 이동
  if (policy === 'still') return { x: 0, y: 0 };
  if (policy === 'wander') {
    if (memo.t <= 0) {
      memo.t = 1.2;
      const a = ((g.time * 7919) % 360) * (Math.PI / 180);
      memo.dir = { x: Math.cos(a), y: Math.sin(a) };
    }
    memo.t -= 1 / 60;
    return memo.dir;
  }
  return botInput(g);
}

export function runOnce(seed, policy, mods, opts) {
  const g = createGame(seed, mods, opts);
  const memo = { t: 0, dir: { x: 0, y: 0 } };
  let firstLv = null;
  let evos = 0;
  while (g.state === 'play' || g.state === 'levelup') {
    if (g.state === 'levelup') {
      if (firstLv == null) firstLv = g.time;
      chooseUpgrade(g, policy === 'novice' ? Math.floor(((seed * 7 + g.level * 3) % 3)) : botChoose(g));
    }
    update(g, 1 / 60, policyInput(g, policy, memo));
    for (const ev of g.events) if (ev.t === 'evolve') evos++;
    g.events.length = 0;
  }
  return { won: g.state === 'won', t: g.time, lv: g.level, kills: g.kills, firstLv, evos, embers: g.embersGot, bossKills: g.bossKills };
}

export const POLICIES = (process.env.TUNE_POLICIES || 'bot,novice,circle,wander,still').split(',');
export function evaluate(seeds = SEEDS, mods, opts) {
  const out = {};
  for (const policy of POLICIES) {
    const rs = [];
    for (let s = 1; s <= seeds; s++) rs.push(runOnce(1000 + s, policy, mods, opts));
    const med = (arr) => {
      const a = arr.slice().sort((x, y) => x - y);
      return a[Math.floor(a.length / 2)];
    };
    out[policy] = {
      win: rs.filter((r) => r.won).length / rs.length,
      medT: med(rs.map((r) => r.t)),
      avgLv: rs.reduce((s, r) => s + r.lv, 0) / rs.length,
      firstLv: rs.reduce((s, r) => s + (r.firstLv || 0), 0) / rs.length,
      evos: rs.reduce((s, r) => s + r.evos, 0) / rs.length,
      embers: rs.reduce((s, r) => s + r.embers, 0) / rs.length,
    };
  }
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('tune.mjs')) {
  const fmt = (o) =>
    `win ${(o.win * 100).toFixed(0)}% medT ${o.medT.toFixed(0)}s lv ${o.avgLv.toFixed(1)} firstLv ${o.firstLv.toFixed(1)}s evo ${o.evos.toFixed(2)} embers ${o.embers.toFixed(0)}`;
  const presets = process.env.TUNE_SWEEP ? JSON.parse(process.env.TUNE_SWEEP) : [{}];
  const opts = process.env.TUNE_OPTS ? JSON.parse(process.env.TUNE_OPTS) : {};
  for (const p of presets) {
    Object.assign(TUNE, p);
    const r = evaluate(SEEDS, undefined, opts);
    console.log(JSON.stringify(p), JSON.stringify(opts));
    for (const k of POLICIES) console.log('  ' + k.padEnd(7), fmt(r[k]));
    if (process.env.TUNE_META) {
      const m = metaMods(JSON.parse(process.env.TUNE_META));
      const r2 = evaluate(SEEDS, m, opts);
      for (const k of POLICIES) console.log('  +meta ' + k.padEnd(7), fmt(r2[k]));
    }
  }
}
