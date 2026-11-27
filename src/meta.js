// 메타 진행 "등불 공방": 판이 끝나면 불씨 조각을 얻고, 영구 강화를 산다. (DOM 없음 → Node 테스트 가능)

export const META_UPGRADES = [
  { id: 'm_light', max: 5, base: 15, growth: 1.55 }, // 시작 빛 +12
  { id: 'm_decay', max: 5, base: 20, growth: 1.6 }, // 빛 감소 -7%
  { id: 'm_armor', max: 5, base: 20, growth: 1.6 }, // 받는 피해 -6%
  { id: 'm_spark', max: 5, base: 25, growth: 1.6 }, // 불씨 탄 피해 +8%
  { id: 'm_speed', max: 3, base: 30, growth: 1.7 }, // 이동 속도 +5%
  { id: 'm_magnet', max: 3, base: 20, growth: 1.7 }, // 줍는 거리 +15%
  { id: 'm_reroll', max: 3, base: 40, growth: 2.0 }, // 레벨업 다시 뽑기 +1회/판
  { id: 'm_gain', max: 5, base: 35, growth: 1.6 }, // 얻는 조각 +10%
  { id: 'm_start', max: 1, base: 120, growth: 1 }, // 시작할 때 무작위 강화 1개
  { id: 'm_revive', max: 1, base: 300, growth: 1 }, // 판마다 1번 부활 (빛 50%)
];

export function emptyLevels() {
  const o = {};
  for (const u of META_UPGRADES) o[u.id] = 0;
  return o;
}

export function normalizeLevels(raw) {
  const o = emptyLevels();
  if (raw && typeof raw === 'object') {
    for (const u of META_UPGRADES) {
      const v = Math.floor(Number(raw[u.id]) || 0);
      o[u.id] = Math.max(0, Math.min(u.max, v));
    }
  }
  return o;
}

export function costOf(id, level) {
  const u = META_UPGRADES.find((x) => x.id === id);
  if (!u || level >= u.max) return Infinity;
  return Math.round(u.base * Math.pow(u.growth, level));
}

// 영구 강화가 게임에 주는 효과 (sim.createGame 에 그대로 전달)
export function metaMods(levels) {
  const L = normalizeLevels(levels);
  return {
    startLight: 12 * L.m_light,
    decayMul: 1 - 0.07 * L.m_decay,
    dmgTakenMul: 1 - 0.06 * L.m_armor,
    sparkDmgMul: 1 + 0.08 * L.m_spark,
    speedMul: 1 + 0.05 * L.m_speed,
    magnetMul: 1 + 0.15 * L.m_magnet,
    rerolls: L.m_reroll,
    gainMul: 1 + 0.1 * L.m_gain,
    freeUpgrade: L.m_start > 0,
    revives: L.m_revive,
  };
}

// 판 결과 → 얻는 불씨 조각
export function runReward(r, levels) {
  const mods = metaMods(levels);
  const base =
    Math.floor((r.embers || 0) / 8) + // 주운 불씨
    Math.floor((r.time || 0) / 20) + // 버틴 시간
    (r.bossKills || 0) * 8 +
    (r.won ? 25 : 0);
  return Math.max(1, Math.round(base * mods.gainMul));
}

export function buy(state, id) {
  const lv = state.levels[id] || 0;
  const c = costOf(id, lv);
  if (!Number.isFinite(c) || state.shards < c) return false;
  state.shards -= c;
  state.levels[id] = lv + 1;
  return true;
}

export function totalSpentToMax() {
  let s = 0;
  for (const u of META_UPGRADES) for (let l = 0; l < u.max; l++) s += costOf(u.id, l);
  return s;
}
