// 등불지기 — Canvas 렌더러. 모든 그래픽은 코드로 그림 (외부 이미지 없음)
import { stats, RUN_LENGTH, LIGHT_DEATH } from './sim.js';

const BODY = {
  wisp: '#2a1f3d',
  runner: '#1d2b3a',
  brute: '#3a1d2a',
  spitter: '#16302e',
  splitter: '#33203f',
  mini: '#2a1f3d',
  charger: '#3a2614',
  boss: '#14081f',
};
const EYES = {
  wisp: '#ff3b3b',
  runner: '#59d6ff',
  brute: '#ff3b3b',
  spitter: '#5dffc8',
  splitter: '#d27bff',
  mini: '#ff6b6b',
  charger: '#ffb03c',
  boss: '#ff4df0',
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  return { canvas, ctx, w: 0, h: 0, dpr: 1, scale: 1, shake: 0, hurtFlash: 0, vignette: null, vigKey: '', renderScale: 1, safe: { t: 0, r: 0, b: 0, l: 0 } };
}

export function resize(R, cssW, cssH) {
  // renderScale(<1)은 저사양 기기에서 내부 해상도만 낮춤 (CSS 크기·게임플레이는 그대로)
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * (R.renderScale || 1);
  R.dpr = dpr;
  R.w = Math.max(1, Math.round(cssW * dpr));
  R.h = Math.max(1, Math.round(cssH * dpr));
  R.canvas.width = R.w;
  R.canvas.height = R.h;
  // 짧은 변 350 유닛, 긴 변은 620 유닛까지 (4:3 태블릿에서 시야가 좁아지지 않게)
  R.scale = Math.max(1e-3, Math.min(Math.min(R.w, R.h) / 350, Math.max(R.w, R.h) / 620));
  R.vignette = null;
}

export function viewRadius(R) {
  return Math.hypot(R.w, R.h) / R.scale / 2;
}

// 꿈틀거리는 몸통 다각형: 꼭짓점마다 sin/cos 를 다시 계산하지 않도록 각도표 + 덧셈정리 (화면은 동일)
const ANG = new Map();
function angleTable(n) {
  let tb = ANG.get(n);
  if (!tb) {
    tb = { c: new Float64Array(n + 1), s: new Float64Array(n + 1), c3: new Float64Array(n + 1), s3: new Float64Array(n + 1), k: new Float64Array(n + 1) };
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      tb.c[i] = Math.cos(a);
      tb.s[i] = Math.sin(a);
      tb.c3[i] = Math.cos(a * 3);
      tb.s3[i] = Math.sin(a * 3);
      tb.k[i] = a > 0 && a < Math.PI ? 1.15 : 0.95;
    }
    ANG.set(n, tb);
  }
  return tb;
}
function blobPath(ctx, X, Y, rr, t, id, n = 8) {
  const tb = angleTable(n);
  const P = t * 6 + id;
  const sp = Math.sin(P), cp = Math.cos(P);
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const wob = 1 + 0.12 * (sp * tb.c3[i] + cp * tb.s3[i]); // = 1 + 0.12·sin(P + 3a)
    const px = X + tb.c[i] * rr * wob;
    const py = Y + tb.s[i] * rr * wob * tb.k[i];
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
}

function drawEnemyBody(ctx, e, X, Y, rr, t, scale, p) {
  ctx.fillStyle = e.flash > 0 ? '#fff4d6' : BODY[e.type] || BODY.wisp;
  if (e.type === 'runner') {
    const a = Math.atan2(p.y - e.y, p.x - e.x);
    ctx.beginPath();
    ctx.moveTo(X + Math.cos(a) * rr * 1.5, Y + Math.sin(a) * rr * 1.5);
    ctx.arc(X, Y, rr, a + Math.PI * 0.5, a + Math.PI * 1.5);
    ctx.fill();
  } else if (e.type === 'charger') {
    const a = e.mode === 2 ? Math.atan2(e.dirY, e.dirX) : Math.atan2(p.y - e.y, p.x - e.x);
    const shakeX = e.mode === 1 ? (Math.random() - 0.5) * 3 * scale : 0;
    ctx.beginPath();
    ctx.ellipse(X + shakeX, Y, rr * 1.35, rr * 0.85, a, 0, Math.PI * 2);
    ctx.fill();
    if (e.mode === 2) {
      ctx.strokeStyle = 'rgba(255,176,60,0.35)';
      ctx.lineWidth = rr;
      ctx.beginPath();
      ctx.moveTo(X - Math.cos(a) * rr * 1.4, Y - Math.sin(a) * rr * 1.4);
      ctx.lineTo(X - Math.cos(a) * rr * 4, Y - Math.sin(a) * rr * 4);
      ctx.stroke();
    }
  } else if (e.type === 'spitter') {
    blobPath(ctx, X, Y, rr, t, e.id, 8);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + t * 0.8;
      ctx.beginPath();
      ctx.moveTo(X + Math.cos(a) * rr * 1.6, Y + Math.sin(a) * rr * 1.6);
      ctx.lineTo(X + Math.cos(a + 0.35) * rr * 0.8, Y + Math.sin(a + 0.35) * rr * 0.8);
      ctx.lineTo(X + Math.cos(a - 0.35) * rr * 0.8, Y + Math.sin(a - 0.35) * rr * 0.8);
      ctx.fill();
    }
  } else if (e.type === 'brute' || e.type === 'boss') {
    blobPath(ctx, X, Y, rr, t, e.id, e.type === 'boss' ? 12 : 9);
    ctx.fill();
    const hn = e.type === 'boss' ? 5 : 2;
    for (let i = 0; i < hn; i++) {
      const a = -Math.PI / 2 + (i - (hn - 1) / 2) * (e.type === 'boss' ? 0.42 : 0.9);
      ctx.beginPath();
      ctx.moveTo(X + Math.cos(a) * rr * 1.55, Y + Math.sin(a) * rr * 1.55);
      ctx.lineTo(X + Math.cos(a + 0.22) * rr * 0.85, Y + Math.sin(a + 0.22) * rr * 0.85);
      ctx.lineTo(X + Math.cos(a - 0.22) * rr * 0.85, Y + Math.sin(a - 0.22) * rr * 0.85);
      ctx.fill();
    }
  } else {
    blobPath(ctx, X, Y, rr, t, e.id, e.type === 'mini' ? 6 : 8);
    ctx.fill();
    if (e.type === 'splitter' && e.flash <= 0) {
      ctx.strokeStyle = 'rgba(210,123,255,0.55)';
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(X, Y - rr * 0.9);
      ctx.lineTo(X - rr * 0.25, Y - rr * 0.2);
      ctx.lineTo(X + rr * 0.2, Y + rr * 0.3);
      ctx.lineTo(X, Y + rr * 0.9);
      ctx.stroke();
    }
  }
}

// 등불 정령 (플레이어 / 커버 주인공 공용)
function drawLantern(ctx, PX, PY, s, t, face, bob) {
  ctx.strokeStyle = '#8a6a3a';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.arc(PX, PY - 9 * s + bob, 5 * s, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#5a4026';
  ctx.fillRect(PX - 7 * s, PY - 10 * s + bob, 14 * s, 3 * s);
  ctx.fillRect(PX - 7 * s, PY + 8 * s + bob, 14 * s, 3 * s);
  ctx.fillStyle = '#ffcf6b';
  ctx.fillRect(PX - 5.5 * s, PY - 7 * s + bob, 11 * s, 15 * s);
  const fl = 1 + 0.2 * Math.sin(t * 17);
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath();
  ctx.ellipse(PX, PY + 1 * s + bob, 2.5 * s, 4.5 * s * fl, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a2410';
  ctx.fillRect(PX + (face > 0 ? 0 : -4) * s, PY - 3 * s + bob, 1.6 * s, 2.4 * s);
  ctx.fillRect(PX + (face > 0 ? 3 : -1) * s, PY - 3 * s + bob, 1.6 * s, 2.4 * s);
}

export function draw(R, g, ui) {
  const { ctx, w, h } = R;
  if (!w || !h) return;
  if (ui && ui.coverArt) return drawCoverArt(R, g, ui);
  const scale = R.scale;
  const p = g.player;
  const sx = R.shake > 0 ? (Math.random() - 0.5) * R.shake * scale : 0;
  const sy = R.shake > 0 ? (Math.random() - 0.5) * R.shake * scale : 0;
  const camX = p.x, camY = p.y;
  const ox0 = w / 2 + sx - camX * scale;
  const oy0 = h / 2 + sy - camY * scale;
  const toX = (x) => x * scale + ox0;
  const toY = (y) => y * scale + oy0;
  const t = g.time;
  const S = stats(g);
  drawWorld(R, g, ui, toX, toY, scale, t, S);
  if (ui && ui.ready) drawReadyHint(R, toX(p.x), toY(p.y), t, ui);
  if (ui && !ui.cover && !ui.hideHud) drawHud(R, g, ui);
}

function drawWorld(R, g, ui, toX, toY, scale, t, S) {
  const { ctx, w, h } = R;
  const p = g.player;
  const camX = p.x, camY = p.y;

  // 바닥
  ctx.fillStyle = '#1d1726';
  ctx.fillRect(0, 0, w, h);
  const tile = 64;
  const halfW = w / scale / 2 + tile, halfH = h / scale / 2 + tile;
  ctx.fillStyle = '#2c2439';
  for (let gx = Math.floor((camX - halfW) / tile); gx <= Math.ceil((camX + halfW) / tile); gx++) {
    for (let gy = Math.floor((camY - halfH) / tile); gy <= Math.ceil((camY + halfH) / tile); gy++) {
      const hsh = ((gx * 374761393) ^ (gy * 668265263)) >>> 0;
      const k = (hsh >> 16) % 7;
      if (k > 3) continue;
      const ox = (hsh % 40) + 12, oy = ((hsh >> 8) % 40) + 12;
      const X = toX(gx * tile + ox), Y = toY(gy * tile + oy);
      if (k < 3) {
        ctx.fillRect(X, Y, 2 * scale, 5 * scale);
        ctx.fillRect(X + 3 * scale, Y + 1 * scale, 2 * scale, 4 * scale);
      } else {
        ctx.beginPath();
        ctx.arc(X, Y, 4 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 혜성 꼬리 (빛 자국)
  if (g.trail && g.trail.length) {
    for (const n of g.trail) {
      const a = Math.max(0, Math.min(1, n.life / 1.2));
      ctx.fillStyle = `rgba(255,190,90,${0.28 * a})`;
      ctx.beginPath();
      ctx.arc(toX(n.x), toY(n.y), 26 * scale * (0.6 + 0.4 * a), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 불씨
  ctx.fillStyle = '#ff9a3c';
  for (const em of g.embers) {
    const X = toX(em.x), Y = toY(em.y);
    if (X < -20 || Y < -20 || X > w + 20 || Y > h + 20) continue;
    const r = (em.big ? 4.5 : 3) * scale * (1 + 0.15 * Math.sin(t * 8 + em.x));
    if (em.big) ctx.fillStyle = '#ffd36b';
    ctx.beginPath();
    ctx.moveTo(X, Y - r * 1.4);
    ctx.lineTo(X + r, Y);
    ctx.lineTo(X, Y + r * 1.4);
    ctx.lineTo(X - r, Y);
    ctx.fill();
    if (em.big) ctx.fillStyle = '#ff9a3c';
  }

  // 적 몸통
  const light = g.light;
  for (const e of g.enemies) {
    const X = toX(e.x), Y = toY(e.y);
    const rr = e.r * scale;
    if (X < -rr * 3 || Y < -rr * 3 || X > w + rr * 3 || Y > h + rr * 3) continue;
    drawEnemyBody(ctx, e, X, Y, rr, t, scale, p);
    if (e.burn > 0.2 && e.flash <= 0 && e.type !== 'charger' && e.type !== 'runner') {
      ctx.strokeStyle = e.burn >= 1 ? 'rgba(255,140,60,0.5)' : `rgba(255,140,60,${0.5 * e.burn})`;
      ctx.lineWidth = 1.5 * scale;
      blobPath(ctx, X, Y, rr, t, e.id, e.type === 'boss' ? 12 : e.type === 'brute' ? 9 : e.type === 'mini' ? 6 : 8);
      ctx.stroke();
    }
  }

  // 탄
  for (const b of g.bolts) {
    const X = toX(b.x), Y = toY(b.y);
    if (S.sparkSpeed > 400) {
      ctx.strokeStyle = '#fff6d8';
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.moveTo(X, Y);
      ctx.lineTo(X - b.vx * 0.05 * scale, Y - b.vy * 0.05 * scale);
      ctx.stroke();
      continue;
    }
    const big = S.phoenix ? 1.5 : 1;
    ctx.fillStyle = S.phoenix ? '#ffb347' : '#ffe9a8';
    ctx.beginPath();
    ctx.arc(X, Y, 3.2 * scale * big, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = S.phoenix ? 'rgba(255,90,40,0.6)' : 'rgba(255,170,70,0.5)';
    ctx.beginPath();
    ctx.arc(X - b.vx * 0.02 * scale, Y - b.vy * 0.02 * scale, 2.4 * scale * big, 0, Math.PI * 2);
    ctx.fill();
  }

  // 도는 반딧불
  const sun = S.orbitR > 60;
  for (let i = 0; i < S.orbitN; i++) {
    const a = g.orbitAngle + (i / S.orbitN) * Math.PI * 2;
    const X = toX(p.x + Math.cos(a) * S.orbitR), Y = toY(p.y + Math.sin(a) * S.orbitR);
    ctx.fillStyle = sun ? 'rgba(255,220,120,0.4)' : 'rgba(180,255,140,0.35)';
    ctx.beginPath();
    ctx.arc(X, Y, (sun ? 12 : 9) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sun ? '#fff1b8' : '#d9ffb0';
    ctx.beginPath();
    ctx.arc(X, Y, (sun ? 6 : 4.5) * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // 파티클
  for (const q of g.particles) {
    const s = 2.5 * scale * Math.min(1, q.life * 3);
    ctx.fillStyle = q.c === 1 ? '#ff6a3c' : '#ffb35c';
    ctx.fillRect(toX(q.x) - s / 2, toY(q.y) - s / 2, s, s);
  }

  // 플레이어 (등불 정령)
  const PX = toX(p.x), PY = toY(p.y);
  const blink = p.hurtT > 0 && Math.floor(p.hurtT * 20) % 2 === 0;
  if (!blink) drawLantern(ctx, PX, PY, scale, t, p.face, Math.sin(t * 5) * 1.5 * scale);

  // 섬광 파동
  if (g.novaPulse) {
    const k = g.novaPulse.t / 0.35;
    ctx.strokeStyle = g.novaPulse.dawn ? `rgba(255,214,120,${1 - k})` : `rgba(255,240,200,${1 - k})`;
    ctx.lineWidth = 6 * scale * (1 - k) + 1;
    ctx.beginPath();
    ctx.arc(PX, PY, g.novaPulse.r * scale * (0.3 + 0.7 * k), 0, Math.PI * 2);
    ctx.stroke();
  }

  // ---- 어둠: 빛 사각형 바깥은 단색 4장, 안쪽만 방사형 그라디언트 1장 (오프스크린 합성 없음 → 저사양 기기에서 빠름)
  const dawnK = g.endless ? 0 : Math.max(0, (t - (RUN_LENGTH - 20)) / 20);
  const A = 0.95 * (1 - dawnK * 0.75);
  const flick = 1 + 0.015 * Math.sin(t * 23) + 0.01 * Math.sin(t * 7);
  const LRd = Math.max(2, light * scale * flick);
  const x0 = Math.max(0, Math.floor(PX - LRd)), y0 = Math.max(0, Math.floor(PY - LRd));
  const x1 = Math.min(w, Math.ceil(PX + LRd)), y1 = Math.min(h, Math.ceil(PY + LRd));
  ctx.fillStyle = `rgba(6,4,14,${A})`;
  if (y0 > 0) ctx.fillRect(0, 0, w, y0);
  if (y1 < h) ctx.fillRect(0, y1, w, h - y1);
  if (x0 > 0 && y1 > y0) ctx.fillRect(0, y0, x0, y1 - y0);
  if (x1 < w && y1 > y0) ctx.fillRect(x1, y0, w - x1, y1 - y0);
  if (x1 > x0 && y1 > y0) {
    const grd = ctx.createRadialGradient(PX, PY, LRd * 0.15, PX, PY, LRd);
    grd.addColorStop(0, 'rgba(6,4,14,0)');
    grd.addColorStop(0.7, `rgba(6,4,14,${0.08 * A})`);
    grd.addColorStop(1, `rgba(6,4,14,${A})`);
    ctx.fillStyle = grd;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  // 따뜻한 빛 색조
  const LR = Math.max(1, light * scale);
  ctx.globalCompositeOperation = 'lighter';
  const warm = ctx.createRadialGradient(PX, PY, 0, PX, PY, LR);
  warm.addColorStop(0, 'rgba(255,170,80,0.18)');
  warm.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(PX - LR, PY - LR, LR * 2, LR * 2);
  ctx.globalCompositeOperation = 'source-over';

  // 빛의 경계 (= 체력)
  const frac = Math.max(0, Math.min(1, (g.light - LIGHT_DEATH) / (g.lightMax - LIGHT_DEATH)));
  ctx.strokeStyle = frac < 0.3 ? `rgba(255,90,60,${0.25 + 0.2 * Math.sin(t * 8)})` : 'rgba(255,210,140,0.12)';
  ctx.lineWidth = 1.5 * scale;
  ctx.beginPath();
  ctx.arc(PX, PY, LR * 0.98, 0, Math.PI * 2);
  ctx.stroke();

  // 어둠 구슬 (어둠 속에서도 보여야 공정함)
  for (const o of g.orbs) {
    const X = toX(o.x), Y = toY(o.y);
    if (X < -20 || Y < -20 || X > w + 20 || Y > h + 20) continue;
    ctx.fillStyle = 'rgba(150,90,255,0.35)';
    ctx.beginPath();
    ctx.arc(X, Y, o.r * 1.7 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a0b2e';
    ctx.beginPath();
    ctx.arc(X, Y, o.r * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b48cff';
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();
  }

  // 보물 등잔
  for (const c of g.chests) {
    const X = toX(c.x), Y = toY(c.y);
    if (X < 0 || Y < 0 || X > w || Y > h) {
      drawOffscreenMarker(R, PX, PY, X, Y, '#ffd36b');
      continue;
    }
    const pulse = 1 + 0.15 * Math.sin(c.t * 6);
    ctx.fillStyle = 'rgba(255,211,107,0.25)';
    ctx.beginPath();
    ctx.arc(X, Y, 16 * scale * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd36b';
    ctx.fillRect(X - 5 * scale, Y - 6 * scale, 10 * scale, 12 * scale);
    ctx.fillStyle = '#8a5a1a';
    ctx.fillRect(X - 6 * scale, Y - 7 * scale, 12 * scale, 2.5 * scale);
    ctx.fillRect(X - 6 * scale, Y + 5 * scale, 12 * scale, 2.5 * scale);
    ctx.fillStyle = '#fff6d8';
    ctx.fillRect(X - 1.5 * scale, Y - 3 * scale, 3 * scale, 6 * scale);
  }

  // 적의 눈 + 정예 테두리 + 보스 체력
  for (const e of g.enemies) {
    const X = toX(e.x), Y = toY(e.y);
    if (X < -40 || Y < -40 || X > w + 40 || Y > h + 40) {
      if (e.type === 'boss') drawOffscreenMarker(R, PX, PY, X, Y, '#ff4df0');
      continue;
    }
    const rr = e.r * scale;
    if (e.elite) {
      ctx.strokeStyle = `rgba(255,211,107,${0.6 + 0.3 * Math.sin(t * 5 + e.id)})`;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.arc(X, Y, rr * 1.35, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (e.type === 'boss') {
      const bw = 70 * scale;
      ctx.fillStyle = '#000a';
      ctx.fillRect(X - bw / 2, Y - rr - 16 * scale, bw, 5 * scale);
      ctx.fillStyle = '#c75cff';
      ctx.fillRect(X - bw / 2, Y - rr - 16 * scale, (bw * Math.max(0, e.hp)) / e.maxHp, 5 * scale);
    }
    if (e.type !== 'boss' && Math.sin(t * 1.3 + e.id * 1.7) > 0.97) continue; // 가끔 깜빡임
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    const lx = (dx / d) * rr * 0.25, ly = (dy / d) * rr * 0.25;
    const es = Math.max(1.4 * scale, rr * 0.18);
    let ec = EYES[e.type] || '#ff3b3b';
    if (e.type === 'charger' && e.mode === 1) ec = '#ffffff';
    if (e.type === 'spitter' && e.cd < 0.4) ec = '#eaffff';
    ctx.fillStyle = ec;
    ctx.fillRect(X - rr * 0.38 + lx - es / 2, Y - rr * 0.15 + ly - es / 2, es, es * 1.2);
    ctx.fillRect(X + rr * 0.38 + lx - es / 2, Y - rr * 0.15 + ly - es / 2, es, es * 1.2);
  }

  // 위험 연출: 빛이 적으면 붉은 가장자리, 맞으면 번쩍
  if (ui && !ui.cover) {
    const danger = frac < 0.3 ? (0.3 - frac) / 0.3 : 0;
    if (danger > 0 || R.hurtFlash > 0) {
      const key = `${w}x${h}`;
      if (R.vigKey !== key || !R.vignette) {
        const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
        vg.addColorStop(0, 'rgba(255,30,30,0)');
        vg.addColorStop(1, 'rgba(255,30,30,1)');
        R.vignette = vg;
        R.vigKey = key;
      }
      ctx.globalAlpha = Math.min(0.55, danger * (0.25 + 0.15 * Math.sin(t * 7)) + R.hurtFlash * 0.4);
      ctx.fillStyle = R.vignette;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
  }
  R._frac = frac;
}

function drawOffscreenMarker(R, PX, PY, X, Y, color) {
  const { ctx, w, h } = R;
  const a = Math.atan2(Y - PY, X - PX);
  const m = 22 * R.dpr;
  const MX = Math.max(m, Math.min(w - m, PX + Math.cos(a) * w));
  const MY = Math.max(m + 40 * R.dpr, Math.min(h - m, PY + Math.sin(a) * h));
  ctx.fillStyle = color;
  ctx.save();
  ctx.translate(MX, MY);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(12 * R.dpr, 0);
  ctx.lineTo(-7 * R.dpr, -8 * R.dpr);
  ctx.lineTo(-7 * R.dpr, 8 * R.dpr);
  ctx.fill();
  ctx.restore();
}

// 첫 방문 준비 화면: 등불 둘레의 맥동 고리 + 조작 그림 (PC: 방향키 / 터치: 끄는 손가락)
function drawReadyHint(R, PX, PY, t, ui) {
  const { ctx, dpr } = R;
  const u = dpr;
  const k = (Math.sin(t * 4) + 1) / 2;
  const tt = performance.now() / 1000;
  const k2 = (Math.sin(tt * 4) + 1) / 2;
  ctx.strokeStyle = `rgba(255,220,150,${0.35 + 0.35 * k2})`;
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.arc(PX, PY, (34 + 6 * k2) * u, 0, Math.PI * 2);
  ctx.stroke();
  const cy = PY + 74 * u;
  if (ui.touch) {
    // 손가락이 오른쪽으로 끄는 그림
    const dx = ((tt % 1.6) / 1.6) * 60 * u;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.arc(PX - 30 * u, cy, 22 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(PX - 30 * u + dx, cy, 12 * u, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 방향키 4개 (위 하나, 아래 셋)
    const s = 26 * u, gap = 4 * u;
    const keys = [
      [0, -1, '↑'],
      [-1, 0, '←'],
      [0, 0, '↓'],
      [1, 0, '→'],
    ];
    ctx.font = `bold ${14 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    keys.forEach(([kx, ky, label], i) => {
      const x = PX + kx * (s + gap) - s / 2;
      const y = cy + ky * (s + gap) - s / 2;
      const lit = Math.floor(tt * 2) % 4 === i;
      ctx.fillStyle = lit ? 'rgba(255,211,107,0.9)' : 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, y, s, s);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.5 * u;
      ctx.strokeRect(x, y, s, s);
      ctx.fillStyle = lit ? '#2a1606' : '#fff';
      ctx.fillText(label, x + s / 2, y + s / 2 + 1 * u);
    });
    ctx.textAlign = 'left';
  }
}

// ---- 홍보 커버: 제목 + 크게 그린 주인공 (CrazyGames: 제목 외 글자 금지, 주인공 하나에 초점) ----
const PIX = {
  // 5x7 도트 글꼴 (커버 로고 전용)
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
};
function pixelWord(ctx, word, cx, top, px, fill, shadow) {
  const wch = 6 * px; // 글자 폭 5 + 간격 1
  const total = word.length * wch - px;
  let x = cx - total / 2;
  for (const ch of word) {
    const gl = PIX[ch];
    if (gl) {
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++)
          if (gl[r][c] === '1') {
            ctx.fillStyle = shadow;
            ctx.fillRect(x + c * px + px * 0.35, top + r * px + px * 0.35, px, px);
          }
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++)
          if (gl[r][c] === '1') {
            ctx.fillStyle = typeof fill === 'function' ? fill(r) : fill;
            ctx.fillRect(x + c * px, top + r * px, px - 0.5, px - 0.5);
          }
    }
    x += wch;
  }
}

function drawCoverArt(R, g, ui) {
  const { ctx, w, h } = R;
  const short = Math.min(w, h);
  // 배경: 실제 게임 장면을 2.6배 확대해 등불을 화면 중심에 (빛 반경도 크게)
  const saveScale = R.scale;
  const saveLight = g.light;
  R.scale = (short / 350) * 2.2;
  g.light = Math.max(g.light, 150) * 1.05;
  const p = g.player;
  const cy = ui.noTitle ? h * 0.52 : h * 0.6;
  const ox0 = w / 2 - p.x * R.scale;
  const oy0 = cy - p.y * R.scale;
  const toX = (x) => x * R.scale + ox0;
  const toY = (y) => y * R.scale + oy0;
  drawWorld(R, g, { cover: true }, toX, toY, R.scale, g.time, stats(g));
  R.scale = saveScale;
  g.light = saveLight;
  // 따뜻한 바닥 빛을 더 밝게 (작은 썸네일에서도 읽히게)
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(w / 2, cy, 0, w / 2, cy, short * 0.55);
  glow.addColorStop(0, 'rgba(255,170,80,0.35)');
  glow.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  // 주인공: 화면 짧은 변의 약 28%
  const hs = (short * 0.28) / 22;
  drawLantern(ctx, w / 2, cy, hs, g.time, 1, 0);
  // 제목 (Poki 썸네일은 글자 없이)
  if (ui.noTitle) return;
  if ((ui.lang || 'en') === 'en') {
    const px = Math.max(3, Math.floor(Math.min(w / (14 * 6 + 4), short * 0.022) * 1));
    const grad = (r) => ['#fff1b8', '#ffe08a', '#ffd36b', '#ffc04d', '#ffab3c', '#ff9a3c', '#f08a30'][r];
    const top = h * 0.07;
    pixelWord(ctx, 'LANTERN', w / 2, top, px * 1.15, grad, 'rgba(40,16,0,0.9)');
    pixelWord(ctx, 'KEEPER', w / 2, top + px * 1.15 * 8.5, px * 1.15, grad, 'rgba(40,16,0,0.9)');
  } else {
    const fs = Math.round(short * 0.16);
    ctx.font = `900 ${fs}px system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = fs * 0.12;
    ctx.strokeStyle = 'rgba(40,16,0,0.95)';
    ctx.strokeText('등불지기', w / 2, h * 0.07);
    const tg = ctx.createLinearGradient(0, h * 0.07, 0, h * 0.07 + fs);
    tg.addColorStop(0, '#fff1b8');
    tg.addColorStop(1, '#ff9a3c');
    ctx.fillStyle = tg;
    ctx.fillText('등불지기', w / 2, h * 0.07);
    ctx.textAlign = 'left';
  }
}

function drawHud(R, g, ui) {
  const { ctx, w, dpr } = R;
  const u = dpr; // CSS px 단위
  const T = ui.t || ((k) => k);
  const sa = R.safe || { t: 0, l: 0, r: 0 };
  const top = (sa.t || 0) * u;
  const pad = 12 * u + (sa.l || 0) * u;
  const frac = R._frac ?? 0;
  // 경험치 바 (맨 위 전체)
  ctx.fillStyle = '#0008';
  ctx.fillRect(0, top, w, 6 * u);
  ctx.fillStyle = '#7ee0ff';
  ctx.fillRect(0, top, (w * Math.min(1, g.xp / g.xpNext)) | 0, 6 * u);

  // 빛 게이지 (가운데 타이머와 겹치지 않게 폭 제한)
  const bx = pad, by = 14 * u + top;
  const bw = Math.max(60 * u, Math.min(220 * u, w * 0.36, w / 2 - 30 * u - bx)), bh = 14 * u;
  ctx.fillStyle = '#0009';
  ctx.fillRect(bx - 2 * u, by - 2 * u, bw + 4 * u, bh + 4 * u);
  ctx.fillStyle = frac < 0.25 ? (Math.floor(g.time * 4) % 2 ? '#ff5a3c' : '#ffb03c') : '#ffc85a';
  ctx.fillRect(bx, by, bw * frac, bh);
  ctx.font = `bold ${12 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`${T('hud.light')}  Lv.${g.level}`, bx + 4 * u, by + bh / 2 + 0.5 * u);

  // 타이머 (남은 시간 / 무한 모드는 경과 시간)
  const secs = g.endless ? g.time : Math.max(0, RUN_LENGTH - g.time);
  const mm = Math.floor(secs / 60), ss = Math.floor(secs % 60);
  ctx.font = `bold ${20 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(`${mm}:${String(ss).padStart(2, '0')}`, w / 2, 26 * u + top);
  ctx.font = `${12 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffffffb0';
  ctx.fillText(g.endless ? T('hud.endless') : T('hud.untilDawn'), w / 2, 44 * u + top);

  // 처치 수
  ctx.textAlign = 'left';
  ctx.font = `bold ${12 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffffffc0';
  ctx.fillText(T('hud.kills', { n: g.kills }), bx, by + bh + 16 * u);

  // 알림 배너
  if (ui.banner && ui.banner.life > 0) {
    ctx.globalAlpha = Math.min(1, ui.banner.life * 2);
    ctx.font = `bold ${18 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = ui.banner.color || '#ffd36b';
    ctx.fillText(ui.banner.text, w / 2, 76 * u + top);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  // 첫 판 힌트
  if (ui.hint) {
    ctx.font = `bold ${14 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const tw = Math.min(ctx.measureText(ui.hint).width, w - 24 * u);
    const hy = R.h - 54 * u - (sa.b || 0) * u;
    ctx.fillStyle = '#000a';
    ctx.fillRect(w / 2 - tw / 2 - 12 * u, hy - 16 * u, tw + 24 * u, 32 * u);
    ctx.fillStyle = '#fff';
    ctx.fillText(ui.hint, w / 2, hy, w - 24 * u);
    ctx.textAlign = 'left';
  }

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
