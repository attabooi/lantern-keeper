// 등불지기 — 게임 로직 (DOM 없음: 브라우저와 Node 테스트에서 모두 실행)

export const RUN_LENGTH = 300; // 초. 버티면 새벽(승리)
export const LIGHT_DEATH = 26; // 빛 반경이 이 아래로 내려가면 꺼짐
export const MAX_ENEMIES = 320;
const MAX_R = 44; // 가장 큰 적 반경(보스 32, 정예 x1.35 여유) — 격자 쿼리에 더함

// 밸런스 손잡이 (tools/tune.mjs 로 탐색)
export const TUNE = {
  xpA: 4, // 레벨업 필요 경험치 = xpA + L*xpB + (L/xpC)^2*xpD
  xpB: 3,
  xpC: 5,
  xpD: 6,
  lightPerEmber: 1.5,
  driftBase: 30, // 빛 안 불씨가 끌려오는 속도
  driftK: 0.15,
  hpScale: 90, // 적 체력 = 기본 * (1 + t/hpScale)
  ringEvery: 45, // 포위 웨이브 주기(초)
  ringFirst: 40,
  ringBase: 16,
  ringPerSec: 0.1,
  spawnBias: 0, // 진행 방향 스폰 비율 (측정 결과 쉬워져서 끔)
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ENEMY_TYPES = {
  wisp: { hp: 9, speed: 52, dmg: 7, r: 9, ember: 1 },
  runner: { hp: 6, speed: 92, dmg: 5, r: 7, ember: 1 },
  brute: { hp: 48, speed: 34, dmg: 14, r: 15, ember: 4 },
  spitter: { hp: 14, speed: 46, dmg: 5, r: 10, ember: 2 }, // 거리를 두고 어둠 구슬을 쏨
  splitter: { hp: 22, speed: 48, dmg: 8, r: 12, ember: 1 }, // 죽으면 작은 그림자 3마리로 갈라짐
  mini: { hp: 4, speed: 74, dmg: 4, r: 6, ember: 0 },
  charger: { hp: 20, speed: 40, dmg: 12, r: 11, ember: 2 }, // 노려보다가 돌진
  boss: { hp: 700, speed: 44, dmg: 16, r: 32, ember: 40 },
};

export const UPGRADES = [
  { id: 'spark_count', max: 4 },
  { id: 'spark_rate', max: 5 },
  { id: 'spark_dmg', max: 5 },
  { id: 'spark_pierce', max: 3 },
  { id: 'orbit', max: 5 },
  { id: 'nova', max: 5 },
  { id: 'light_max', max: 5 },
  { id: 'aura', max: 5 },
  { id: 'speed', max: 4 },
  { id: 'magnet', max: 3 },
];

// 진화: 두 강화를 최대로 올리면 다음 레벨업에 등장
export const EVOLUTIONS = [
  { id: 'evo_phoenix', main: 'spark_count', sub: 'spark_dmg' }, // 불씨 탄이 맞으면 폭발
  { id: 'evo_lance', main: 'spark_pierce', sub: 'spark_rate' }, // 무한 관통 + 2배 속도
  { id: 'evo_sunring', main: 'orbit', sub: 'aura' }, // 반딧불 +2, 피해 2배, 궤도 확대
  { id: 'evo_dawn', main: 'nova', sub: 'light_max' }, // 섬광 주기 단축 + 맞힌 적마다 빛 회복
  { id: 'evo_comet', main: 'speed', sub: 'magnet' }, // 혜성 꼬리: 지나간 자리에 타는 빛을 남김
];
export const EVO_SUB_LEVEL = 2; // 진화 조건: 주 강화 (최대-1) + 보조 강화 2레벨 이상
export const EVO_MAIN_OFF = 1;

const STARTERS = ['orbit', 'nova', 'spark_count', 'aura'];

const DEFAULT_MODS = {
  startLight: 0,
  decayMul: 1,
  dmgTakenMul: 1,
  sparkDmgMul: 1,
  speedMul: 1,
  magnetMul: 1,
  rerolls: 0,
  freeUpgrade: false,
  starter: null,
  auraMul: 1,
  xpMul: 1,
  revives: 0,
};

export function createGame(seed = 1, mods = {}, opts = {}) {
  const m = { ...DEFAULT_MODS, ...(mods || {}) };
  const tier = Math.max(0, Math.floor(opts.tier || 0));
  const g = {
    seed,
    rng: mulberry32(seed),
    mods: m,
    time: 0,
    state: 'play', // play | levelup | dead | won
    endless: false,
    player: { x: 0, y: 0, r: 8, vx: 0, vy: 0, hurtT: 0, face: 1 },
    light: 150 + m.startLight,
    lightMax: 150 + m.startLight,
    lightDecay: 1.5 * m.decayMul, // 초당 반경 감소
    xp: 0,
    level: 1,
    xpNext: 4,
    kills: 0,
    bossKills: 0,
    embersGot: 0,
    lv: {}, // 업그레이드 레벨
    evo: {}, // 획득한 진화
    rerolls: m.rerolls,
    revives: m.revives, // 공방에서 산 부활 횟수
    revived: 0,
    bonusLevels: 0, // 보물 등잔으로 얻은 추가 레벨업 대기
    sparkCd: 0,
    novaCd: 2,
    novaPulse: null,
    orbitAngle: 0,
    orbitHits: new Map(),
    enemies: [],
    bolts: [],
    orbs: [], // 적이 쏜 어둠 구슬
    embers: [],
    chests: [],
    particles: [],
    spawnAcc: 0,
    bossSpawned: [false, false],
    nextBossAt: 390, // 무한 모드 보스 주기
    nextRingAt: TUNE.ringFirst, // 포위 웨이브
    choices: [],
    events: [],
    nextId: 1,
    viewRadius: 420, // 스폰 거리 계산용 (렌더러가 갱신)
    tier, // 밤 단계 (0 = 첫 밤). 적이 단단하고 많아지는 대신 보상 증가
    grace: opts.grace || 0, // 첫 판 보호: 이 시간 동안은 빛이 40% 아래로 안 떨어지고 받는 피해 절반
    opener: opts.opener || 0, // 힘 맛보기: 처음 N초 동안 강한 상태로 시작했다가 '밤이 내린다'
    openerBoost: null,
    _grid: new Map(),
  };
  for (const u of UPGRADES) g.lv[u.id] = 0;
  if (m.starter && STARTERS.includes(m.starter)) g.lv[m.starter] = 1;
  else if (m.freeUpgrade || m.starter) g.lv[STARTERS[Math.floor(g.rng() * STARTERS.length)]] = 1;
  if (g.lv.nova === 1) g.novaCd = 1;
  // 시작하자마자 어둠 속 눈들이 보이도록 첫 무리를 가까이 배치
  for (let i = 0; i < 8; i++) spawnEnemy(g, 'wisp', 200 + i * 12);
  if (g.opener > 0) {
    // 힘 맛보기: 반딧불·섬광·쌍불씨를 잠깐 빌려 주고, 빛 안에서 타는 그림자 무리를 바로 보여 준다
    g.openerBoost = { orbit: 3, nova: 3, spark_count: 2 };
    for (const k in g.openerBoost) g.lv[k] += g.openerBoost[k];
    g.novaCd = 1.2;
    g.lightMax += 60;
    g.light = g.lightMax;
    g.openerLight = 60;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = 165 + (i % 3) * 25;
      spawnEnemy(g, 'wisp', 0, { x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
  }
  return g;
}

// ---- 파생 스탯 ----
export function stats(g) {
  const L = g.lv;
  const m = g.mods;
  const E = g.evo;
  return {
    sparkCount: 1 + L.spark_count,
    sparkCd: (0.85 / (1 + 0.25 * L.spark_rate)) * (E.evo_lance ? 0.85 : 1),
    sparkDmg: 9 * (1 + 0.36 * L.spark_dmg + 0.08 * L.spark_pierce) * m.sparkDmgMul * (E.evo_lance ? 1.8 : 1),
    sparkPierce: E.evo_lance ? 999 : L.spark_pierce,
    sparkSpeed: E.evo_lance ? 640 : 340,
    phoenix: !!E.evo_phoenix,
    orbitN: L.orbit + (E.evo_sunring ? 2 : 0),
    orbitDmg: (7 + 2 * L.orbit) * (E.evo_sunring ? 2 : 1),
    orbitR: E.evo_sunring ? 72 : 54,
    novaLv: L.nova,
    novaDmg: 14 + 8 * L.nova,
    novaRadius: 90 + 18 * L.nova,
    novaCd: E.evo_dawn ? 1.2 : Math.max(1.6, 3.6 - 0.35 * L.nova),
    dawn: !!E.evo_dawn,
    auraDps: (3 + 3.5 * L.aura) * (m.auraMul || 1),
    iframeBonus: 0.12 * L.speed,
    comet: !!E.evo_comet,
    speed: 125 * (1 + 0.08 * L.speed) * m.speedMul,
    magnet: 42 * (1 + 0.45 * L.magnet) * m.magnetMul,
  };
}

// 스폰 반경: 화면이 작거나(태블릿 4:3) 0이 되어도 최소 400 유닛 밖에서 나옴
function spawnR(g) {
  return Math.max(400, g.viewRadius || 0);
}

function rand(g, a, b) {
  return a + (b - a) * g.rng();
}

function spawnEnemy(g, type, dist, at) {
  const T = ENEMY_TYPES[type];
  let x, y;
  if (at) {
    x = at.x;
    y = at.y;
  } else {
    let ang = rand(g, 0, Math.PI * 2);
    // 진행 방향 쪽에 더 자주 나타남 → 한 방향으로만 달리거나 같은 원만 돌면 앞이 막힘
    const pv = Math.hypot(g.player.vx, g.player.vy);
    if (!dist && pv > 10 && g.rng() < TUNE.spawnBias) ang = Math.atan2(g.player.vy, g.player.vx) + rand(g, -0.9, 0.9);
    const d = dist || spawnR(g) + 40 + rand(g, 0, 60);
    x = g.player.x + Math.cos(ang) * d;
    y = g.player.y + Math.sin(ang) * d;
  }
  const deep = g.endless ? Math.max(0, (g.time - RUN_LENGTH) / 60) : 0; // 긴 밤 깊이(분)
  const scale = (type === 'boss' ? 1 + g.time / 200 : 1 + g.time / TUNE.hpScale) * (1 + 0.3 * g.tier) * Math.pow(2, deep); // 시간·밤 단계·긴 밤이 깊을수록 단단해짐
  const elite = type !== 'boss' && type !== 'mini' && g.time > 60 && g.rng() < 0.02;
  const hp = T.hp * scale * (elite ? 6 : 1);
  const e = {
    id: g.nextId++,
    type,
    x,
    y,
    r: T.r * (elite ? 1.35 : 1),
    hp,
    maxHp: hp,
    speed: T.speed * (1 + Math.min(0.35, g.time / 600)),
    dmg: T.dmg * (1 + 0.12 * g.tier) * Math.pow(1.25, deep),
    ember: T.ember,
    elite,
    flash: 0,
    burn: 0,
    cd: type === 'spitter' ? 1.5 + g.rng() * 1.5 : type === 'boss' ? 4 : 0, // 공격 쿨다운
    mode: 0, // charger: 0 접근, 1 노려봄, 2 돌진
    modeT: 0,
    dirX: 0,
    dirY: 0,
  };
  g.enemies.push(e);
  return e;
}

export function xpFor(level) {
  return Math.round(TUNE.xpA + level * TUNE.xpB + (level / TUNE.xpC) ** 2 * TUNE.xpD);
}

export function spawnRate(t) {
  // 초당 스폰 수: 1.5 → 5분에 ~9
  return 1.5 + t * 0.01 + (t / 100) ** 2 * 0.55;
}

function pickType(g) {
  const t = g.time;
  const r = g.rng();
  const weights = [
    ['charger', t > 190 ? 0.07 : 0],
    ['splitter', t > 130 ? 0.09 : 0],
    ['spitter', t > 70 ? 0.13 : 0],
    ['brute', t > 110 ? 0.12 + Math.min(t, 420) / 3000 : 0],
    ['runner', t > 45 ? 0.33 : 0],
  ];
  let acc = 0;
  for (const [type, w] of weights) {
    acc += w;
    if (r < acc) return type;
  }
  return 'wisp';
}

function damage(g, e, amt, kind) {
  if (e.hp <= 0) return;
  e.hp -= amt;
  if (kind !== 'aura') e.flash = 0.08;
  if (e.hp <= 0) killEnemy(g, e);
}

function burst(g, x, y, n, speedMin, speedMax, color) {
  if (g.particles.length > 420) return;
  for (let i = 0; i < n; i++) {
    const a = rand(g, 0, Math.PI * 2);
    const s = rand(g, speedMin, speedMax);
    g.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(g, 0.25, 0.6), c: color || 0 });
  }
}

function killEnemy(g, e) {
  g.kills++;
  const n = e.type === 'boss' ? 12 : e.ember > 1 ? 3 : e.ember > 0 ? 1 : 0;
  for (let i = 0; i < n; i++) {
    g.embers.push({
      x: e.x + rand(g, -e.r, e.r),
      y: e.y + rand(g, -e.r, e.r),
      v: e.ember / n,
      big: e.ember / n > 1,
      pull: false,
      pullT: 0,
    });
  }
  if (e.elite) g.chests.push({ x: e.x, y: e.y, t: 0 });
  if (e.type === 'splitter') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + rand(g, 0, 1);
      if (g.enemies.length < MAX_ENEMIES + 20) spawnEnemy(g, 'mini', 0, { x: e.x + Math.cos(a) * 10, y: e.y + Math.sin(a) * 10 });
    }
  }
  burst(g, e.x, e.y, e.type === 'boss' ? 30 : 6, 30, e.type === 'boss' ? 220 : 120, 0);
  if (e.type === 'boss') g.bossKills++;
  g.events.push({ t: e.type === 'boss' ? 'bosskill' : e.elite ? 'elitekill' : 'kill' });
}

function evolutionReady(g) {
  return EVOLUTIONS.filter((ev) => !g.evo[ev.id] && g.lv[ev.main] >= upgradeMax(ev.main) - EVO_MAIN_OFF && g.lv[ev.sub] >= EVO_SUB_LEVEL);
}

function rollChoices(g) {
  const out = [];
  const evos = evolutionReady(g);
  if (evos.length) out.push(evos[Math.floor(g.rng() * evos.length)].id);
  const pool = UPGRADES.filter((u) => g.lv[u.id] < u.max);
  while (out.length < 3 && pool.length) {
    const i = Math.floor(g.rng() * pool.length);
    out.push(pool.splice(i, 1)[0].id);
  }
  while (out.length < 3) out.push('refill');
  return out;
}

export function upgradeMax(id) {
  const u = UPGRADES.find((x) => x.id === id);
  return u ? u.max : id.startsWith('evo_') ? 1 : Infinity;
}

export function chooseUpgrade(g, idx) {
  if (g.state !== 'levelup') return false;
  const id = g.choices[idx];
  if (!id) return false;
  if (id === 'refill') g.light = g.lightMax;
  else if (id.startsWith('evo_')) {
    g.evo[id] = true;
    g.events.push({ t: 'evolve', id });
  } else {
    g.lv[id]++;
    if (id === 'light_max') {
      g.lightMax += 22;
      g.light += 22;
    }
    if (id === 'nova' && g.lv.nova === 1) g.novaCd = 0.5;
  }
  g.choices = [];
  g.state = 'play';
  g.events.push({ t: 'pick', id });
  return true;
}

export function reroll(g) {
  if (g.state !== 'levelup' || g.rerolls <= 0) return false;
  g.rerolls--;
  g.choices = rollChoices(g);
  g.events.push({ t: 'reroll' });
  return true;
}

// 부활: 빛 60% 로 다시 켜지고, 주변 그림자를 밀어냄
export function revive(g) {
  if (g.state !== 'dead') return false;
  g.revived++;
  g.state = 'play';
  g.light = Math.max(g.lightMax * 0.6, LIGHT_DEATH + 40);
  g.player.hurtT = 2.5;
  const p = g.player;
  for (const e of g.enemies) {
    const dx = e.x - p.x, dy = e.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 170) {
      if (e.type !== 'boss') damage(g, e, 60, 'nova');
      if (e.hp > 0 && e.type !== 'boss') {
        e.x = p.x + (dx / d) * 200;
        e.y = p.y + (dy / d) * 200;
      }
    }
  }
  g.orbs.length = 0;
  g.novaPulse = { t: 0, r: 200 };
  compact(g.enemies, (e) => e.hp > 0);
  g.events.push({ t: 'revive' });
  return true;
}

// 새벽 이후 계속하기 (무한 모드)
export function continueEndless(g) {
  if (g.state !== 'won') return false;
  g.endless = true;
  g.state = 'play';
  g.light = g.lightMax;
  g.nextBossAt = g.time + 60;
  g.lightMaxAtDawn = g.lightMax;
  g.killsAtDawn = g.kills;
  g.events.push({ t: 'endless' });
  return true;
}

// ---- 공간 격자 (충돌 판정 가속, 매 스텝 재사용) ----
const CELL = 48;
function cellKey(cx, cy) {
  // 충돌 없는 키 (|cy| < 2^20 셀, 약 ±5천만 유닛까지 유일)
  return cx * 2097152 + cy;
}
function buildGrid(g) {
  const grid = g._grid;
  if (grid.size > 2048) grid.clear();
  else for (const b of grid.values()) b.length = 0;
  for (const e of g.enemies) {
    const k = cellKey(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
    let b = grid.get(k);
    if (!b) {
      b = [];
      grid.set(k, b);
    }
    b.push(e);
  }
  return grid;
}
function query(grid, x, y, r, out) {
  out.length = 0;
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
  for (let cx = x0; cx <= x1; cx++)
    for (let cy = y0; cy <= y1; cy++) {
      const b = grid.get(cellKey(cx, cy));
      if (b) for (let i = 0; i < b.length; i++) out.push(b[i]);
    }
  return out;
}

// 배열을 제자리에서 걸러냄 (매 스텝 새 배열을 만들지 않음 → GC 감소)
function compact(arr, keep) {
  let j = 0;
  for (let i = 0; i < arr.length; i++) if (keep(arr[i])) arr[j++] = arr[i];
  arr.length = j;
}

const tmp = [];
const near = [];

// input: { x, y } 이동 방향 (-1..1)
export function update(g, dt, input) {
  if (g.state !== 'play') return;
  dt = Math.min(dt, 0.05);
  g.time += dt;
  const S = stats(g);
  const p = g.player;

  // 이동
  let ix = (input && input.x) || 0, iy = (input && input.y) || 0;
  if (!Number.isFinite(ix)) ix = 0;
  if (!Number.isFinite(iy)) iy = 0;
  const il = Math.hypot(ix, iy);
  if (il > 1) {
    ix /= il;
    iy /= il;
  }
  p.vx = ix * S.speed;
  p.vy = iy * S.speed;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (Math.abs(ix) > 0.1) p.face = Math.sign(ix);
  p.hurtT = Math.max(0, p.hurtT - dt);

  // 빛 감소
  const deep = g.endless ? Math.max(0, (g.time - RUN_LENGTH) / 60) : 0;
  if (g.endless) g.lightMax = Math.max(LIGHT_DEATH + 30, g.lightMaxAtDawn * Math.pow(0.88, deep));
  g.light = Math.min(g.light, g.lightMax);
  g.light -= g.lightDecay * (1 + Math.min(g.time, 600) / 400) * Math.pow(1.25, deep) * dt;
  const graceOn = g.time < g.grace;
  // 힘 맛보기 끝: 빌려 준 강화를 돌려받고 '밤이 내린다'
  if (g.openerBoost && g.time >= g.opener) {
    for (const k in g.openerBoost) g.lv[k] = Math.max(0, g.lv[k] - g.openerBoost[k]);
    g.openerBoost = null;
    g.lightMax -= g.openerLight || 0;
    g.openerLight = 0;
    g.light = Math.min(g.light, g.lightMax);
    // 밤이 내리자마자 가까이 그림자 8마리: 이제 내 힘으로 태우는 장면이 바로 이어짐
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      spawnEnemy(g, 'wisp', 0, { x: p.x + Math.cos(a) * 250, y: p.y + Math.sin(a) * 250 });
    }
    g.events.push({ t: 'nightfall' });
  }

  // 스폰
  g.spawnAcc += spawnRate(Math.min(g.time, 420)) * (1 + 0.15 * g.tier) * Math.pow(1.15, deep) * dt;
  while (g.spawnAcc >= 1) {
    g.spawnAcc -= 1;
    if (g.enemies.length < (g.endless ? 400 : MAX_ENEMIES)) spawnEnemy(g, pickType(g));
  }
  const bossTimes = [150, 270];
  for (let i = 0; i < bossTimes.length; i++) {
    if (!g.bossSpawned[i] && g.time >= bossTimes[i]) {
      g.bossSpawned[i] = true;
      spawnEnemy(g, 'boss');
      g.events.push({ t: 'boss' });
    }
  }
  // 포위 웨이브: 어둠 속에서 눈들이 원을 그리며 한꺼번에 조여 온다 → 가만히 있으면 갇힘
  if (g.time >= g.nextRingAt) {
    g.nextRingAt += TUNE.ringEvery;
    const n = Math.round(TUNE.ringBase + g.time * TUNE.ringPerSec);
    const type = g.time > 120 && g.rng() < 0.5 ? 'runner' : 'wisp';
    const off = g.rng() * Math.PI * 2;
    for (let i = 0; i < n && g.enemies.length < MAX_ENEMIES + 40; i++) {
      const a = off + (i / n) * Math.PI * 2;
      spawnEnemy(g, type, 0, { x: g.player.x + Math.cos(a) * 240, y: g.player.y + Math.sin(a) * 240 });
    }
    g.events.push({ t: 'ring' });
  }
  if (g.endless && g.time >= g.nextBossAt) {
    g.nextBossAt += 60;
    spawnEnemy(g, 'boss');
    g.events.push({ t: 'boss' });
  }

  // 적 이동 + 빛 화상
  const grid = buildGrid(g);
  const light = Math.max(0, g.light);
  const dmgMul = g.mods.dmgTakenMul * Math.min(1, 0.5 + (0.5 * g.time) / 90);
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    let sp = e.speed;
    let mx = (dx / d) * sp, my = (dy / d) * sp;
    if (e.type === 'spitter') {
      // 거리 유지: 가까우면 물러나고, 멀면 다가감
      if (d < 140) {
        mx = -mx * 0.7;
        my = -my * 0.7;
      } else if (d < 175) {
        mx = (-dy / d) * sp * 0.5;
        my = (dx / d) * sp * 0.5;
      }
      e.cd -= dt;
      if (e.cd <= 0 && d < 300) {
        e.cd = 2.6;
        const a = Math.atan2(dy, dx);
        g.orbs.push({ x: e.x, y: e.y, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, life: 4, r: 6, dmg: 8 });
        g.events.push({ t: 'spit' });
      }
    } else if (e.type === 'charger') {
      e.modeT -= dt;
      e.cd -= dt;
      if (e.mode === 0 && d < 230 && e.cd <= 0) {
        e.mode = 1;
        e.modeT = 0.7;
      } else if (e.mode === 1) {
        mx = my = 0;
        if (e.modeT <= 0) {
          e.mode = 2;
          e.modeT = 0.65;
          e.dirX = dx / d;
          e.dirY = dy / d;
          g.events.push({ t: 'charge' });
        }
      } else if (e.mode === 2) {
        mx = e.dirX * 270;
        my = e.dirY * 270;
        if (e.modeT <= 0) {
          e.mode = 0;
          e.modeT = 0;
          e.cd = 1.6; // 다음 돌진까지 숨 고르기
        }
      }
    } else if (e.type === 'boss') {
      // 주기적으로 어둠 구슬 고리 발사
      e.cd -= dt;
      if (e.cd <= 0) {
        e.cd = 5;
        const n = 12;
        const off = g.rng() * Math.PI;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * Math.PI * 2;
          g.orbs.push({ x: e.x, y: e.y, vx: Math.cos(a) * 95, vy: Math.sin(a) * 95, life: 5, r: 7, dmg: 10 });
        }
        g.events.push({ t: 'bossring' });
      }
    }
    // 서로 밀어내기 (돌진 중엔 무시)
    if (e.mode !== 2) {
      const nb = query(grid, e.x, e.y, e.r + MAX_R, tmp);
      for (let i = 0; i < nb.length; i++) {
        const o = nb[i];
        if (o === e) continue;
        const ox = e.x - o.x, oy = e.y - o.y;
        const min = e.r + o.r;
        const od2 = ox * ox + oy * oy;
        if (od2 > 0 && od2 < min * min) {
          const od = Math.sqrt(od2);
          const push = ((min - od) / min) * 90;
          mx += (ox / od) * push;
          my += (oy / od) * push;
        }
      }
    }
    e.x += mx * dt;
    e.y += my * dt;
    e.flash = Math.max(0, e.flash - dt);
    if (d < light) {
      e.burn = 1;
      damage(g, e, S.auraDps * dt, 'aura');
    } else e.burn = Math.max(0, e.burn - dt * 3);
    // 접촉 피해
    if (e.hp > 0 && d < e.r + p.r && p.hurtT <= 0) {
      const boss = e.type === 'boss';
      g.light -= e.dmg * dmgMul;
      p.hurtT = (boss ? 1.2 : 0.55) + S.iframeBonus;
      if (boss) {
        p.x += (dx / d) * 80;
        p.y += (dy / d) * 80;
      }
      g.lastHit = { src: e.elite ? 'elite' : e.type, t: g.time };
      g.events.push({ t: 'hurt', dmg: e.dmg, src: e.type });
    }
    // 너무 멀어진 적은 재배치
    if (d > spawnR(g) * 2.2 && e.type !== 'boss') {
      // 플레이어가 달려가는 쪽(적의 반대편)으로 옮김
      const a = Math.atan2(dy, dx) + rand(g, -1, 1);
      e.x = p.x + Math.cos(a) * (spawnR(g) + 60);
      e.y = p.y + Math.sin(a) * (spawnR(g) + 60);
      e.mode = 0;
    }
  }

  // 어둠 구슬
  for (const o of g.orbs) {
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    o.life -= dt;
    const dx = o.x - p.x, dy = o.y - p.y;
    if (dx * dx + dy * dy < (o.r + p.r) ** 2) {
      o.life = 0;
      if (p.hurtT <= 0) {
        g.light -= o.dmg * dmgMul;
        p.hurtT = 0.45 + S.iframeBonus;
        g.lastHit = { src: 'orb', t: g.time };
        g.events.push({ t: 'hurt', dmg: o.dmg, src: 'orb' });
      }
    }
  }

  // 불씨 탄 발사: 가장 가까운 적 k 마리 (정렬 없이 부분 선택)
  g.sparkCd -= dt;
  if (g.sparkCd <= 0 && g.enemies.length) {
    const maxD2 = (Math.max(320, g.viewRadius || 0) * 0.9) ** 2;
    const k = S.sparkCount;
    near.length = 0;
    for (const e of g.enemies) {
      if (e.hp <= 0) continue;
      const d2 = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d2 >= maxD2) continue;
      if (near.length < k) {
        near.push({ e, d2 });
        near.sort((a, b) => a.d2 - b.d2);
      } else if (d2 < near[k - 1].d2) {
        near[k - 1] = { e, d2 };
        near.sort((a, b) => a.d2 - b.d2);
      }
    }
    if (near.length) {
      g.sparkCd = S.sparkCd;
      for (let i = 0; i < k; i++) {
        const t = near[i % near.length].e;
        const a = Math.atan2(t.y - p.y, t.x - p.x) + (i >= near.length ? rand(g, -0.3, 0.3) : 0);
        g.bolts.push({
          x: p.x,
          y: p.y,
          vx: Math.cos(a) * S.sparkSpeed,
          vy: Math.sin(a) * S.sparkSpeed,
          life: S.sparkSpeed > 400 ? 0.8 : 1.3,
          dmg: S.sparkDmg,
          pierce: S.sparkPierce,
          hit: [],
        });
      }
      g.events.push({ t: 'shoot' });
    } else g.sparkCd = 0.1;
  }

  // 탄 이동/충돌
  for (const b of g.bolts) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    const nb = query(grid, b.x, b.y, MAX_R + 4, tmp);
    for (let i = 0; i < nb.length; i++) {
      const e = nb[i];
      if (e.hp <= 0 || b.hit.includes(e.id)) continue;
      if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < (e.r + 4) ** 2) {
        if (b.hit.length < 64) b.hit.push(e.id);
        damage(g, e, b.dmg, 'bolt');
        g.events.push({ t: 'hit' });
        if (S.phoenix) {
          // 불새 탄: 맞은 자리에서 폭발
          const nb2 = query(grid, b.x, b.y, 40 + MAX_R, near);
          for (let j = 0; j < nb2.length; j++) {
            const o = nb2[j];
            if (o !== e && o.hp > 0 && (o.x - b.x) ** 2 + (o.y - b.y) ** 2 < 40 * 40) damage(g, o, b.dmg * 0.5, 'bolt');
          }
          near.length = 0;
          burst(g, b.x, b.y, 4, 60, 160, 1);
        }
        if (b.pierce-- <= 0) {
          b.life = 0;
          break;
        }
      }
    }
  }
  compact(g.bolts, (b) => b.life > 0);

  // 도는 반딧불
  if (S.orbitN > 0) {
    g.orbitAngle += dt * 3.2;
    for (let i = 0; i < S.orbitN; i++) {
      const a = g.orbitAngle + (i / S.orbitN) * Math.PI * 2;
      const ox = p.x + Math.cos(a) * S.orbitR, oy = p.y + Math.sin(a) * S.orbitR;
      const nb = query(grid, ox, oy, MAX_R + 8, tmp);
      for (let j = 0; j < nb.length; j++) {
        const e = nb[j];
        if (e.hp <= 0) continue;
        if ((e.x - ox) ** 2 + (e.y - oy) ** 2 < (e.r + 8) ** 2) {
          const last = g.orbitHits.get(e.id);
          if (last === undefined || g.time - last > 0.45) {
            g.orbitHits.set(e.id, g.time);
            damage(g, e, S.orbitDmg, 'orbit');
          }
        }
      }
      // 반딧불은 어둠 구슬을 지움
      for (const o of g.orbs) if ((o.x - ox) ** 2 + (o.y - oy) ** 2 < (o.r + 9) ** 2) o.life = 0;
    }
    if (g.orbitHits.size > 600) {
      for (const [id, tt] of g.orbitHits) if (g.time - tt > 0.5) g.orbitHits.delete(id);
    }
  }

  // 혜성 꼬리 (진화)
  if (S.comet) {
    if (!g.trail) g.trail = [];
    g.trailT = (g.trailT || 0) - dt;
    if (g.trailT <= 0 && Math.hypot(p.vx, p.vy) > 20) {
      g.trailT = 0.1;
      g.trail.push({ x: p.x, y: p.y, life: 1.2 });
    }
    const cd = 60 * (1 + g.time / TUNE.hpScale) * dt;
    for (const n of g.trail) {
      n.life -= dt;
      const nb = query(grid, n.x, n.y, 26 + MAX_R, tmp);
      for (let i = 0; i < nb.length; i++) {
        const e = nb[i];
        if (e.hp > 0 && (e.x - n.x) ** 2 + (e.y - n.y) ** 2 < (26 + e.r) ** 2) damage(g, e, cd, 'comet');
      }
    }
    compact(g.trail, (n) => n.life > 0);
  }

  // 섬광
  if (S.novaLv > 0) {
    g.novaCd -= dt;
    if (g.novaCd <= 0) {
      g.novaCd = S.novaCd;
      g.novaPulse = { t: 0, r: S.novaRadius, dawn: S.dawn };
      let healed = 0;
      const nb = query(grid, p.x, p.y, S.novaRadius + MAX_R, tmp);
      for (let i = 0; i < nb.length; i++) {
        const e = nb[i];
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (S.novaRadius + e.r) ** 2) {
          damage(g, e, S.novaDmg, 'nova');
          if (S.dawn && healed < 12) healed += 0.8;
          const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
          if (e.type !== 'boss') {
            e.x += ((e.x - p.x) / d) * 26;
            e.y += ((e.y - p.y) / d) * 26;
          }
        }
      }
      for (const o of g.orbs) if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 < S.novaRadius ** 2) o.life = 0;
      if (healed > 0) g.light = Math.min(g.lightMax, g.light + healed);
      g.events.push({ t: 'nova' });
    }
  }
  if (g.novaPulse) {
    g.novaPulse.t += dt;
    if (g.novaPulse.t > 0.35) g.novaPulse = null;
  }

  compact(g.enemies, (e) => e.hp > 0);
  compact(g.orbs, (o) => o.life > 0);
  if (g.orbs.length > 200) g.orbs.splice(0, g.orbs.length - 200);

  // 불씨 줍기
  for (const em of g.embers) {
    const dx = p.x - em.x, dy = p.y - em.y;
    const d = Math.hypot(dx, dy);
    if (d < S.magnet || em.pull) {
      em.pull = true;
      em.pullT += dt;
      const spd = 260 + em.pullT * 400;
      em.x += (dx / (d || 1)) * Math.min(d, spd * dt);
      em.y += (dy / (d || 1)) * Math.min(d, spd * dt);
    } else if (d < light) {
      // 빛 안의 불씨는 천천히 끌려온다 (빛이 클수록 잘 모임)
      const spd = TUNE.driftBase + (light - d) * TUNE.driftK;
      em.x += (dx / d) * spd * dt;
      em.y += (dy / d) * spd * dt;
    }
    if (d < p.r + 6) {
      em.got = true;
      g.xp += em.v * (g.mods.xpMul || 1);
      g.embersGot += em.v;
      g.light = Math.min(g.lightMax, g.light + TUNE.lightPerEmber * em.v);
      g.events.push({ t: 'pickup' });
    }
  }
  compact(g.embers, (e) => !e.got);
  if (g.embers.length > 500) {
    // 너무 많으면 가장 오래된 불씨들을 하나로 합침 (경험치 손실 없음)
    let v = 0;
    const extra = g.embers.length - 450;
    for (let i = 0; i < extra; i++) v += g.embers[i].v;
    g.embers.splice(0, extra);
    g.embers.push({ x: p.x + rand(g, -120, 120), y: p.y + rand(g, -120, 120), v, big: true, pull: false, pullT: 0 });
  }

  // 보물 등잔 (정예 처치 보상)
  for (const c of g.chests) {
    c.t += dt;
    const d2 = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
    if (d2 < (S.magnet * 0.6 + 14) ** 2) {
      c.got = true;
      g.bonusLevels++;
      g.events.push({ t: 'chest' });
    }
  }
  compact(g.chests, (c) => !c.got);

  // 파티클
  for (const q of g.particles) {
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.vx *= 0.92;
    q.vy *= 0.92;
    q.life -= dt;
  }
  compact(g.particles, (q) => q.life > 0);

  // 첫 판 보호: 빛이 40% 아래로 내려가지 않음
  if (graceOn) g.light = Math.max(g.light, LIGHT_DEATH + 0.4 * (g.lightMax - LIGHT_DEATH));

  // 종료 판정 (레벨업보다 먼저)
  if (g.light < LIGHT_DEATH) {
    g.light = LIGHT_DEATH;
    g.state = 'dead';
    g.cause = g.lastHit && g.time - g.lastHit.t < 1 ? g.lastHit.src : 'decay';
    g.events.push({ t: 'dead' });
    return;
  }
  if (!g.endless && g.time >= RUN_LENGTH) {
    // 새벽 정화: 남은 그림자가 모두 새벽빛에 타 버림
    g.dawnBurned = g.enemies.length;
    g.dawnBoss = g.enemies.some((e) => e.type === 'boss');
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      if (i < 60) burst(g, e.x, e.y, 4, 40, 160, 1);
    }
    g.enemies.length = 0;
    g.orbs.length = 0;
    g.killsAtDawn = g.kills;
    g.state = 'won';
    g.events.push({ t: 'won' });
    return;
  }

  // 레벨업 (보물 등잔 보너스 포함)
  if (g.xp >= g.xpNext || g.bonusLevels > 0) {
    if (g.bonusLevels > 0) g.bonusLevels--;
    else {
      g.xp -= g.xpNext;
      g.xpNext = xpFor(g.level + 1);
    }
    g.level++;
    g.choices = rollChoices(g);
    g.state = 'levelup';
    g.events.push({ t: 'levelup' });
  }
}

// 자동 조종 (스크린샷/GIF/테스트용): 가까운 적·구슬을 피하고 불씨 쪽으로
export function botInput(g) {
  const p = g.player;
  let fx = 0, fy = 0;
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 160 * 160) {
      const w = (e.type === 'boss' ? 6 : e.mode === 2 ? 4 : 1) / Math.max(d2, 50);
      fx += dx * w;
      fy += dy * w;
    }
  }
  for (const o of g.orbs) {
    const dx = p.x - o.x, dy = p.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 90 * 90) {
      const w = 2.5 / Math.max(d2, 40);
      fx += dx * w;
      fy += dy * w;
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
  for (const c of g.chests) {
    const d = ((c.x - p.x) ** 2 + (c.y - p.y) ** 2) * 0.5;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  if (best) {
    // 빛이 줄수록 불씨를 더 적극적으로 주우러 감 (사람 플레이에 가깝게)
    const need = 0.012 + 0.03 * Math.max(0, 1 - g.light / g.lightMax);
    const d = Math.sqrt(bd) || 1;
    fx += ((best.x - p.x) / d) * need;
    fy += ((best.y - p.y) / d) * need;
  }
  // 약간 원을 그리며 돌기
  fx += Math.cos(g.time * 0.4) * 0.004;
  fy += Math.sin(g.time * 0.4) * 0.004;
  const l = Math.hypot(fx, fy) || 1;
  return { x: fx / l, y: fy / l };
}

export function botChoose(g) {
  // 진화 우선, 그다음 단순 우선순위
  const pref = ['spark_count', 'orbit', 'nova', 'aura', 'light_max', 'spark_rate', 'spark_dmg', 'speed', 'magnet', 'spark_pierce', 'refill'];
  let bi = 0, bs = 99;
  g.choices.forEach((id, i) => {
    const s = id.startsWith('evo_') ? -1 : pref.indexOf(id);
    if (s < bs) {
      bs = s;
      bi = i;
    }
  });
  return bi;
}
