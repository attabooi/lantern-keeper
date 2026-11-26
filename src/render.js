// 등불지기 — Canvas 렌더러. 모든 그래픽은 코드로 그림 (외부 이미지 없음)
import { stats, RUN_LENGTH, LIGHT_DEATH } from './sim.js';

const ENEMY_COLORS = {
  wisp: ['#2a1f3d', '#4a3566'],
  runner: ['#1d2b3a', '#36506b'],
  brute: ['#3a1d2a', '#66334a'],
  boss: ['#14081f', '#3b1a52'],
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const dark = document.createElement('canvas');
  const dctx = dark.getContext('2d');
  const R = { canvas, ctx, dark, dctx, w: 0, h: 0, dpr: 1, scale: 1, shake: 0 };
  return R;
}

export function resize(R, cssW, cssH) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  R.dpr = dpr;
  R.w = Math.round(cssW * dpr);
  R.h = Math.round(cssH * dpr);
  R.canvas.width = R.w;
  R.canvas.height = R.h;
  // 어둠 레이어는 절반 해상도 (모바일 성능)
  R.dark.width = Math.ceil(R.w / 2);
  R.dark.height = Math.ceil(R.h / 2);
  R.scale = Math.max(1e-3, Math.min(R.w, R.h) / 350);
}

export function viewRadius(R) {
  return Math.hypot(R.w, R.h) / R.scale / 2;
}

export function draw(R, g, ui) {
  const { ctx, w, h, scale } = R;
  if (!w || !h) return;
  const p = g.player;
  const sx = R.shake > 0 ? (Math.random() - 0.5) * R.shake * scale : 0;
  const sy = R.shake > 0 ? (Math.random() - 0.5) * R.shake * scale : 0;
  const camX = p.x, camY = p.y;
  const toX = (x) => (x - camX) * scale + w / 2 + sx;
  const toY = (y) => (y - camY) * scale + h / 2 + sy;
  const t = g.time;

  // 바닥
  ctx.fillStyle = '#1d1726';
  ctx.fillRect(0, 0, w, h);
  const tile = 64;
  const halfW = w / scale / 2 + tile, halfH = h / scale / 2 + tile;
  ctx.fillStyle = '#2c2439';
  for (let gx = Math.floor((camX - halfW) / tile); gx <= Math.ceil((camX + halfW) / tile); gx++) {
    for (let gy = Math.floor((camY - halfH) / tile); gy <= Math.ceil((camY + halfH) / tile); gy++) {
      const hsh = ((gx * 374761393) ^ (gy * 668265263)) >>> 0;
      const ox = (hsh % 40) + 12, oy = ((hsh >> 8) % 40) + 12;
      const k = (hsh >> 16) % 7;
      const X = toX(gx * tile + ox), Y = toY(gy * tile + oy);
      if (k < 3) {
        // 풀잎
        ctx.fillRect(X, Y, 2 * scale, 5 * scale);
        ctx.fillRect(X + 3 * scale, Y + 1 * scale, 2 * scale, 4 * scale);
      } else if (k === 3) {
        ctx.beginPath();
        ctx.arc(X, Y, 4 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 불씨
  for (const em of g.embers) {
    const X = toX(em.x), Y = toY(em.y);
    if (X < -20 || Y < -20 || X > w + 20 || Y > h + 20) continue;
    const r = (em.big ? 4.5 : 3) * scale * (1 + 0.15 * Math.sin(t * 8 + em.x));
    ctx.fillStyle = em.big ? '#ffd36b' : '#ff9a3c';
    ctx.beginPath();
    ctx.moveTo(X, Y - r * 1.4);
    ctx.lineTo(X + r, Y);
    ctx.lineTo(X, Y + r * 1.4);
    ctx.lineTo(X - r, Y);
    ctx.fill();
  }

  // 적 몸통
  const light = g.light;
  for (const e of g.enemies) {
    const X = toX(e.x), Y = toY(e.y);
    const rr = e.r * scale;
    if (X < -rr * 2 || Y < -rr * 2 || X > w + rr * 2 || Y > h + rr * 2) continue;
    const col = ENEMY_COLORS[e.type];
    ctx.fillStyle = e.flash > 0 ? '#fff4d6' : col[0];
    ctx.beginPath();
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const wob = 1 + 0.12 * Math.sin(t * 6 + a * 3 + e.id);
      const px = X + Math.cos(a) * rr * wob;
      const py = Y + Math.sin(a) * rr * wob * (a > 0 && a < Math.PI ? 1.15 : 0.95);
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.fill();
    if (e.burn > 0.2 && e.flash <= 0) {
      ctx.strokeStyle = `rgba(255,140,60,${0.5 * e.burn})`;
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();
    }
    if (e.type === 'boss') {
      // 체력 바
      const bw = 60 * scale;
      ctx.fillStyle = '#000a';
      ctx.fillRect(X - bw / 2, Y - rr - 14 * scale, bw, 4 * scale);
      ctx.fillStyle = '#c75cff';
      ctx.fillRect(X - bw / 2, Y - rr - 14 * scale, (bw * Math.max(0, e.hp)) / e.maxHp, 4 * scale);
    }
  }

  // 탄
  ctx.fillStyle = '#ffe9a8';
  for (const b of g.bolts) {
    const X = toX(b.x), Y = toY(b.y);
    ctx.beginPath();
    ctx.arc(X, Y, 3.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,170,70,0.5)';
    ctx.beginPath();
    ctx.arc(X - b.vx * 0.02 * scale, Y - b.vy * 0.02 * scale, 2.4 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
  }

  // 도는 반딧불
  const S = stats(g);
  for (let i = 0; i < S.orbitN; i++) {
    const a = g.orbitAngle + (i / S.orbitN) * Math.PI * 2;
    const X = toX(p.x + Math.cos(a) * 54), Y = toY(p.y + Math.sin(a) * 54);
    ctx.fillStyle = 'rgba(180,255,140,0.35)';
    ctx.beginPath();
    ctx.arc(X, Y, 9 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9ffb0';
    ctx.beginPath();
    ctx.arc(X, Y, 4.5 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // 파티클
  ctx.fillStyle = '#ffb35c';
  for (const q of g.particles) {
    const s = 2.5 * scale * Math.min(1, q.life * 3);
    ctx.fillRect(toX(q.x) - s / 2, toY(q.y) - s / 2, s, s);
  }

  // 플레이어 (등불 정령)
  const PX = toX(p.x), PY = toY(p.y);
  const bob = Math.sin(t * 5) * 1.5 * scale;
  const blink = p.hurtT > 0 && Math.floor(p.hurtT * 20) % 2 === 0;
  if (!blink) {
    // 손잡이
    ctx.strokeStyle = '#8a6a3a';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.arc(PX, PY - 9 * scale + bob, 5 * scale, Math.PI, 0);
    ctx.stroke();
    // 몸 (유리등)
    ctx.fillStyle = '#5a4026';
    ctx.fillRect(PX - 7 * scale, PY - 10 * scale + bob, 14 * scale, 3 * scale);
    ctx.fillRect(PX - 7 * scale, PY + 8 * scale + bob, 14 * scale, 3 * scale);
    ctx.fillStyle = '#ffcf6b';
    ctx.fillRect(PX - 5.5 * scale, PY - 7 * scale + bob, 11 * scale, 15 * scale);
    // 불꽃
    const fl = 1 + 0.2 * Math.sin(t * 17);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    ctx.ellipse(PX, PY + 1 * scale + bob, 2.5 * scale, 4.5 * scale * fl, 0, 0, Math.PI * 2);
    ctx.fill();
    // 눈
    ctx.fillStyle = '#3a2410';
    ctx.fillRect(PX + (p.face > 0 ? 0 : -4) * scale, PY - 3 * scale + bob, 1.6 * scale, 2.4 * scale);
    ctx.fillRect(PX + (p.face > 0 ? 3 : -1) * scale, PY - 3 * scale + bob, 1.6 * scale, 2.4 * scale);
  }

  // 섬광 파동
  if (g.novaPulse) {
    const k = g.novaPulse.t / 0.35;
    ctx.strokeStyle = `rgba(255,240,200,${1 - k})`;
    ctx.lineWidth = 6 * scale * (1 - k) + 1;
    ctx.beginPath();
    ctx.arc(PX, PY, g.novaPulse.r * scale * (0.3 + 0.7 * k), 0, Math.PI * 2);
    ctx.stroke();
  }

  // ---- 어둠 레이어: 빛 반경만 뚫기 ----
  const { dctx, dark } = R;
  const dw = dark.width, dh = dark.height;
  const dawn = Math.max(0, (t - (RUN_LENGTH - 20)) / 20); // 마지막 20초 새벽
  dctx.globalCompositeOperation = 'source-over';
  dctx.clearRect(0, 0, dw, dh);
  dctx.fillStyle = `rgba(6,4,14,${0.95 * (1 - dawn * 0.75)})`;
  dctx.fillRect(0, 0, dw, dh);
  dctx.globalCompositeOperation = 'destination-out';
  const flick = 1 + 0.015 * Math.sin(t * 23) + 0.01 * Math.sin(t * 7);
  const lr = (light * scale * flick) / 2;
  const cx = PX / 2, cy = PY / 2;
  const grd = dctx.createRadialGradient(cx, cy, lr * 0.15, cx, cy, Math.max(1, lr));
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.7, 'rgba(0,0,0,0.92)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  dctx.fillStyle = grd;
  dctx.beginPath();
  dctx.arc(cx, cy, Math.max(1, lr), 0, Math.PI * 2);
  dctx.fill();
  ctx.drawImage(dark, 0, 0, w, h);

  // 따뜻한 빛 색조
  ctx.globalCompositeOperation = 'lighter';
  const warm = ctx.createRadialGradient(PX, PY, 0, PX, PY, light * scale);
  warm.addColorStop(0, 'rgba(255,170,80,0.18)');
  warm.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(PX - light * scale, PY - light * scale, light * scale * 2, light * scale * 2);
  ctx.globalCompositeOperation = 'source-over';

  // 적의 눈 (어둠 속에서도 보임)
  for (const e of g.enemies) {
    const X = toX(e.x), Y = toY(e.y);
    if (X < -30 || Y < -30 || X > w + 30 || Y > h + 30) continue;
    const rr = e.r * scale;
    const blinkE = Math.sin(t * 1.3 + e.id * 1.7) > 0.97;
    if (blinkE) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    const lx = (dx / d) * rr * 0.25, ly = (dy / d) * rr * 0.25;
    const es = Math.max(1.4 * scale, rr * 0.18);
    ctx.fillStyle = e.type === 'boss' ? '#ff4df0' : e.type === 'runner' ? '#59d6ff' : '#ff3b3b';
    ctx.fillRect(X - rr * 0.38 + lx - es / 2, Y - rr * 0.15 + ly - es / 2, es, es * 1.2);
    ctx.fillRect(X + rr * 0.38 + lx - es / 2, Y - rr * 0.15 + ly - es / 2, es, es * 1.2);
  }

  if (ui) drawHud(R, g, ui);
}

function drawHud(R, g, ui) {
  const { ctx, w, dpr } = R;
  const u = dpr; // CSS px 단위
  const pad = 12 * u;
  // 경험치 바 (맨 위 전체)
  ctx.fillStyle = '#0008';
  ctx.fillRect(0, 0, w, 6 * u);
  ctx.fillStyle = '#7ee0ff';
  ctx.fillRect(0, 0, (w * g.xp) / g.xpNext, 6 * u);

  // 빛 게이지
  const bw = Math.min(220 * u, w * 0.4), bh = 12 * u;
  const bx = pad, by = 14 * u;
  ctx.fillStyle = '#0009';
  ctx.fillRect(bx - 2 * u, by - 2 * u, bw + 4 * u, bh + 4 * u);
  const frac = Math.max(0, (g.light - LIGHT_DEATH) / (g.lightMax - LIGHT_DEATH));
  ctx.fillStyle = frac < 0.25 ? (Math.floor(g.time * 4) % 2 ? '#ff5a3c' : '#ffb03c') : '#ffc85a';
  ctx.fillRect(bx, by, bw * frac, bh);
  ctx.font = `bold ${11 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(`빛  Lv.${g.level}`, bx + 4 * u, by + bh / 2 + 0.5 * u);

  // 타이머 (남은 시간)
  const left = Math.max(0, RUN_LENGTH - g.time);
  const mm = Math.floor(left / 60), ss = Math.floor(left % 60);
  ctx.font = `bold ${20 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(`${mm}:${String(ss).padStart(2, '0')}`, w / 2, 26 * u);
  ctx.font = `${10 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffffffa0';
  ctx.fillText('새벽까지', w / 2, 43 * u);
  ctx.textAlign = 'left';

  // 처치 수 (아래 왼쪽)
  ctx.font = `bold ${12 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffffffc0';
  ctx.fillText(`처치 ${g.kills}`, bx, by + bh + 16 * u);

  // 가상 조이스틱
  if (ui.stick) {
    const s = ui.stick;
    ctx.strokeStyle = '#ffffff40';
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.arc(s.ox * u, s.oy * u, 44 * u, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff50';
    ctx.beginPath();
    ctx.arc((s.ox + s.dx * 44) * u, (s.oy + s.dy * 44) * u, 18 * u, 0, Math.PI * 2);
    ctx.fill();
  }
}
