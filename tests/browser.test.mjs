// 실제 브라우저(headless Chrome/Edge)에서 게임이 에러 없이 N초 도는지 확인.
// 브라우저가 없는 환경(CI 등)에서는 건너뜀.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../tools/serve.mjs';
import { launch, findBrowser, sleep } from '../tools/cdp.mjs';

const SECONDS = Number(process.env.SMOKE_SECONDS || 15);

for (const vp of [
  { name: 'PC 1280x720', width: 1280, height: 720, mobile: false },
  { name: '폰 가로 844x390', width: 844, height: 390, mobile: true },
  { name: '폰 세로 390x844', width: 390, height: 844, mobile: true },
]) {
  test(`브라우저 스모크: ${vp.name} 에서 ${SECONDS}초 자동 플레이 동안 에러 0`, { skip: !findBrowser() && '브라우저 없음', timeout: 60000 + SECONDS * 1000 }, async () => {
    const server = await startServer(0);
    const port = server.address().port;
    const page = await launch(vp);
    const consoleErrors = [];
    page.on((m) => {
      if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(JSON.stringify(m.params.args.map((a) => a.value)));
    });
    try {
      await page.goto(`http://127.0.0.1:${port}/?autoplay=1&seed=3`);
      await sleep(SECONDS * 1000);
      const dbg = await page.eval('JSON.stringify(window.__lk)').then(JSON.parse);
      assert.deepEqual(dbg.errors, [], '게임 내부 에러');
      assert.deepEqual(consoleErrors, [], '콘솔 에러');
      assert.ok(dbg.frames > SECONDS * 20, `프레임이 돌아야 함 (frames=${dbg.frames})`);
      assert.ok(dbg.steps > SECONDS * 40, `시뮬레이션이 진행돼야 함 (steps=${dbg.steps})`);

      // 사람 플레이 경로: 타이틀 → 시작 버튼 → 레벨업 카드 클릭
      await page.goto(`http://127.0.0.1:${port}/?seed=1`);
      await sleep(500);
      await page.eval(`document.getElementById('start').click()`);
      const t0 = Date.now();
      let lv = false;
      const dirs = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
      let k = 0;
      while (Date.now() - t0 < 25000) {
        // 키보드로 사각형을 그리며 이동 (불씨 줍기)
        const code = dirs[k++ % 4];
        await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' }))`);
        await sleep(300);
        await page.eval(`window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' }))`);
        lv = await page.eval(`!document.getElementById('levelup').classList.contains('hidden')`);
        if (lv) break;
      }
      assert.ok(lv, '25초 안에 레벨업 창이 떠야 함');
      await sleep(450);
      await page.eval(`document.querySelector('#cards .card').click()`);
      await sleep(300);
      const hidden = await page.eval(`document.getElementById('levelup').classList.contains('hidden')`);
      assert.ok(hidden, '카드를 누르면 게임으로 돌아와야 함');
      const dbg2 = await page.eval('JSON.stringify(window.__lk)').then(JSON.parse);
      assert.deepEqual(dbg2.errors, []);
    } finally {
      await page.close();
      server.close();
    }
  });
}
