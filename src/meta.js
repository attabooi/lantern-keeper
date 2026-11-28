// 메타 진행 "등불 공방" v3: 판이 끝나면 불씨 조각을 얻고 영구 강화를 산다 (감사 설계안, 시뮬 7,800판 검증). DOM 없음.
// 바뀐 점: (1) 보상식을 '버틴 시간' 중심으로 바꿔 잘하는 사람·못하는 사람 차이를 4~8배 → 3~4배로 줄임
//          (2) 함정인 이동 속도(m_speed)와 조각 배율(m_gain)을 빼고, 빛=무기 테마의 '타오르는 테두리'(화상 +)와
//              '불씨 주머니'(경험치 +)를 넣음. (3) 첫 불꽃은 무작위 → 고른 시작 무기. (4) 총비용 2777 → 1820.
export const META_UPGRADES = [
  { id: 'm_light', max: 5, costs: [10, 18, 30, 48, 75] }, // 최대·시작 빛 +10
  { id: 'm_decay', max: 5, costs: [12, 22, 36, 58, 90] }, // 빛 감소 -6%
  { id: 'm_armor', max: 5, costs: [12, 22, 36, 58, 90] }, // 받는 피해 -6%
  { id: 'm_aura', max: 5, costs: [15, 26, 42, 66, 100] }, // 빛 화상 +12%
  { id: 'm_spark', max: 5, costs: [15, 26, 42, 66, 100] }, // 불씨 탄 피해 +8%
  { id: 'm_xp', max: 4, costs: [20, 40, 70, 110] }, // 불씨 경험치 +6%
  { id: 'm_magnet', max: 3, costs: [10, 20, 35] }, // 줍는 거리 +20%
  { id: 'm_reroll', max: 3, costs: [30, 60, 100] }, // 다시 뽑기 +1회/판
  { id: 'm_start', max: 1, costs: [60] }, // 고른 시작 무기 Lv.1 (반딧불/섬광/쌍불씨/타오르는 빛)
  { id: 'm_revive', max: 1, costs: [150] }, // 판마다 1번 부활 (빛 60%)
];

export function emptyLevels() {
  const o = {};
  for (const u of META_UPGRADES) o[u.id] = 0;
  return o;
}
export function normalizeLevels(raw) {
  const o = emptyLevels();
  if (raw && typeof raw === 'object')
    for (const u of META_UPGRADES) o[u.id] = Math.max(0, Math.min(u.max, Math.floor(Number(raw[u.id]) || 0)));
  return o;
}
export function costOf(id, level) {
  const u = META_UPGRADES.find((x) => x.id === id);
  if (!u || level >= u.max) return Infinity;
  return u.costs[level];
}
export function metaMods(levels, starter = 'orbit') {
  const L = normalizeLevels(levels);
  return {
    startLight: 10 * L.m_light,
    decayMul: 1 - 0.06 * L.m_decay,
    dmgTakenMul: 1 - 0.06 * L.m_armor,
    auraMul: 1 + 0.12 * L.m_aura,
    sparkDmgMul: 1 + 0.08 * L.m_spark,
    xpMul: 1 + 0.06 * L.m_xp,
    magnetMul: 1 + 0.2 * L.m_magnet,
    rerolls: L.m_reroll,
    starter: L.m_start ? starter : null,
    revives: L.m_revive,
    speedMul: 1,
    gainMul: 1,
  };
}
// 보상(× 밤 단계 배율 1 + 0.25×단계 는 main.js 에서):
//   4 + floor(min(t,300)/12) + 6×보스처치 + floor(새벽까지의 처치/80) + (새벽 15) + 무한 모드 1분당 4 (최대 40)
export function runReward(r) {
  const t = Math.min(r.time || 0, 300);
  const extra = Math.min(40, 4 * Math.floor(Math.max(0, (r.time || 0) - 300) / 60));
  const kills = r.killsAtDawn ?? r.kills ?? 0;
  return Math.max(1, Math.round(4 + Math.floor(t / 12) + (r.bossKills || 0) * 6 + Math.floor(kills / 80) + (r.won ? 15 : 0) + extra));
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
  for (const u of META_UPGRADES) for (const c of u.costs) s += c;
  return s;
}
