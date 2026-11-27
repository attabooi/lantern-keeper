// 미리보기 영상(소리 없음) 녹화: node tools/record.mjs
// headless Chrome 안에서 canvas.captureStream + MediaRecorder 로 녹화. MP4(H.264)를 우선, 안 되면 WebM.
// CrazyGames 요구: 15~20초, 1080p 가로 + 세로, 50MB 이하, 소리 없음.
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
import { launch, sleep } from './cdp.mjs';

const SECONDS = 18;
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const extra = process.argv[2] || ''; // 예: "&lang=en"

for (const v of [
  { name: 'preview-1920x1080', width: 1920, height: 1080, q: `?autoplay=1&seed=4&warp=140${extra}` },
  { name: 'preview-1080x1920', width: 1080, height: 1920, q: `?autoplay=1&seed=5&warp=140${extra}` },
]) {
  const page = await launch({ width: v.width, height: v.height });
  try {
    await page.goto(base + v.q);
    await sleep(800);
    const res = await page.eval(`new Promise((resolve) => {
      const types = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9'];
      const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
      const c = document.getElementById('game');
      const rec = new MediaRecorder(c.captureStream(30), { mimeType, videoBitsPerSecond: 12e6 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        const buf = await new Blob(chunks, { type: mimeType }).arrayBuffer();
        let s = ''; const u = new Uint8Array(buf);
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        resolve({ b64: btoa(s), mimeType });
      };
      rec.start(1000);
      setTimeout(() => rec.stop(), ${SECONDS * 1000});
    })`);
    const ext = res.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    const out = path.resolve('promo', `${v.name}.${ext}`);
    fs.writeFileSync(out, Buffer.from(res.b64, 'base64'));
    console.log('saved', path.basename(out), res.mimeType, Math.round(fs.statSync(out).size / 1024), 'KB');
  } finally {
    await page.close();
  }
}
server.close();
