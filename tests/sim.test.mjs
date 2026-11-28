// 게임 로직 자동 테스트 (브라우저 없이 Node 에서 실행): node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, update, botInput, botChoose, chooseUpgrade, reroll, revive, continueEndless, RUN_LENGTH, UPGRADES, MAX_ENEMIES, EVOLUTIONS, EVO_SUB_LEVEL } from '../src/sim.js';
import { metaMods, runReward, costOf, buy, emptyLevels, META_UPGRADES } from '../src/meta.js';

function finite(g) {
  const p = g.player;
  if (![p.x, p.y, g.light, g.xp, g.time].every(Number.isFinite)) return false;
  for (const e of g.enemies) if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.hp)) return false;
  return true;
}

function runBot(seed, maxSeconds = RUN_LENGTH + 5) {
  const g = createGame(seed);
  const dt = 1 / 60;
  let maxEnemies = 0, levelups = 0;
  while (g.time < maxSeconds && (g.state === 'play' || g.state === 'levelup')) {
    if (g.state === 'levelup') {
      levelups++;
      assert.equal(g.choices.length, 3, '선택지는 항상 3개');
      assert.ok(chooseUpgrade(g, botChoose(g)));
    }
    update(g, dt, botInput(g));
    g.events.length = 0;
    maxEnemies = Math.max(maxEnemies, g.enemies.length);
    assert.ok(finite(g), `NaN 발생 (seed ${seed}, t=${g.time.toFixed(2)})`);
  }
  return { g, maxEnemies, levelups };
}

test('게임 루프가 에러 없이 끝까지(사망 또는 새벽) 돈다 — 시드 8개', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const { g, maxEnemies, levelups } = runBot(seed);
    assert.ok(g.state === 'dead' || g.state === 'won', `판이 끝나야 함 (state=${g.state})`);
    assert.ok(maxEnemies <= MAX_ENEMIES + 60, `적 수 상한 유지 (${maxEnemies})`);
    assert.ok(levelups >= 3, '최소 3번은 레벨업');
    assert.ok(g.kills > 20);
  }
});

test('5분 안에 핵심 재미: 첫 레벨업이 20초 안에 온다', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const g = createGame(seed);
    while (g.state === 'play' && g.time < 60) update(g, 1 / 60, botInput(g));
    assert.equal(g.state, 'levelup', `seed ${seed}`);
    assert.ok(g.time < 20, `첫 레벨업 ${g.time.toFixed(1)}초`);
  }
});

test('가만히 서 있으면 결국 빛이 꺼진다 (게임오버가 존재)', () => {
  const g = createGame(1);
  while ((g.state === 'play' || g.state === 'levelup') && g.time < RUN_LENGTH) {
    if (g.state === 'levelup') chooseUpgrade(g, 0);
    update(g, 1 / 60, { x: 0, y: 0 });
  }
  assert.equal(g.state, 'dead');
});

test('같은 시드는 같은 결과 (재현 가능)', () => {
  const a = runBot(42, 60).g, b = runBot(42, 60).g;
  assert.equal(a.kills, b.kills);
  assert.equal(a.player.x, b.player.x);
});

test('업그레이드는 최대 레벨을 넘지 않고, 다 찍으면 기름 붓기가 나온다', () => {
  const g = createGame(5);
  for (let i = 0; i < 80; i++) {
    g.state = 'levelup';
    g.choices = ['refill', 'refill', 'refill'];
    // 강제로 모든 업그레이드를 한 단계씩
    const u = UPGRADES[i % UPGRADES.length];
    if (g.lv[u.id] < u.max) {
      g.choices[0] = u.id;
    }
    chooseUpgrade(g, 0);
  }
  for (const u of UPGRADES) assert.ok(g.lv[u.id] <= u.max, u.id);
});

test('봇 기준 밸런스: 너무 쉽지도(전부 승리) 너무 어렵지도(전부 2분 전 사망) 않다', () => {
  const results = [];
  for (let seed = 11; seed <= 20; seed++) results.push(runBot(seed).g);
  const wins = results.filter((g) => g.state === 'won').length;
  const avg = results.reduce((s, g) => s + g.time, 0) / results.length;
  console.log(`  봇 10판: 승리 ${wins}, 평균 생존 ${avg.toFixed(0)}초`);
  assert.ok(wins < 10, '봇이 전부 이기면 너무 쉬움');
  assert.ok(avg > 120, '평균 생존 2분 이상');
});

test('부활: 죽은 뒤 빛 60% 로 이어지고 주변 적이 밀려난다', () => {
  const g = createGame(3);
  while (g.state === 'play' || g.state === 'levelup') {
    if (g.state === 'levelup') chooseUpgrade(g, 0);
    update(g, 1 / 60, { x: 0, y: 0 });
  }
  assert.equal(g.state, 'dead');
  assert.ok(revive(g));
  assert.equal(g.state, 'play');
  assert.ok(g.light >= g.lightMax * 0.6 - 1e-9);
  for (const e of g.enemies) if (e.type !== 'boss') assert.ok(Math.hypot(e.x - g.player.x, e.y - g.player.y) >= 160);
  assert.equal(revive(g), false, '살아 있을 땐 부활 불가');
});

test('다시 뽑기: 횟수만큼만 가능하고 선택지가 3개 유지된다', () => {
  const g = createGame(4, { rerolls: 2 });
  while (g.state !== 'levelup') update(g, 1 / 60, botInput(g));
  assert.ok(reroll(g));
  assert.equal(g.choices.length, 3);
  assert.ok(reroll(g));
  assert.equal(reroll(g), false);
});

test('진화: 주 강화 최대 + 보조 2레벨이면 다음 레벨업에 진화 카드가 나온다', () => {
  for (const ev of EVOLUTIONS) {
    const g = createGame(9);
    g.lv[ev.main] = UPGRADES.find((u) => u.id === ev.main).max;
    g.lv[ev.sub] = EVO_SUB_LEVEL;
    g.xp = g.xpNext;
    while (g.state !== 'levelup') update(g, 1 / 60, { x: 0, y: 0 });
    assert.ok(g.choices.includes(ev.id), `${ev.id} 등장`);
    chooseUpgrade(g, g.choices.indexOf(ev.id));
    assert.ok(g.evo[ev.id]);
    // 진화 후 30초 동안 에러 없이 진행
    const t0 = g.time;
    while ((g.state === 'play' || g.state === 'levelup') && g.time < t0 + 30) {
      if (g.state === 'levelup') chooseUpgrade(g, 0);
      update(g, 1 / 60, botInput(g));
    }
  }
});

test('무한 모드: 새벽 이후 계속하면 시간 제한 없이 진행되고 보스가 주기적으로 나온다', () => {
  const g = createGame(5);
  g.time = RUN_LENGTH - 0.01;
  g.light = g.lightMax;
  update(g, 1 / 60, { x: 0, y: 0 });
  assert.equal(g.state, 'won');
  assert.ok(continueEndless(g));
  let bosses = 0;
  g.light = 9999;
  g.lightMax = 9999;
  while (g.state === 'play' || g.state === 'levelup') {
    if (g.state === 'levelup') chooseUpgrade(g, 0);
    update(g, 1 / 60, { x: 0, y: 0 });
    for (const e of g.events) if (e.t === 'boss') bosses++;
    g.events.length = 0;
    if (g.time > RUN_LENGTH + 200) break;
  }
  assert.notEqual(g.state, 'won');
  assert.ok(bosses >= 2, `보스 ${bosses}`);
});

test('메타 진행: 비용은 오르고, 효과가 게임에 반영되며, 보상은 성과에 비례한다', () => {
  const L = emptyLevels();
  for (const u of META_UPGRADES) {
    let prev = 0;
    for (let l = 0; l < u.max; l++) {
      const c = costOf(u.id, l);
      assert.ok(c >= prev && Number.isFinite(c));
      prev = c;
    }
    assert.equal(costOf(u.id, u.max), Infinity);
  }
  const st = { shards: 1000, levels: { ...L } };
  assert.ok(buy(st, 'm_light'));
  assert.equal(st.levels.m_light, 1);
  const g = createGame(1, metaMods(st.levels));
  assert.equal(g.lightMax, 150 + 10);
  const lo = runReward({ time: 60, bossKills: 0, kills: 80, won: false });
  const hi = runReward({ time: 300, bossKills: 2, kills: 1500, won: true });
  assert.ok(hi > lo && lo >= 1);
  // 무한 모드 보상 상한: 15분을 버텨도 새벽 보상 + 최대 40 (공방을 한 판에 다 사는 구멍 방지)
  const endless = runReward({ time: 300 + 900, bossKills: 2, kills: 99999, killsAtDawn: 1500, won: true });
  assert.ok(endless <= hi + 40, `무한 모드 보상 ${endless} <= ${hi + 40}`);
  const poor = { shards: 0, levels: { ...L } };
  assert.equal(buy(poor, 'm_light'), false);
});

test('첫 판 보상으로 공방에서 무언가 살 수 있다 (2분 버티면)', () => {
  const r = runReward({ time: 120, bossKills: 0, kills: 150, won: false });
  const cheapest = Math.min(...META_UPGRADES.map((u) => costOf(u.id, 0)));
  assert.ok(r >= cheapest, `보상 ${r} >= 최저가 ${cheapest}`);
});
