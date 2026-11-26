// 등불지기 — 게임 로직 (DOM 없음: 브라우저와 Node 테스트에서 모두 실행)

export const RUN_LENGTH = 300; // 초. 버티면 새벽(승리)
export const LIGHT_DEATH = 26; // 빛 반경이 이 아래로 내려가면 꺼짐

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

const ENEMY_TYPES = {
  wisp: { hp: 9, speed: 52, dmg: 7, r: 9, ember: 1, color: 0 },
  runner: { hp: 6, speed: 92, dmg: 5, r: 7, ember: 1, color: 1 },
  brute: { hp: 48, speed: 34, dmg: 14, r: 15, ember: 4, color: 2 },
  boss: { hp: 700, speed: 44, dmg: 22, r: 32, ember: 40, color: 3 },
};

export const UPGRADES = [
  { id: 'spark_count', name: '쌍불씨', desc: '불씨 탄 +1발', max: 4 },
  { id: 'spark_rate', name: '부싯돌', desc: '불씨 탄 발사 속도 +18%', max: 5 },
  { id: 'spark_dmg', name: '뜨거운 심지', desc: '불씨 탄 피해 +30%', max: 5 },
  { id: 'spark_pierce', name: '관통 불꽃', desc: '불씨 탄이 적 1명 더 관통', max: 3 },
  { id: 'orbit', name: '도는 반딧불', desc: '몸 주위를 도는 불꽃 +1', max: 5 },
  { id: 'nova', name: '섬광', desc: '주기적으로 빛 폭발 (레벨마다 강해짐)', max: 5 },
  { id: 'light_max', name: '큰 등잔', desc: '최대 빛 반경 +22', max: 5 },
  { id: 'aura', name: '타오르는 빛', desc: '빛 안의 그림자가 더 빨리 탐', max: 5 },
  { id: 'speed', name: '가벼운 발', desc: '이동 속도 +12%', max: 4 },
  { id: 'magnet', name: '불씨 끌개', desc: '불씨 줍는 거리 +45%', max: 3 },
];
const REFILL = { id: 'refill', name: '기름 붓기', desc: '빛을 최대로 채움', max: Infinity };

export function createGame(seed = 1) {
  const g = {
    seed,
    rng: mulberry32(seed),
    time: 0,
    state: 'play', // play | levelup | dead | won
    player: { x: 0, y: 0, r: 8, vx: 0, vy: 0, hurtT: 0, face: 1 },
    light: 150,
    lightMax: 150,
    lightDecay: 1.5, // 초당 반경 감소
    xp: 0,
    level: 1,
    xpNext: 4,
    kills: 0,
    lv: {}, // 업그레이드 레벨
    sparkCd: 0,
    novaCd: 2,
    novaPulse: null,
    orbitAngle: 0,
    orbitHits: new Map(),
    enemies: [],
    bolts: [],
    embers: [],
    particles: [],
    spawnAcc: 0,
    bossSpawned: [false, false],
    choices: [],
    events: [],
    nextId: 1,
    viewRadius: 420, // 스폰 거리 계산용 (렌더러가 갱신)
  };
  for (const u of UPGRADES) g.lv[u.id] = 0;
  // 시작하자마자 어둠 속 눈들이 보이도록 첫 무리를 가까이 배치
  for (let i = 0; i < 8; i++) spawnEnemy(g, 'wisp', 200 + i * 12);
  return g;
}

// ---- 파생 스탯 ----
export function stats(g) {
  const L = g.lv;
  return {
    sparkCount: 1 + L.spark_count,
    sparkCd: 0.85 / (1 + 0.18 * L.spark_rate),
    sparkDmg: 9 * (1 + 0.3 * L.spark_dmg),
    sparkPierce: L.spark_pierce,
    orbitN: L.orbit,
    orbitDmg: 7 + 2 * L.orbit,
    novaLv: L.nova,
    novaDmg: 14 + 8 * L.nova,
    novaRadius: 90 + 18 * L.nova,
    novaCd: Math.max(1.6, 3.6 - 0.35 * L.nova),
    auraDps: 3 + 3.5 * L.aura,
    speed: 125 * (1 + 0.12 * L.speed),
    magnet: 42 * (1 + 0.45 * L.magnet),
  };
}

function rand(g, a, b) {
  return a + (b - a) * g.rng();
}

function spawnEnemy(g, type, dist) {
  const T = ENEMY_TYPES[type];
  const ang = rand(g, 0, Math.PI * 2);
  const d = dist || g.viewRadius + 40 + rand(g, 0, 60);
  const scale = 1 + g.time / 110; // 시간 지날수록 단단해짐
  g.enemies.push({
    id: g.nextId++,
    type,
    x: g.player.x + Math.cos(ang) * d,
    y: g.player.y + Math.sin(ang) * d,
    r: T.r,
    hp: T.hp * (type === 'boss' ? 1 + g.time / 200 : scale),
    maxHp: T.hp * (type === 'boss' ? 1 + g.time / 200 : scale),
    speed: T.speed * (1 + Math.min(0.35, g.time / 600)),
    dmg: T.dmg,
    ember: T.ember,
    flash: 0,
    burn: 0,
  });
}

function spawnRate(t) {
  // 초당 스폰 수: 0.9 → 5분에 ~7
  return 1.5 + t * 0.01 + (t / 100) ** 2 * 0.55;
}

function pickType(g) {
  const t = g.time;
  const r = g.rng();
  if (t > 110 && r < 0.12 + t / 3000) return 'brute';
  if (t > 45 && r < 0.45) return 'runner';
  return 'wisp';
}

function damage(g, e, amt, kind) {
  if (e.hp <= 0) return;
  e.hp -= amt;
  if (kind !== 'aura') e.flash = 0.08;
  if (e.hp <= 0) killEnemy(g, e);
}

function killEnemy(g, e) {
  g.kills++;
  const n = e.type === 'boss' ? 12 : e.ember > 1 ? 3 : 1;
  for (let i = 0; i < n; i++) {
    g.embers.push({
      x: e.x + rand(g, -e.r, e.r),
      y: e.y + rand(g, -e.r, e.r),
      v: e.ember / n,
      big: e.ember / n > 1,
    });
  }
  if (g.particles.length < 400) {
    for (let i = 0; i < 6; i++) {
      const a = rand(g, 0, Math.PI * 2);
      const s = rand(g, 30, 120);
      g.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(g, 0.25, 0.6) });
    }
  }
  g.events.push({ t: e.type === 'boss' ? 'bosskill' : 'kill' });
}

function rollChoices(g) {
  const pool = UPGRADES.filter((u) => g.lv[u.id] < u.max);
  const out = [];
  while (out.length < 3 && pool.length) {
    const i = Math.floor(g.rng() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  while (out.length < 3) out.push(REFILL);
  return out.map((u) => u.id);
}

export function upgradeInfo(id) {
  return id === 'refill' ? REFILL : UPGRADES.find((u) => u.id === id);
}

export function chooseUpgrade(g, idx) {
  if (g.state !== 'levelup') return false;
  const id = g.choices[idx];
  if (!id) return false;
  if (id === 'refill') g.light = g.lightMax;
  else {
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

// ---- 공간 격자 (충돌 판정 가속) ----
const CELL = 48;
function buildGrid(enemies) {
  const grid = new Map();
  for (const e of enemies) {
    const k = ((Math.floor(e.x / CELL) * 73856093) ^ (Math.floor(e.y / CELL) * 19349663)) | 0;
    let b = grid.get(k);
    if (!b) grid.set(k, (b = []));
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
      const b = grid.get(((cx * 73856093) ^ (cy * 19349663)) | 0);
      if (b) for (const e of b) out.push(e);
    }
  return out;
}

const tmp = [];

// input: { x, y } 이동 방향 (-1..1)
export function update(g, dt, input) {
  if (g.state !== 'play') return;
  dt = Math.min(dt, 0.05);
  g.time += dt;
  const S = stats(g);
  const p = g.player;

  // 이동
  let ix = input?.x || 0, iy = input?.y || 0;
  const il = Math.hypot(ix, iy);
  if (il > 1) { ix /= il; iy /= il; }
  p.vx = ix * S.speed;
  p.vy = iy * S.speed;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (Math.abs(ix) > 0.1) p.face = Math.sign(ix);
  p.hurtT = Math.max(0, p.hurtT - dt);

  // 빛 감소
  g.light -= g.lightDecay * (1 + g.time / 400) * dt;

  // 스폰
  g.spawnAcc += spawnRate(g.time) * dt;
  while (g.spawnAcc >= 1) {
    g.spawnAcc -= 1;
    if (g.enemies.length < 320) spawnEnemy(g, pickType(g));
  }
  const bossTimes = [150, 270];
  bossTimes.forEach((bt, i) => {
    if (!g.bossSpawned[i] && g.time >= bt) {
      g.bossSpawned[i] = true;
      spawnEnemy(g, 'boss');
      g.events.push({ t: 'boss' });
    }
  });

  // 적 이동 + 빛 화상
  const grid = buildGrid(g.enemies);
  const light = Math.max(0, g.light);
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    let mx = (dx / d) * e.speed, my = (dy / d) * e.speed;
    // 서로 밀어내기
    for (const o of query(grid, e.x, e.y, e.r * 2, tmp)) {
      if (o === e) continue;
      const ox = e.x - o.x, oy = e.y - o.y;
      const od = Math.hypot(ox, oy);
      const min = e.r + o.r;
      if (od > 0 && od < min) {
        const push = ((min - od) / min) * 90;
        mx += (ox / od) * push;
        my += (oy / od) * push;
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
      g.light -= e.dmg;
      p.hurtT = 0.55;
      g.events.push({ t: 'hurt' });
    }
    // 너무 멀어진 적은 재배치
    if (d > g.viewRadius * 2.2 && e.type !== 'boss') {
      const a = Math.atan2(-dy, -dx) + Math.PI + rand(g, -1, 1);
      e.x = p.x + Math.cos(a) * (g.viewRadius + 60);
      e.y = p.y + Math.sin(a) * (g.viewRadius + 60);
    }
  }

  // 불씨 탄 발사
  g.sparkCd -= dt;
  if (g.sparkCd <= 0 && g.enemies.length) {
    g.sparkCd = S.sparkCd;
    const targets = g.enemies
      .filter((e) => e.hp > 0)
      .map((e) => ({ e, d: (e.x - p.x) ** 2 + (e.y - p.y) ** 2 }))
      .filter((t) => t.d < (g.viewRadius * 0.9) ** 2)
      .sort((a, b) => a.d - b.d);
    if (targets.length) {
      for (let i = 0; i < S.sparkCount; i++) {
        const t = targets[i % targets.length].e;
        const a = Math.atan2(t.y - p.y, t.x - p.x) + (i >= targets.length ? rand(g, -0.3, 0.3) : 0);
        g.bolts.push({
          x: p.x, y: p.y, vx: Math.cos(a) * 340, vy: Math.sin(a) * 340,
          life: 1.3, dmg: S.sparkDmg, pierce: S.sparkPierce, hit: new Set(),
        });
      }
      g.events.push({ t: 'shoot' });
    }
  }

  // 탄 이동/충돌
  for (const b of g.bolts) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    for (const e of query(grid, b.x, b.y, 20, tmp)) {
      if (e.hp <= 0 || b.hit.has(e.id)) continue;
      if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < (e.r + 4) ** 2) {
        b.hit.add(e.id);
        damage(g, e, b.dmg, 'bolt');
        g.events.push({ t: 'hit' });
        if (b.pierce-- <= 0) { b.life = 0; break; }
      }
    }
  }
  g.bolts = g.bolts.filter((b) => b.life > 0);

  // 도는 반딧불
  if (S.orbitN > 0) {
    g.orbitAngle += dt * 3.2;
    for (let i = 0; i < S.orbitN; i++) {
      const a = g.orbitAngle + (i / S.orbitN) * Math.PI * 2;
      const ox = p.x + Math.cos(a) * 54, oy = p.y + Math.sin(a) * 54;
      for (const e of query(grid, ox, oy, 24, tmp)) {
        if (e.hp <= 0) continue;
        if ((e.x - ox) ** 2 + (e.y - oy) ** 2 < (e.r + 8) ** 2) {
          const last = g.orbitHits.get(e.id) || -9;
          if (g.time - last > 0.45) {
            g.orbitHits.set(e.id, g.time);
            damage(g, e, S.orbitDmg, 'orbit');
          }
        }
      }
    }
    if (g.orbitHits.size > 600) g.orbitHits.clear();
  }

  // 섬광
  if (S.novaLv > 0) {
    g.novaCd -= dt;
    if (g.novaCd <= 0) {
      g.novaCd = S.novaCd;
      g.novaPulse = { t: 0, r: S.novaRadius };
      for (const e of query(grid, p.x, p.y, S.novaRadius, tmp)) {
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (S.novaRadius + e.r) ** 2) {
          damage(g, e, S.novaDmg, 'nova');
          const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
          if (e.type !== 'boss') { e.x += ((e.x - p.x) / d) * 26; e.y += ((e.y - p.y) / d) * 26; }
        }
      }
      g.events.push({ t: 'nova' });
    }
  }
  if (g.novaPulse) {
    g.novaPulse.t += dt;
    if (g.novaPulse.t > 0.35) g.novaPulse = null;
  }

  g.enemies = g.enemies.filter((e) => e.hp > 0);

  // 불씨 줍기
  for (const em of g.embers) {
    const dx = p.x - em.x, dy = p.y - em.y;
    const d = Math.hypot(dx, dy);
    if (d < S.magnet || em.pull) {
      em.pull = true;
      const sp = 260 + (em.pullT = (em.pullT || 0) + dt) * 400;
      em.x += (dx / (d || 1)) * Math.min(d, sp * dt);
      em.y += (dy / (d || 1)) * Math.min(d, sp * dt);
    }
    if (d < p.r + 6) {
      em.got = true;
      g.xp += em.v;
      g.light = Math.min(g.lightMax, g.light + 2.2 * em.v);
      g.events.push({ t: 'pickup' });
    }
  }
  g.embers = g.embers.filter((e) => !e.got);
  if (g.embers.length > 500) g.embers.splice(0, g.embers.length - 500);

  // 파티클
  for (const q of g.particles) {
    q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92; q.life -= dt;
  }
  g.particles = g.particles.filter((q) => q.life > 0);

  // 레벨업
  if (g.xp >= g.xpNext) {
    g.xp -= g.xpNext;
    g.level++;
    g.xpNext = Math.round(4 + g.level * 2.2 + (g.level / 8) ** 2 * 3);
    g.choices = rollChoices(g);
    g.state = 'levelup';
    g.events.push({ t: 'levelup' });
    return;
  }

  // 종료 판정
  if (g.light < LIGHT_DEATH) {
    g.light = LIGHT_DEATH;
    g.state = 'dead';
    g.events.push({ t: 'dead' });
  } else if (g.time >= RUN_LENGTH) {
    g.state = 'won';
    g.events.push({ t: 'won' });
  }
}

// 자동 조종 (스크린샷/GIF/테스트용): 가까운 적을 피하고 불씨 쪽으로
export function botInput(g) {
  const p = g.player;
  let fx = 0, fy = 0;
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 160 * 160) {
      const w = (e.type === 'boss' ? 6 : 1) / Math.max(d2, 50);
      fx += dx * w; fy += dy * w;
    }
  }
  let best = null, bd = 1e12;
  for (const em of g.embers) {
    const d = (em.x - p.x) ** 2 + (em.y - p.y) ** 2;
    if (d < bd) { bd = d; best = em; }
  }
  if (best) {
    const d = Math.sqrt(bd) || 1;
    fx += ((best.x - p.x) / d) * 0.012;
    fy += ((best.y - p.y) / d) * 0.012;
  }
  // 약간 원을 그리며 돌기
  fx += Math.cos(g.time * 0.4) * 0.004;
  fy += Math.sin(g.time * 0.4) * 0.004;
  const l = Math.hypot(fx, fy) || 1;
  return { x: fx / l, y: fy / l };
}

export function botChoose(g) {
  // 단순 우선순위
  const pref = ['spark_count', 'orbit', 'nova', 'aura', 'light_max', 'spark_rate', 'spark_dmg', 'speed', 'magnet', 'spark_pierce', 'refill'];
  let bi = 0, bs = 99;
  g.choices.forEach((id, i) => {
    const s = pref.indexOf(id);
    if (s < bs) { bs = s; bi = i; }
  });
  return bi;
}
