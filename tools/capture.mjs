// 홍보 소재 자동 생성: node tools/capture.mjs [shots|covers|gif|video|all]
// 결과: promo/*.png, promo/frames/*.png(+frames.json → python tools/make_gif.py), promo/*.mp4
// 포털 규격:
//  - CrazyGames 커버 1920x1080 / 800x1200 / 800x800, 제목 외 글자 금지 → cover-en-*.png
//  - CrazyGames 미리보기 영상: 15~20초, 1080p 가로 + 세로(2:3), 첫 프레임 = 커버, 소리 없음 → preview-*.mp4
//  - Poki 썸네일: 1:1, 글자 없음 → poki-thumb-*.png, 움직이는 썸네일 1:1 4~6초 mp4 → poki-thumb-1080.mp4
//  - itch.io 커버 630x500
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, sleep } from './cdp.mjs';

const what = process.argv[2] || 'all';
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
    const errs = await page.eval('JSON.stringify(__lk.errors)');
    console.log('saved', name, errs === '[]' ? '' : errs);
  } finally {
    await page.close();
  }
}

async function record(name, { width, height, query, seconds, fps = 30 }) {
  const page = await launch({ width, height });
  try {
    await page.goto(base + query);
    await sleep(200);
    const res = await page.eval(`new Promise((resolve) => {
      const types = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9'];
      const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
      const c = document.getElementById('game');
      const rec = new MediaRecorder(c.captureStream(${fps}), { mimeType, videoBitsPerSecond: 12e6 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        const buf = await new Blob(chunks, { type: mimeType }).arrayBuffer();
        let s = ''; const u = new Uint8Array(buf);
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        resolve({ b64: btoa(s), mimeType });
      };
      rec.start(500);
      setTimeout(() => rec.stop(), ${seconds * 1000});
    })`);
    const ext = res.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    const out = path.join(OUT, `${name}.${ext}`);
    fs.writeFileSync(out, Buffer.from(res.b64, 'base64'));
    console.log('saved', path.basename(out), res.mimeType, Math.round(fs.statSync(out).size / 1024), 'KB');
  } finally {
    await page.close();
  }
}

const levelupPrep = (lang) => async (p) => {
  await p.eval(`document.getElementById('start').click()`);
  await sleep(500);
  await p.eval(`(() => { const g = __lk.game; g.lv.orbit = 4; g.lv.aura = 2; g.xp = g.xpNext; })()`);
  await sleep(700);
};

if (what === 'all' || what === 'shots') {
  // 게임 화면 (영어 HUD) — 가장 볼만한 순간들
  await shot('screenshot-1.png', { width: 1280, height: 720, query: '?autoplay=1&immortal=1&seed=3&warp=60&lang=en' });
  await shot('screenshot-2.png', { width: 1280, height: 720, query: '?autoplay=1&immortal=1&seed=4&warp=153&lang=en', wait: 2500 });
  await shot('screenshot-3.png', { width: 1280, height: 720, query: '?autoplay=1&immortal=1&seed=1&warp=235&lang=en' });
  await shot('screenshot-levelup.png', { width: 1280, height: 720, query: '?seed=2&lang=en', wait: 300, prep: levelupPrep('en') });
  await shot('screenshot-ready.png', { width: 1280, height: 720, query: '?seed=1&lang=en', wait: 1200 });
  // 한국어 (국내 커뮤니티용)
  await shot('screenshot-ko-1.png', { width: 1280, height: 720, query: '?autoplay=1&immortal=1&seed=4&warp=153&lang=ko', wait: 2500 });
  await shot('screenshot-ko-levelup.png', { width: 1280, height: 720, query: '?seed=2&lang=ko', wait: 300, prep: levelupPrep('ko') });
  // 모바일
  await shot('mobile-landscape.png', { width: 844, height: 390, mobile: true, query: '?autoplay=1&immortal=1&seed=5&warp=120&lang=en' });
  await shot('mobile-portrait.png', { width: 390, height: 844, mobile: true, query: '?autoplay=1&immortal=1&seed=5&warp=120&lang=en' });
}

if (what === 'all' || what === 'covers') {
  for (const [w, h] of [[1920, 1080], [800, 1200], [800, 800], [630, 500]]) {
    await shot(`cover-en-${w}x${h}.png`, { width: w, height: h, query: '?cover=en', wait: 2500 });
    await shot(`cover-ko-${w}x${h}.png`, { width: w, height: h, query: '?cover=ko', wait: 2500 });
  }
  // Poki: 글자 없는 1:1
  await shot('poki-thumb-628.png', { width: 628, height: 628, query: '?cover=en&notext=1', wait: 2500 });
  await shot('poki-thumb-1080.png', { width: 1080, height: 1080, query: '?cover=en&notext=1', wait: 2500 });
}

if (what === 'all' || what === 'gif') {
  const page = await launch({ width: 640, height: 360 });
  try {
    for (const f of fs.readdirSync(path.join(OUT, 'frames'))) fs.unlinkSync(path.join(OUT, 'frames', f));
    await page.goto(base + '?autoplay=1&immortal=1&seed=4&warp=146&lang=en');
    await sleep(800);
    const times = [];
    const t0 = Date.now();
    let i = 0;
    while (Date.now() - t0 < 8000) {
      await page.screenshot(path.join(OUT, 'frames', `f${String(i).padStart(4, '0')}.png`));
      times.push(Date.now() - t0);
      i++;
      await sleep(40);
    }
    fs.writeFileSync(path.join(OUT, 'frames', 'frames.json'), JSON.stringify(times));
    console.log('frames', i, '→ python tools/make_gif.py');
  } finally {
    await page.close();
  }
}

if (what === 'all' || what === 'video') {
  // CrazyGames: 첫 1.2초 커버 → 보스 장면 자동 플레이, 18초, 가로 1920x1080 / 세로 1080x1620(2:3)
  await record('preview-1920x1080', { width: 1920, height: 1080, query: '?trailer=1&immortal=1&lang=en&seed=4&warp=225', seconds: 18 });
  await record('preview-1080x1620', { width: 1080, height: 1620, query: '?trailer=1&immortal=1&lang=en&seed=5&warp=225', seconds: 18 });
  // Poki 움직이는 썸네일: 1:1, 5초, 글자 없음
  await record('poki-thumb-1080', { width: 1080, height: 1080, query: '?trailer=1&immortal=1&notext=1&lang=en&seed=4&warp=225', seconds: 5, fps: 60 });
}
server.close();
process.exit(0);
