// 앱 아이콘 생성 (코드로 그림): node tools/make_icons.mjs → icons/*.png
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './cdp.mjs';

const OUT = path.resolve('icons');
fs.mkdirSync(OUT, { recursive: true });

const DRAW = `
function drawIcon(size, maskable) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const s = size / 64; // 64x64 격자 기준
  // 배경: 어둠 + 따뜻한 빛 원
  x.fillStyle = '#0b0812';
  x.fillRect(0, 0, size, size);
  const g = x.createRadialGradient(size / 2, size * 0.55, size * 0.05, size / 2, size * 0.55, size * (maskable ? 0.42 : 0.5));
  g.addColorStop(0, 'rgba(255,190,110,0.55)');
  g.addColorStop(0.6, 'rgba(255,140,60,0.18)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  // 등불 (중앙, maskable 은 안전 영역 안으로 조금 작게)
  const k = maskable ? 0.78 : 1;
  x.save();
  x.translate(size / 2, size / 2);
  x.scale(k, k);
  x.translate(-size / 2, -size / 2);
  const cx = 32 * s;
  // 손잡이
  x.strokeStyle = '#8a6a3a';
  x.lineWidth = 2.6 * s;
  x.beginPath();
  x.arc(cx, 17 * s, 7 * s, Math.PI, 0);
  x.stroke();
  // 위·아래 틀
  x.fillStyle = '#5a4026';
  x.fillRect(cx - 12 * s, 17 * s, 24 * s, 5 * s);
  x.fillRect(cx - 12 * s, 47 * s, 24 * s, 5 * s);
  // 유리
  x.fillStyle = '#ffcf6b';
  x.fillRect(cx - 9.5 * s, 22 * s, 19 * s, 25 * s);
  // 불꽃
  x.fillStyle = '#fff6d8';
  x.beginPath();
  x.ellipse(cx, 37 * s, 4.2 * s, 7.5 * s, 0, 0, Math.PI * 2);
  x.fill();
  // 눈
  x.fillStyle = '#3a2410';
  x.fillRect(cx - 5 * s, 28 * s, 2.6 * s, 3.8 * s);
  x.fillRect(cx + 2.4 * s, 28 * s, 2.6 * s, 3.8 * s);
  x.restore();
  // 어둠 속 눈 (maskable 이 아닐 때만, 모서리 잘림 방지)
  if (!maskable && size >= 128) {
    x.fillStyle = '#ff3b3b';
    x.fillRect(8 * s, 10 * s, 2 * s, 2.4 * s); x.fillRect(12 * s, 10 * s, 2 * s, 2.4 * s);
    x.fillRect(50 * s, 54 * s, 2 * s, 2.4 * s); x.fillRect(54 * s, 54 * s, 2 * s, 2.4 * s);
    x.fillStyle = '#59d6ff';
    x.fillRect(51 * s, 8 * s, 1.6 * s, 2 * s); x.fillRect(54.4 * s, 8 * s, 1.6 * s, 2 * s);
  }
  return c.toDataURL('image/png');
}
`;

const page = await launch({ width: 600, height: 600 });
try {
  await page.goto('about:blank');
  const jobs = [
    ['icon-512.png', 512, false],
    ['icon-192.png', 192, false],
    ['icon-maskable-512.png', 512, true],
    ['apple-touch-icon.png', 180, false],
    ['favicon-32.png', 32, false],
  ];
  for (const [name, size, maskable] of jobs) {
    const url = await page.eval(`(${'() => { ' + DRAW + ' return drawIcon(' + size + ', ' + maskable + '); }'})()`);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
    console.log('saved', name);
  }
} finally {
  await page.close();
}
