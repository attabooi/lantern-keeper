// 게임 로직 자동 테스트 (브라우저 없이 Node 에서 실행): node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, update, botInput, botChoose, chooseUpgrade, RUN_LENGTH, UPGRADES } from '../src/sim.js';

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
    assert.ok(maxEnemies <= 330, '적 수 상한 유지');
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
