// 홍보용 스크린샷·커버·GIF 프레임 자동 캡처: node tools/capture.mjs
// 결과: promo/*.png, promo/frames/*.png (+ frames.json). GIF 는 tools/make_gif.py 로 합침.
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, sleep } from './cdp.mjs';

const OUT = path.resolve('promo');
fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;

async function shot(name, { width, height, mobile = false, query = '', wait = 1500, prep }) {
  const page = await launch({ width, height, mobile });
  try {
    await page.goto(base + query);
    if (prep) await prep(page);
    await sleep(wait);
    await page.screenshot(path.join(OUT, name));
    console.log('saved', name);
  } finally {
    await page.close();
  }
}

// 게임플레이 스크린샷 (16:9)
await shot('screenshot-1.png', { width: 1280, height: 720, query: '?autoplay=1&seed=3&warp=55' });
await shot('screenshot-2.png', { width: 1280, height: 720, query: '?autoplay=1&seed=4&warp=152', wait: 2500 });
await shot('screenshot-3.png', { width: 1280, height: 720, query: '?autoplay=1&seed=1&warp=230' });
await shot('screenshot-title.png', { width: 1280, height: 720, query: '' , wait: 2500 });
// 레벨업 선택 화면
await shot('screenshot-levelup.png', {
  width: 1280, height: 720, query: '?seed=2&warp=70', wait: 300,
  prep: async (p) => {
    await p.eval(`document.getElementById('start').click()`);
    await sleep(600);
    await p.eval(`__lk.game.xp = __lk.game.xpNext`); // 다음 프레임에 레벨업 발생
    await sleep(800);
  },
});
// 모바일
await shot('mobile-landscape.png', { width: 844, height: 390, mobile: true, query: '?autoplay=1&seed=5&warp=120' });
await shot('mobile-portrait.png', { width: 390, height: 844, mobile: true, query: '?autoplay=1&seed=5&warp=120' });
// 포털 커버 (타이틀 화면): CrazyGames 1920x1080 / 800x1200 / 800x800, itch.io 630x500
await shot('cover-1920x1080.png', { width: 1920, height: 1080, query: '?cover=1', wait: 2500 });
await shot('cover-800x1200.png', { width: 800, height: 1200, query: '?cover=1', wait: 2500 });
await shot('cover-800x800.png', { width: 800, height: 800, query: '?cover=1', wait: 2500 });
await shot('cover-630x500.png', { width: 630, height: 500, query: '?cover=1', wait: 2500 });
// 영어 커버 (해외 포털 CTR 용)
await shot('cover-en-1920x1080.png', { width: 1920, height: 1080, query: '?cover=en', wait: 2500 });
await shot('cover-en-800x1200.png', { width: 800, height: 1200, query: '?cover=en', wait: 2500 });
await shot('cover-en-800x800.png', { width: 800, height: 800, query: '?cover=en', wait: 2500 });
await shot('cover-en-630x500.png', { width: 630, height: 500, query: '?cover=en', wait: 2500 });

// GIF 프레임: 640x360, 가능한 빨리 연속 캡처하고 실제 시각 기록
{
  const page = await launch({ width: 640, height: 360 });
  try {
    await page.goto(base + '?autoplay=1&seed=4&warp=146');
    await sleep(800);
    const times = [];
    const t0 = Date.now();
    let i = 0;
    while (Date.now() - t0 < 8000) {
      const f = path.join(OUT, 'frames', `f${String(i).padStart(4, '0')}.png`);
      await page.screenshot(f);
      times.push(Date.now() - t0);
      i++;
      await sleep(40);
    }
    fs.writeFileSync(path.join(OUT, 'frames', 'frames.json'), JSON.stringify(times));
    console.log('frames', i);
  } finally {
    await page.close();
  }
}
server.close();
