// 미리보기 영상(소리 없음) 녹화: node tools/record.mjs
// headless 브라우저 안에서 canvas.captureStream + MediaRecorder 로 WebM 저장.
// CrazyGames 요구: 15~20초, 1080p 가로 + 세로, 50MB 이하, 소리 없음.
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, sleep } from './cdp.mjs';

const SECONDS = 18;
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;

for (const v of [
  { name: 'preview-1920x1080.webm', width: 1920, height: 1080, q: '?autoplay=1&seed=4&warp=140' },
  { name: 'preview-1080x1920.webm', width: 1080, height: 1920, q: '?autoplay=1&seed=5&warp=140' },
]) {
  const page = await launch({ width: v.width, height: v.height });
  try {
    await page.goto(base + v.q);
    await sleep(800);
    const b64 = await page.eval(`new Promise((resolve) => {
      const c = document.getElementById('game');
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 10e6 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        const buf = await new Blob(chunks, { type: 'video/webm' }).arrayBuffer();
        let s = ''; const u = new Uint8Array(buf);
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        resolve(btoa(s));
      };
      rec.start(1000);
      setTimeout(() => rec.stop(), ${SECONDS * 1000});
    })`);
    const out = path.resolve('promo', v.name);
    fs.writeFileSync(out, Buffer.from(b64, 'base64'));
    console.log('saved', v.name, Math.round(fs.statSync(out).size / 1024), 'KB');
  } finally {
    await page.close();
  }
}
server.close();
