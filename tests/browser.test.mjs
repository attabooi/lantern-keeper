// 실제 브라우저(headless Chrome/Edge)에서 게임이 에러 없이 도는지, 핵심 화면 흐름이 동작하는지 확인.
// 브라우저가 없는 환경(CI 등)에서는 건너뜀.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../tools/serve.mjs';
import { launch, findBrowser, sleep } from '../tools/cdp.mjs';

const SECONDS = Number(process.env.SMOKE_SECONDS || 12);
const skip = !findBrowser() && '브라우저 없음';

async function withPage(vp, fn) {
  const server = await startServer(0);
  const port = server.address().port;
  const page = await launch(vp);
  const consoleErrors = [];
  const external = [];
  page.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.text + ' ' + (m.params.exceptionDetails.exception?.description || ''));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(JSON.stringify(m.params.args.map((a) => a.value)));
    if (m.method === 'Network.requestWillBeSent') {
      const u = m.params.request.url;
      if (!/^(https?:\/\/(127\.0\.0\.1|localhost)|data:|blob:|about:)/.test(u)) external.push(u);
    }
  });
  await page.send('Network.enable');
  try {
    await fn(page, `http://127.0.0.1:${port}/`);
    assert.deepEqual(consoleErrors, [], '콘솔 에러');
    assert.deepEqual(external, [], '외부 네트워크 요청 (포털 요건: 0)');
  } finally {
    await page.close();
    server.close();
  }
}
const dbg = (page) => page.eval('JSON.stringify(window.__lk)').then(JSON.parse);
const scr = (page) => page.eval('__lk.screen');

for (const vp of [
  { name: 'PC 1280x720', width: 1280, height: 720, mobile: false },
  { name: '폰 가로 844x390', width: 844, height: 390, mobile: true },
  { name: '폰 세로 390x844', width: 390, height: 844, mobile: true },
]) {
  test(`브라우저 스모크: ${vp.name} 에서 ${SECONDS}초 자동 플레이 동안 에러 0`, { skip, timeout: 60000 + SECONDS * 1000 }, async () => {
    await withPage(vp, async (page, base) => {
      await page.goto(`${base}?autoplay=1&seed=3`);
      await sleep(SECONDS * 1000);
      const d = await dbg(page);
      assert.deepEqual(d.errors, [], '게임 내부 에러');
      assert.ok(d.frames > SECONDS * 20, `프레임이 돌아야 함 (frames=${d.frames})`);
      assert.ok(d.steps > SECONDS * 40, `시뮬레이션이 진행돼야 함 (steps=${d.steps})`);
    });
  });
}

test('첫 방문: 타이틀 없이 준비 화면 → 방향키 입력이 곧 시작 → 레벨업 카드 → 사망 → 결과 화면', { skip, timeout: 90000 }, async () => {
  await withPage({ width: 1280, height: 720 }, async (page, base) => {
    await page.goto(`${base}?seed=1&lang=en`);
    await sleep(400);
    assert.equal(await scr(page), 'ready', '첫 방문은 준비 화면');
    assert.equal(await page.eval(`document.getElementById('title').classList.contains('hidden')`), true);
    // 첫 입력 = 시작
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await sleep(300);
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
    assert.equal(await scr(page), 'play', '방향키로 바로 시작');
    // 레벨업
    let lv = false;
    for (let i = 0; i < 60 && !lv; i++) {
      await sleep(250);
      lv = (await scr(page)) === 'levelup';
    }
    assert.ok(lv, '레벨업 창이 떠야 함');
    await sleep(600);
    await page.eval(`document.querySelector('#cards .card').click()`);
    await sleep(200);
    assert.equal(await scr(page), 'play', '카드를 고르면 게임으로');
    // 사망 → 결과 화면 (영어 문구)
    await page.eval(`(() => { const g = __lk.game; g.grace = 0; g.light = 0; })()`);
    await sleep(500);
    assert.equal(await scr(page), 'end');
    const title = await page.eval(`document.getElementById('endTitle').textContent`);
    assert.match(title, /light|Dawn/i, `영어 결과 제목: ${title}`);
    const body = await page.eval('document.body.innerText');
    assert.ok(!/[가-힣]/.test(body.replace('한국어', '')), '영어 모드에서 한국어가 보이면 안 됨');
    // 잠금(0.8초) 뒤 Enter → 다시 시작
    await sleep(900);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    await sleep(400);
    assert.equal(await scr(page), 'play', 'Enter 로 한 판 더');
    const save = await page.eval(`JSON.stringify(__lk.save)`).then(JSON.parse);
    assert.equal(save.best.runs, 1, '판 수 기록');
    assert.ok(save.shards >= 1, '불씨 조각 적립');
    const d = await dbg(page);
    assert.deepEqual(d.errors, []);
  });
});

test('재방문: 타이틀 허브 → 공방에서 구매 → 언어 전환 → 다시 불러와도 유지', { skip, timeout: 90000 }, async () => {
  await withPage({ width: 844, height: 390, mobile: true }, async (page, base) => {
    await page.goto(`${base}?seed=2`);
    await page.eval(`localStorage.setItem('lk_save', JSON.stringify({ best: { runs: 3, time: 100, wins: 0 }, shards: 50, levels: {} }))`);
    await page.goto(`${base}?seed=2&lang=ko`);
    await sleep(400);
    assert.equal(await scr(page), 'title');
    await page.eval(`document.getElementById('shopBtn').click()`);
    await sleep(200);
    assert.equal(await scr(page), 'shop');
    await page.eval(`document.querySelector('#shopItems button:not([disabled])').click()`);
    const save = await page.eval(`JSON.stringify(__lk.save)`).then(JSON.parse);
    assert.ok(save.shards < 50, '구매하면 조각이 줄어듦');
    await page.eval(`document.getElementById('shopClose').click()`);
    await page.eval(`document.getElementById('langBtn').click()`);
    assert.equal(await page.eval(`document.getElementById('start').textContent`), 'Play');
    await page.goto(`${base}?seed=2`);
    await sleep(300);
    assert.equal(await page.eval(`document.getElementById('start').textContent`), 'Play', '고른 언어가 저장됨');
    const s2 = await page.eval(`JSON.stringify(__lk.save)`).then(JSON.parse);
    assert.ok(Object.values(s2.levels).some((v) => v > 0), '구매가 저장됨');
    const d = await dbg(page);
    assert.deepEqual(d.errors, []);
  });
});
