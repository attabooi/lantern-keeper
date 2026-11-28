// 등불지기 — 진입점: 루프, 입력, 화면 전환
// 화면(screen): ready(첫 방문: 첫 입력 = 시작) | title(재방문 허브) | play | levelup | paused | end | shop | ad(광고 중, 입력 차단)
import {
  createGame, update, chooseUpgrade, reroll, revive, continueEndless,
  botInput, botChoose, upgradeMax, EVOLUTIONS, LIGHT_DEATH,
} from './sim.js';
import { createRenderer, resize, draw, viewRadius } from './render.js';
import {
  initAudio, playEvent, setMuted, isMuted, isSilent, suspendAudio, resumeAudio,
  setAdMuted, setSdkMuted, audioContext, audioMaster,
} from './audio.js';
import { createMusic } from './music.js';
import { Platform } from './platform.js';
import { BUILD } from './build-config.js';
import { load, save, setBackend, loadRaw } from './storage.js';
import { t, setLang, getLang, detectLang, applyDom, LANGS } from './i18n.js';
import { META_UPGRADES, normalizeLevels, costOf, metaMods, runReward, buy } from './meta.js';

export const MAX_TIER = 5; // 밤 1~6

const params = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// 디버그 파라미터는 로컬 개발 주소에서만 (포털 'clean build' 요건). ?lang 은 어디서나 허용.
const dbg = (k) => (LOCAL ? params.get(k) : null);
const AUTOPLAY = LOCAL && params.has('autoplay');
const COVER = LOCAL && params.has('cover');
const TRAILER = LOCAL && params.has('trailer'); // 미리보기 영상: 커버 정지 화면 → 자동 플레이
const IMMORTAL = LOCAL && params.has('immortal'); // 홍보 캡처: 빛이 60% 아래로 안 떨어짐
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const R = createRenderer(canvas);

// ---- 디버그 훅 (테스트용) ----
const debug = { errors: [], frames: 0, steps: 0 };
window.__lk = debug;
window.addEventListener('error', (e) => debug.errors.push(String(e.message || e)));
window.addEventListener('unhandledrejection', (e) => debug.errors.push(String(e.reason)));

// 포털 iframe 안에서 방향키·스페이스·휠이 바깥 페이지를 스크롤하지 않게, 길게 눌러 메뉴 방지
window.addEventListener('keydown', (ev) => {
  if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar'].includes(ev.key)) ev.preventDefault();
});
window.addEventListener('wheel', (ev) => ev.preventDefault(), { passive: false });
document.addEventListener('contextmenu', (ev) => ev.preventDefault());

// ---- 저장 데이터 ----
const state = {
  best: { time: 0, kills: 0, wins: 0, runs: 0, endless: 0 },
  shards: 0,
  levels: normalizeLevels(null),
  tier: 0, // 고른 밤 단계
  tiersCleared: 0, // 새벽을 맞은 가장 높은 밤 + 1
  tutorial: false,
};
function loadSave() {
  const s0 = load('save', null) || {};
  const legacyBest = load('best', null); // v0.1 기록 이전
  state.best = { time: 0, kills: 0, wins: 0, runs: 0, endless: 0, ...(s0.best || legacyBest || {}) };
  state.shards = Math.max(0, Math.floor(Number(s0.shards) || 0));
  state.levels = normalizeLevels(s0.levels);
  state.tiersCleared = Math.max(0, Math.min(MAX_TIER + 1, Math.floor(Number(s0.tiersCleared) || (state.best.wins > 0 ? 1 : 0))));
  state.tier = Math.max(0, Math.min(Math.floor(Number(s0.tier) || 0), Math.min(MAX_TIER, state.tiersCleared)));
  state.tutorial = !!s0.tutorial || state.best.runs > 0;
}
function persist() {
  save('save', {
    best: state.best, shards: state.shards, levels: state.levels,
    tier: state.tier, tiersCleared: state.tiersCleared, tutorial: state.tutorial,
  });
}
loadSave();

// ---- 언어 ----
let langChosen = load('lang', null); // 플레이어가 직접 고른 언어가 있으면 그것이 최우선
setLang(detectLang(params));
if (COVER) {
  document.body.classList.add('cover');
  if (params.get('cover') === 'en') document.body.classList.add('en');
  setLang(params.get('cover') === 'en' ? 'en' : 'ko');
}
if (TRAILER) {
  document.body.classList.add('cover', 'trailer');
  if (params.get('lang')) setLang(params.get('lang'));
}

// ---- 소리 ----
if (load('muted', false) === true) setMuted(true);
let music = null;
function ensureAudio() {
  initAudio();
  const ac = audioContext();
  if (ac && !music) music = createMusic(ac, audioMaster());
}
Platform.setHooks({
  adMute: () => setAdMuted(true),
  adUnmute: () => setAdMuted(false),
  sdkMute: (m) => {
    setSdkMuted(m);
    syncMuteIcon();
  },
});

// ---- 상태 ----
let g = null;
let screen = 'title';
let shopReturn = 'title';
let seed = Number(dbg('seed')) || Date.now() % 100000;
let banner = null; // { text, life, color }
let hint = null; // { text, life }
const hintQueue = [];
const hintsShown = new Set();
let pendingReward = 0;
let rewardCommitted = true;
let doubled = false;
let reviveOffered = false;
let reviveTimer = 0;
let adReviveUsedThisSession = false; // 광고 부활은 세션당 1번 (CG: 목숨 잃을 때마다 제안 금지)
let bossCheered = false; // happytime 은 세션 첫 보스 처치 + 새벽에만
let endLockUntil = 0;
let againArmed = false;
let cardsArmed = false;
let levelupLockUntil = 0;
let autoTimer = 0;
let lastHurtAt = -99;

// 노치·홈 인디케이터 (safe-area) 를 캔버스 HUD 에도 반영
const safeProbe = document.createElement('div');
safeProbe.style.cssText =
  'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
document.body.appendChild(safeProbe);

function fit() {
  const r = canvas.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return; // 0 크기(접힌 iframe)는 무시하고 마지막 값 유지
  resize(R, r.width, r.height);
  const cs = getComputedStyle(safeProbe);
  R.safe = {
    t: parseFloat(cs.paddingTop) || 0,
    r: parseFloat(cs.paddingRight) || 0,
    b: parseFloat(cs.paddingBottom) || 0,
    l: parseFloat(cs.paddingLeft) || 0,
  };
  if (g) g.viewRadius = viewRadius(R);
  if (titleGame) titleGame.viewRadius = viewRadius(R);
}
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 200));

function show(id, on) {
  const el = $(id);
  if (el) el.classList.toggle('hidden', !on);
}
function hideOverlays() {
  for (const id of ['ready', 'title', 'end', 'levelup', 'pause', 'shop']) show(id, false);
}
function syncHud() {
  show('hud', !COVER && !TRAILER);
  show('pauseBtn', screen === 'play' || screen === 'paused');
  show('langBtnHud', screen === 'ready');
}
function syncMuteIcon() {
  $('mute').textContent = isSilent() ? '🔇' : '🔊';
}
function refreshTexts() {
  applyDom();
  syncMuteIcon();
  renderTitle();
  updateShopDots();
  $('langBtnHud').textContent = getLang() === 'ko' ? 'EN' : '한국어';
}

// ---- 판 시작 ----
function newGame() {
  const firstEver = state.best.runs === 0 && !AUTOPLAY && !COVER && !TRAILER;
  const opts = { tier: AUTOPLAY || COVER || TRAILER ? Number(dbg('tier')) || 0 : state.tier };
  if (firstEver) {
    opts.grace = 60; // 첫 판: 60초 동안은 꺼지지 않음
    opts.opener = 8; // 첫 8초: 힘 맛보기 → '밤이 내린다'
  }
  const game = createGame(seed++, metaMods(state.levels), opts);
  game.viewRadius = viewRadius(R);
  game.firstEver = firstEver;
  return game;
}

function startRun() {
  if (!['title', 'end', 'ad', 'ready'].includes(screen)) return;
  clearTimeout(autoTimer);
  clearInterval(reviveTimer);
  ensureAudio();
  commitReward();
  if (screen !== 'ready' || !g) g = newGame();
  const w = Number(dbg('warp')) || 0;
  if (w) warp(g, w); // 홍보 캡처용: N초 앞으로 감기
  screen = 'play';
  doubled = false;
  reviveOffered = false;
  banner = null;
  hint = null;
  hintQueue.length = 0;
  lastHurtAt = -99;
  acc = 0;
  hideOverlays();
  syncHud();
  if (music) {
    music.set({ dawn: false, intensity: 0, lowLight: 0 });
    music.start();
  }
  playEvent('start');
  if (!state.tutorial && !AUTOPLAY) showHint(isTouch() ? 'hint.moveTouch' : 'hint.movePc', 4);
  Platform.gameplayStart();
}

function isTouch() {
  try {
    return matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function showHint(key, secs = 4) {
  if (AUTOPLAY || COVER || TRAILER || hintsShown.has(key)) return;
  hintsShown.add(key);
  const h = { text: t(key), life: secs };
  if (hint) hintQueue.push(h);
  else hint = h;
}
function showBanner(text, color, secs = 2.2) {
  banner = { text, color, life: secs };
}

// ---- 입력 ----
const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  resumeAudio(); // iOS: 사용자 입력 안에서만 재개 가능
  if (screen === 'ad') return; // 광고 중 입력 차단
  if (e.repeat) return; // 꾹 누를 때 토글이 깜빡이지 않게
  if (MOVE_KEYS.includes(e.code) && (screen === 'ready' || screen === 'title')) {
    startRun(); // 첫 입력 = 시작 (누른 키는 그대로 이동에 쓰임)
    return;
  }
  if (screen === 'levelup') {
    if (['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].includes(e.code)) pick(Number(e.code.slice(-1)) - 1);
    if (e.code === 'KeyR') doReroll();
    return;
  }
  if (screen === 'play' || screen === 'paused') {
    if (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Space') {
      e.preventDefault();
      togglePause();
      return;
    }
    if (e.code === 'Enter') e.preventDefault(); // 포커스 남은 버튼이 눌리지 않게
  }
  if (e.code === 'Escape' && screen === 'shop') closeShop();
  if ((e.code === 'Enter' || e.code === 'Space') && (screen === 'title' || screen === 'ready')) {
    e.preventDefault();
    startRun();
  } else if ((e.code === 'Enter' || e.code === 'Space') && screen === 'end') {
    e.preventDefault();
    if (performance.now() >= endLockUntil) again();
  }
  if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  stick = null;
});

let stick = null; // { id, ox, oy, dx, dy } (CSS px)
function localXY(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function onCanvasDown(e) {
  ensureAudio();
  resumeAudio();
  if (screen === 'ready') startRun(); // 첫 방문: 화면을 누르는 순간 시작
  if (screen !== 'play') return;
  if (stick) return; // 먼저 누른 손가락이 조이스틱을 가짐 (멀티터치에 뺏기지 않게)
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
  const q = localXY(e);
  stick = { id: e.pointerId, ox: q.x, oy: q.y, dx: 0, dy: 0 };
}
canvas.addEventListener('pointerdown', onCanvasDown);
$('ready').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  onCanvasDown(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  const q = localXY(e);
  let dx = (q.x - stick.ox) / 44, dy = (q.y - stick.oy) / 44;
  const l = Math.hypot(dx, dy);
  if (l > 1) {
    // 손가락을 멀리 끌면 조이스틱 중심이 따라옴
    stick.ox += (dx / l) * (l - 1) * 44;
    stick.oy += (dy / l) * (l - 1) * 44;
    dx /= l;
    dy /= l;
  }
  stick.dx = dx;
  stick.dy = dy;
});
const endStick = (e) => {
  if (stick && e.pointerId === stick.id) stick = null;
};
canvas.addEventListener('pointerup', endStick);
canvas.addEventListener('pointercancel', endStick);
canvas.addEventListener('lostpointercapture', endStick);

function readInput() {
  if (AUTOPLAY || TRAILER) return botInput(g);
  let x = 0, y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  if (stick) {
    const l = Math.hypot(stick.dx, stick.dy);
    if (l > 0.15) {
      x += stick.dx;
      y += stick.dy;
    }
  }
  return { x, y };
}

// ---- 레벨업 ----
function upgradeName(id) {
  if (id.startsWith('evo_')) return t(`evo.${id}.name`);
  return t(`up.${id}.name`);
}
function partnerOf(id) {
  for (const ev of EVOLUTIONS) {
    if (ev.main === id) return ev.sub;
    if (ev.sub === id) return ev.main;
  }
  return null;
}
function evolvedWith(id) {
  return EVOLUTIONS.some((ev) => (ev.main === id || ev.sub === id) && g.evo[ev.id]);
}
$('cards').addEventListener('pointerdown', () => {
  cardsArmed = true; // 레벨업 창이 열린 '뒤' 카드 위에서 시작된 누름만 인정 (탭 관통 방지)
});
function openLevelup() {
  screen = 'levelup';
  stick = null;
  cardsArmed = false;
  Platform.gameplayStop('menu');
  const box = $('cards');
  box.innerHTML = '';
  g.choices.forEach((id, i) => {
    const b = document.createElement('button');
    b.className = 'card';
    const key = `<span class="key">${i + 1}</span>`;
    if (id.startsWith('evo_')) {
      b.classList.add('evo');
      b.innerHTML = `${key}<small>${t('lv.evo')}</small><b>${t(`evo.${id}.name`)}</b><span>${t(`evo.${id}.desc`)}</span>`;
    } else if (id === 'refill') {
      b.innerHTML = `${key}<b>${t('up.refill.name')}</b><span>${t('up.refill.desc')}</span>`;
    } else {
      const borrowed = (g.openerBoost && g.openerBoost[id]) || 0;
      const lv = g.lv[id] - borrowed;
      const max = upgradeMax(id);
      const next = lv + 1 >= max ? t('lv.max') : `Lv.${lv + 1}`;
      const partner = partnerOf(id);
      const pairTxt = partner && !evolvedWith(id) ? `<span class="pair">${t('lv.pair', { name: upgradeName(partner) })}</span>` : '';
      b.innerHTML = `${key}${lv === 0 ? `<span class="tagNew">${t('lv.new')}</span>` : ''}<b>${t(`up.${id}.name`)}</b><small>${next}${borrowed ? ` · ${t('lv.borrowed', { n: borrowed })}` : ''}</small><span>${t(`up.${id}.desc`)}</span>${pairTxt}`;
    }
    b.addEventListener('click', (e) => {
      if (cardsArmed || e.detail === 0) pick(i); // e.detail 0 = 키보드/스크립트 클릭
    });
    box.appendChild(b);
  });
  const rb = $('rerollBtn');
  rb.textContent = t('lv.reroll', { n: g.rerolls });
  rb.classList.toggle('hidden', !(g.rerolls > 0));
  show('levelup', true);
  syncHud();
  box.classList.add('locked');
  levelupLockUntil = performance.now() + 450;
  setTimeout(() => box.classList.remove('locked'), 450);
}
function pick(i) {
  if (screen !== 'levelup' || performance.now() < levelupLockUntil) return;
  if (chooseUpgrade(g, i)) {
    show('levelup', false);
    screen = 'play';
    syncHud();
    handleEvents();
    Platform.gameplayStart();
  }
}
function doReroll() {
  if (screen !== 'levelup' || performance.now() < levelupLockUntil) return;
  if (reroll(g)) {
    handleEvents();
    openLevelup();
  }
}
$('rerollBtn').addEventListener('click', doReroll);

// ---- 일시정지 / 음소거 / 언어 ----
function togglePause(reason = 'pause') {
  if (screen === 'play') {
    screen = 'paused';
    stick = null;
    show('pause', true);
    syncHud();
    Platform.gameplayStop(reason);
    suspendAudio();
  } else if (screen === 'paused') {
    screen = 'play';
    show('pause', false);
    syncHud();
    Platform.gameplayStart();
    resumeAudio();
  }
}
function toggleMute() {
  ensureAudio();
  setMuted(!isMuted());
  save('muted', isMuted());
  syncMuteIcon();
}
function toggleLang() {
  const next = getLang() === 'ko' ? 'en' : 'ko';
  setLang(next, true);
  langChosen = next;
  refreshTexts();
}
// 아이콘 버튼은 포커스를 갖지 않게 (Space/Enter 가 다시 누르는 문제 방지)
for (const id of ['mute', 'pauseBtn', 'langBtnHud']) {
  $(id).addEventListener('pointerdown', (e) => e.preventDefault());
}
$('mute').addEventListener('click', (e) => {
  e.currentTarget.blur();
  toggleMute();
});
$('pauseBtn').addEventListener('click', (e) => {
  e.currentTarget.blur();
  togglePause();
});
$('langBtnHud').addEventListener('click', (e) => {
  e.currentTarget.blur();
  toggleLang();
});
$('langBtn').addEventListener('click', toggleLang);
$('resume').addEventListener('click', togglePause);
$('giveUp').addEventListener('click', () => {
  if (screen !== 'paused') return;
  resumeAudio();
  g.state = 'dead';
  g.gaveUp = true;
  endRun(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (screen === 'play' && !AUTOPLAY && !TRAILER) togglePause('blur');
    else suspendAudio();
  } else if (screen !== 'paused') resumeAudio();
});

// ---- 종료 / 보상 ----
function fmtTime(s) {
  const mm = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${mm}:${String(ss).padStart(2, '0')}`;
}
function tierMul(tier) {
  return 1 + 0.25 * tier;
}
function currentReward() {
  const base = runReward({
    time: g.time,
    bossKills: g.bossKills,
    kills: g.kills,
    killsAtDawn: g.killsAtDawn,
    won: g.state === 'won' || g.endless,
  });
  return Math.round(base * tierMul(g.tier));
}
function commitReward() {
  if (rewardCommitted) return;
  rewardCommitted = true;
  state.shards += pendingReward;
  pendingReward = 0;
  persist();
  updateShopDots();
}
function cheapestCost() {
  let c = Infinity;
  for (const u of META_UPGRADES) c = Math.min(c, costOf(u.id, state.levels[u.id]));
  return c;
}

function endRun(won) {
  screen = 'end';
  stick = null;
  Platform.gameplayStop('end');
  clearInterval(reviveTimer);
  if (music) music.set({ dawn: won, intensity: 0, lowLight: 0 });
  if (!won && music) music.stop();
  const newBest = g.time > state.best.time && !g.endless;
  // 보상은 '다시/처음으로/공방'을 누를 때 확정 (부활·무한 모드로 이어지면 판이 계속되므로)
  pendingReward = currentReward();
  rewardCommitted = false;
  $('endTitle').textContent = won ? t('end.won') : g.endless ? t('end.endlessTitle') : t('end.dead');
  $('endTitle').className = won ? 'won' : '';
  $('endStats').innerHTML =
    `${t('end.time')} <b>${fmtTime(g.time)}</b>${newBest && !won ? ` <em>${t('end.newBest')}</em>` : ''}<br>` +
    `${t('end.kills')} <b>${g.kills}</b> · ${t('end.level')} <b>${g.level}</b>${g.tier ? ` · ${t('tier.name', { n: g.tier + 1 })}` : ''}`;
  $('endReward').textContent = t('end.reward', { n: pendingReward });
  // 왜 죽었는지 + 다음 판 조언 / 새벽 정화
  let why = '';
  if (won) why = g.dawnBurned ? t('end.dawnBurned', { n: g.dawnBurned }) : '';
  else if (!g.endless && !g.gaveUp) {
    const key = `cause.${g.cause || 'other'}`;
    why = `${t('end.dawnPct', { p: Math.min(99, Math.floor((g.time / 300) * 100)) })} · ${t(['decay', 'boss', 'orb', 'brute', 'runner', 'charger', 'elite'].includes(g.cause) ? key : 'cause.other')}`;
  }
  $('endWhy').textContent = why;

  // 기록 (부활 뒤 다시 죽어도 판 수는 1번만)
  if (!g.counted) state.best.runs = (state.best.runs || 0) + 1;
  g.counted = true;
  if (newBest) state.best.time = g.time;
  if (g.kills > state.best.kills) state.best.kills = g.kills;
  let unlockedTier = 0;
  if (won && !g.winCounted) {
    g.winCounted = true;
    state.best.wins = (state.best.wins || 0) + 1;
    if (g.tier + 1 > state.tiersCleared) {
      state.tiersCleared = Math.min(MAX_TIER + 1, g.tier + 1);
      if (g.tier + 1 <= MAX_TIER) {
        unlockedTier = g.tier + 2;
        state.tier = g.tier + 1; // 새벽 뒤 '한 판 더' = 다음 밤 도전
      }
    }
    Platform.happytime();
  }
  if (g.endless) state.best.endless = Math.max(state.best.endless || 0, g.time);
  if (!state.tutorial) state.tutorial = true;
  persist();

  // 다음 목표: 새 밤 해금 > 다음 강화까지
  const goal = $('endGoal');
  if (unlockedTier) {
    goal.innerHTML = `<b>${t('end.tierUnlocked', { n: unlockedTier })}</b>`;
  } else {
    const need = cheapestCost();
    const have = state.shards + pendingReward;
    if (Number.isFinite(need)) {
      const pct = Math.min(100, Math.round((have / need) * 100));
      goal.innerHTML = have >= need ? `<b>${t('end.canBuy')}</b>` : `${t('end.nextGoal', { n: need - have })}<span class="bar"><i style="width:${pct}%"></i></span>`;
    } else goal.textContent = '';
  }

  // 부활: 공방 부활(무료) 우선 → 광고 부활 (첫 판 제외, 60초 이상, 세션당 1번)
  const canMetaRevive = !won && !g.gaveUp && g.revives > 0;
  const adEligible = !won && !g.gaveUp && !canMetaRevive && !g.firstEver && g.time >= 60 && !adReviveUsedThisSession;
  reviveOffered = adEligible && Platform.hasRewarded;
  const rb = $('reviveBtn');
  rb.dataset.mode = canMetaRevive ? 'meta' : 'ad';
  $('reviveLabel').textContent = canMetaRevive ? t('end.revive') : t('end.reviveAd');
  show('reviveBtn', canMetaRevive || reviveOffered);
  const note = adEligible && Platform.adblock && Platform.adblockNotice;
  $('reviveNote').textContent = note ? t('end.adblock') : '';
  show('reviveNote', !!note);
  if (reviveOffered) {
    let left = 5;
    $('reviveT').textContent = String(left);
    reviveTimer = setInterval(() => {
      left--;
      $('reviveT').textContent = String(left);
      if (left <= 0) {
        clearInterval(reviveTimer);
        show('reviveBtn', false);
      }
    }, 1000);
  } else $('reviveT').textContent = '';
  show('endlessBtn', won);
  $('again').textContent = won && unlockedTier ? t('end.nextNight', { n: unlockedTier }) : t('end.again');
  show('doubleBtn', !doubled && !reviveOffered && !canMetaRevive && Platform.hasRewarded && pendingReward >= 10);
  $('endTip').textContent = won ? t('end.wins', { n: state.best.wins }) : t(`tip.${Math.floor(Math.random() * 9)}`);

  show('end', true);
  syncHud();
  // 죽는 순간의 탭·누름이 바로 재시작으로 이어지지 않게 잠시 잠금
  againArmed = false;
  $('again').classList.add('locked');
  endLockUntil = performance.now() + 800;
  setTimeout(() => $('again').classList.remove('locked'), 800);
}

$('again').addEventListener('pointerdown', () => {
  againArmed = true;
});
$('again').addEventListener('click', (e) => {
  if (againArmed || e.detail === 0) again();
});

$('reviveBtn').addEventListener('click', async () => {
  if (screen !== 'end' || g.state !== 'dead' || performance.now() < endLockUntil) return;
  clearInterval(reviveTimer);
  if ($('reviveBtn').dataset.mode === 'meta') {
    g.revives--;
    doRevive();
    return;
  }
  if (!reviveOffered) return;
  adReviveUsedThisSession = true;
  screen = 'ad';
  show('end', false);
  const ok = await Platform.rewardedBreak();
  if (ok && g.state === 'dead') doRevive();
  else {
    screen = 'end';
    show('reviveBtn', false);
    show('end', true);
  }
});
function doRevive() {
  if (!revive(g)) return;
  pendingReward = 0;
  rewardCommitted = true;
  reviveOffered = false;
  hideOverlays();
  screen = 'play';
  syncHud();
  acc = 0;
  if (music) music.start();
  handleEvents();
  Platform.gameplayStart();
}
$('endlessBtn').addEventListener('click', () => {
  if (screen !== 'end' || g.state !== 'won') return;
  continueEndless(g);
  pendingReward = 0;
  rewardCommitted = true;
  hideOverlays();
  screen = 'play';
  syncHud();
  acc = 0;
  if (music) {
    music.set({ dawn: false });
    music.start();
  }
  handleEvents();
  Platform.gameplayStart();
});
$('doubleBtn').addEventListener('click', async () => {
  if (screen !== 'end' || doubled || rewardCommitted) return;
  screen = 'ad';
  show('end', false);
  const ok = await Platform.rewardedBreak();
  screen = 'end';
  show('end', true);
  if (ok) {
    doubled = true;
    pendingReward *= 2;
    $('endReward').textContent = t('end.reward', { n: pendingReward });
  }
  show('doubleBtn', false);
});

async function again() {
  if (screen !== 'end' || performance.now() < endLockUntil) return; // 더블클릭·Enter 연타 차단
  clearInterval(reviveTimer);
  commitReward();
  screen = 'ad';
  show('end', false);
  // 보상형 부활을 제안했던 사망 화면 뒤에는 중간광고를 붙이지 않음 (CrazyGames 규정)
  if (!reviveOffered || Platform.midgameAfterRewardOffer) await Platform.commercialBreak();
  reviveOffered = false;
  startRun();
}
function goHome() {
  if (screen === 'ad') return;
  clearInterval(reviveTimer);
  commitReward();
  hideOverlays();
  screen = 'title';
  if (music) music.stop();
  g = null;
  show('title', true);
  syncHud();
  renderTitle();
}
$('start').addEventListener('click', startRun);
$('homeBtn').addEventListener('click', goHome);

// ---- 타이틀 허브: 밤 단계 ----
function renderTitle() {
  const b = state.best;
  $('best').textContent = b.time > 0 ? t('title.best', { time: fmtTime(b.time), wins: b.wins || 0 }) : '';
  const box = $('tiers');
  box.innerHTML = '';
  const maxSel = Math.min(MAX_TIER, state.tiersCleared);
  show('tierRow', maxSel > 0);
  for (let i = 0; i <= Math.min(MAX_TIER, maxSel + 1); i++) {
    const btn = document.createElement('button');
    btn.className = 'tier' + (i === state.tier ? ' on' : '');
    const locked = i > maxSel;
    btn.disabled = locked;
    btn.innerHTML = `${locked ? '🔒 ' : ''}${t('tier.name', { n: i + 1 })}${i > 0 ? `<small>+${Math.round((tierMul(i) - 1) * 100)}%</small>` : ''}`;
    btn.addEventListener('click', () => {
      state.tier = i;
      persist();
      renderTitle();
    });
    box.appendChild(btn);
  }
}

// ---- 공방 ----
function affordable() {
  return META_UPGRADES.some((u) => state.shards >= costOf(u.id, state.levels[u.id]));
}
function updateShopDots() {
  const on = affordable();
  show('shopDot', on);
  show('shopDot2', on);
}
function openShop(from) {
  if (screen === 'ad') return;
  clearInterval(reviveTimer);
  commitReward();
  shopReturn = from;
  screen = 'shop';
  show('title', false);
  show('end', false);
  show('shop', true);
  syncHud();
  renderShop();
}
function renderShop() {
  $('shards').textContent = t('shop.shards', { n: state.shards });
  const box = $('shopItems');
  box.innerHTML = '';
  for (const u of META_UPGRADES) {
    const lv = state.levels[u.id];
    const cost = costOf(u.id, lv);
    const row = document.createElement('div');
    row.className = 'shopItem';
    const pips = '●'.repeat(lv) + '○'.repeat(u.max - lv);
    row.innerHTML = `<div class="info"><b>${t(`meta.${u.id}.name`)}</b><span>${t(`meta.${u.id}.desc`)}</span><div class="pips">${pips}</div></div>`;
    const btn = document.createElement('button');
    if (!Number.isFinite(cost)) {
      btn.textContent = t('shop.max');
      btn.disabled = true;
    } else {
      btn.textContent = t('shop.buy', { n: cost });
      btn.disabled = state.shards < cost;
      btn.addEventListener('click', () => {
        if (buy(state, u.id)) {
          ensureAudio();
          playEvent('buy');
          persist();
          renderShop();
          updateShopDots();
        }
      });
    }
    row.appendChild(btn);
    box.appendChild(row);
  }
}
function closeShop() {
  show('shop', false);
  if (shopReturn === 'end') goHome(); // 보상은 이미 확정됨
  else {
    screen = 'title';
    show('title', true);
    syncHud();
    renderTitle();
  }
}
$('shopBtn').addEventListener('click', () => openShop('title'));
$('shopBtn2').addEventListener('click', () => openShop('end'));
$('shopClose').addEventListener('click', closeShop);

// ---- 이벤트 → 소리/흔들림/알림 ----
function handleEvents() {
  for (const ev of g.events) {
    playEvent(ev.t);
    switch (ev.t) {
      case 'hurt':
        R.shake = Math.max(R.shake, ev.src === 'boss' ? 12 : 6);
        lastHurtAt = g.time;
        R.hurtFlash = 1;
        if (!state.tutorial) showHint('hint.hurt', 4);
        break;
      case 'boss':
        R.shake = Math.max(R.shake, 10);
        showBanner(t('banner.boss'), '#ff8af5');
        break;
      case 'bosskill':
        R.shake = Math.max(R.shake, 12);
        showBanner(t('banner.bosskill'), '#fff1b8');
        if (!bossCheered) {
          bossCheered = true;
          Platform.happytime();
        }
        break;
      case 'nova':
        R.shake = Math.max(R.shake, 2);
        break;
      case 'ring':
        showBanner(t('banner.ring'), '#ff9a6b');
        break;
      case 'chest':
        showBanner(t('banner.chest'), '#ffd36b', 1.6);
        break;
      case 'evolve':
        showBanner(t('banner.evolve', { name: t(`evo.${ev.id}.name`) }), '#fff1b8', 2.6);
        break;
      case 'revive':
        showBanner(t('banner.revive'), '#ffd36b');
        R.shake = Math.max(R.shake, 8);
        break;
      case 'endless':
        showBanner(t('banner.endless'), '#c9b8ff', 2.6);
        break;
      case 'nightfall':
        showBanner(t('banner.nightfall'), '#c9b8ff', 3);
        R.shake = Math.max(R.shake, 6);
        break;
      case 'pickup':
        if (!state.tutorial) showHint('hint.ember', 4);
        break;
      default:
        break;
    }
  }
  g.events.length = 0;
}

// ---- 루프 ----
const STEP = 1 / 60;
let acc = 0;
let lastT = performance.now();
function warp(game, seconds) {
  while (game.time < seconds && (game.state === 'play' || game.state === 'levelup')) {
    if (game.state === 'levelup') chooseUpgrade(game, botChoose(game));
    update(game, STEP, botInput(game));
    game.events.length = 0;
  }
  if (game.state !== 'play' && game.state !== 'levelup') game.state = 'play';
}
let titleGame = null;
function newTitleGame() {
  const tg = createGame(7); // 타이틀 화면 배경용 데모
  tg.viewRadius = viewRadius(R);
  if (COVER || TRAILER) warp(tg, Number(dbg('coverwarp')) || 40); // 커버 캡처만 빨리감기 (평소엔 로딩 지연 방지)
  return tg;
}
fit();
titleGame = newTitleGame();

function musicTick() {
  if (!music || !g) return;
  const frac = Math.max(0, (g.light - LIGHT_DEATH) / (g.lightMax - LIGHT_DEATH));
  let nearCount = 0;
  let boss = false;
  for (const e of g.enemies) {
    if (e.type === 'boss') boss = true;
    if ((e.x - g.player.x) ** 2 + (e.y - g.player.y) ** 2 < 220 * 220) nearCount++;
  }
  music.set({ intensity: Math.min(1, nearCount / 40 + (boss ? 0.5 : 0)), lowLight: frac < 0.3 ? 1 - frac / 0.3 : 0 });
}

let musicT = 0;
let trailerT = 0;
let qT = 0, qS = 0, qN = 0, qGood = 0;
function adaptQuality(dt) {
  qT += dt;
  qS += dt;
  qN++;
  if (qT < 2) return;
  const avg = qS / qN, s = R.renderScale || 1;
  qT = qS = qN = 0;
  if (avg > 0.024 && s > 0.5) {
    R.renderScale = s > 0.75 ? 0.75 : 0.5;
    qGood = 0;
    fit();
  } else if (avg < 0.0175 && (qGood += 2) >= 10 && s < 1) {
    R.renderScale = s < 0.75 ? 0.75 : 1;
    qGood = 0;
    fit();
  }
}
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  debug.frames++;
  if (!R.w || !R.h) fit();
  try {
    if (TRAILER && screen === 'title') {
      // 미리보기 영상: 처음 1.2초는 커버(정지 화면), 그다음 자동 플레이
      trailerT += dt;
      draw(R, titleGame, { cover: true, coverArt: true, lang: getLang(), noTitle: params.has('notext') });
      if (trailerT > 1.2) {
        document.body.classList.remove('cover');
        screen = 'ready';
        g = newGame();
        startRun();
      }
    } else if (screen === 'ready') {
      // 첫 방문: 실제 판을 t=0 에서 멈춘 채 보여 주고, 첫 입력을 기다림
      draw(R, g, { t, ready: true, touch: isTouch() });
    } else if (screen === 'title' || (screen === 'shop' && shopReturn === 'title') || !g) {
      if (titleGame.state === 'levelup') chooseUpgrade(titleGame, botChoose(titleGame));
      if (titleGame.state !== 'play' || titleGame.time > 120) titleGame = newTitleGame();
      update(titleGame, Math.min(dt, 0.05), botInput(titleGame));
      titleGame.events.length = 0;
      draw(R, titleGame, COVER ? { cover: true, coverArt: true, lang: getLang(), noTitle: params.has('notext') } : null);
    } else {
      if (screen === 'play' && R.w > 1) {
        if (!COVER && !TRAILER) adaptQuality(dt);
        acc += dt;
        let steps = 0;
        while (acc >= STEP && screen === 'play' && steps < 6) {
          acc -= STEP;
          steps++;
          update(g, STEP, readInput());
          if (IMMORTAL) g.light = Math.max(g.light, g.lightMax * 0.6); // 홍보 캡처 전용 (로컬에서만)
          debug.steps++;
          handleEvents();
          if (g.state === 'levelup') {
            if (AUTOPLAY || TRAILER || g.choices.every((c) => c === 'refill')) {
              chooseUpgrade(g, AUTOPLAY || TRAILER ? botChoose(g) : 0);
              handleEvents();
            } else openLevelup();
          } else if (g.state === 'dead' || g.state === 'won') {
            endRun(g.state === 'won');
            if (AUTOPLAY) {
              clearTimeout(autoTimer);
              autoTimer = setTimeout(() => {
                endLockUntil = 0;
                if (screen === 'end') again();
              }, 1500);
            }
          }
        }
        if (steps >= 6) acc = 0; // 너무 밀리면 따라잡기 포기 (저사양 기기 보호)
        if (banner) banner.life -= dt;
        if (hint) {
          hint.life -= dt;
          if (hint.life <= 0) hint = hintQueue.shift() || null;
        }
        if (!state.tutorial && g.time > 12 && g.time < 30) showHint('hint.burn', 4);
        if (!state.tutorial && g.light < g.lightMax * 0.5 && g.time - lastHurtAt > 4) showHint('hint.decay', 5);
        musicT -= dt;
        if (musicT <= 0) {
          musicT = 0.25;
          musicTick();
        }
      } else acc = 0;
      R.shake = Math.max(0, R.shake - dt * 30);
      R.hurtFlash = Math.max(0, R.hurtFlash - dt * 4);
      draw(R, g, {
        stick: screen === 'play' ? stick : null,
        t,
        banner,
        hint: hint ? hint.text : null,
        hideHud: TRAILER,
      });
    }
  } catch (err) {
    debug.errors.push(String(err && err.stack ? err.stack : err));
    console.error(err);
  }
  requestAnimationFrame(frame);
}

// 테스트/디버그용 (열거되지 않는 getter 라 JSON 직렬화엔 안 나옴)
Object.defineProperty(debug, 'game', { get: () => g });
Object.defineProperty(debug, 'screen', { get: () => screen });
Object.defineProperty(debug, 'save', { get: () => state });
Object.defineProperty(debug, 'platform', { get: () => Platform });

// PWA (GitHub Pages 웹 버전만)
if (BUILD.target === 'web' && 'serviceWorker' in navigator && location.protocol === 'https:' && !AUTOPLAY) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---- 첫 화면 ----
function enterFirstScreen() {
  hideOverlays();
  if (AUTOPLAY) {
    screen = 'title';
    startRun();
  } else if (COVER || TRAILER) {
    screen = 'title';
  } else if (state.best.runs === 0) {
    // 첫 방문: 타이틀 없이 바로 게임 화면, 첫 입력 = 시작 (Poki/CG '바로 플레이' 권장)
    g = newGame();
    screen = 'ready';
    show('ready', true);
  } else {
    screen = 'title';
    show('title', true);
  }
  syncHud();
  refreshTexts();
}
enterFirstScreen();
// 렌더 루프는 SDK 를 기다리지 않고 바로 시작 (SDK 가 늦거나 막혀도 화면이 멈추지 않게)
requestAnimationFrame(frame);

Platform.init()
  .catch(() => {})
  .then(() => {
    // 포털 저장소(CrazyGames data 모듈)가 있으면 그쪽으로 옮겨서 사용
    const backend = Platform.storageBackend && Platform.storageBackend();
    if (backend) {
      try {
        if (backend.getItem('lk_save') == null) {
          const local = loadRaw('save');
          if (local != null) backend.setItem('lk_save', local);
        }
      } catch {}
      setBackend(backend);
      loadSave();
    }
    // 플레이어가 직접 고른 언어가 없으면 포털이 아는 언어를 따름
    const pl = Platform.language && Platform.language();
    if (!langChosen && !params.get('lang') && !COVER && pl && LANGS.includes(pl)) setLang(pl);
    refreshTexts();
    Platform.loadingFinished();
  });
