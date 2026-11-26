// 등불지기 — 진입점: 루프, 입력, 화면 전환
import { createGame, update, chooseUpgrade, upgradeInfo, botInput, botChoose, RUN_LENGTH } from './sim.js';
import { createRenderer, resize, draw, viewRadius } from './render.js';
import { initAudio, playEvent, setMuted, isMuted, suspendAudio, resumeAudio } from './audio.js';
import { Platform } from './platform.js';

const params = new URLSearchParams(location.search);
const AUTOPLAY = params.has('autoplay');
if (params.has('cover')) {
  // 홍보 커버 캡처용 (?cover=1 한국어, ?cover=en 영어)
  document.body.classList.add('cover');
  if (params.get('cover') === 'en') {
    document.body.classList.add('en');
    document.querySelector('#title h1').textContent = 'Lantern Keeper';
    document.querySelector('#title .sub').textContent = '등불지기';
    document.querySelector('#title .tag').textContent = 'Your light is your life. Survive until dawn.';
  }
}
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const R = createRenderer(canvas);

const debug = { errors: [], frames: 0, steps: 0 };
window.__lk = debug;
window.addEventListener('error', (e) => debug.errors.push(String(e.message || e)));
window.addEventListener('unhandledrejection', (e) => debug.errors.push(String(e.reason)));

// ---- 저장 (시크릿 모드 등에서 실패해도 동작) ----
function loadBest() {
  try {
    return JSON.parse(localStorage.getItem('lk_best') || 'null') || { time: 0, kills: 0, wins: 0, runs: 0 };
  } catch {
    return { time: 0, kills: 0, wins: 0, runs: 0 };
  }
}
function saveBest(b) {
  try {
    localStorage.setItem('lk_best', JSON.stringify(b));
  } catch {}
}
let best = loadBest();
try {
  if (localStorage.getItem('lk_muted') === '1') setMuted(true);
} catch {}

// ---- 상태 ----
let g = null;
let screen = 'title'; // title | play | levelup | paused | end
let seed = Number(params.get('seed')) || (Date.now() % 100000);

function fit() {
  const r = canvas.getBoundingClientRect();
  resize(R, r.width, r.height);
  if (g) g.viewRadius = viewRadius(R);
}
window.addEventListener('resize', fit);
fit();

function show(id, on) {
  $(id).classList.toggle('hidden', !on);
}

function startRun() {
  initAudio();
  g = createGame(seed++);
  g.viewRadius = viewRadius(R);
  warp(g, Number(params.get('warp')) || 0); // 홍보 캡처용: N초 앞으로 감기
  screen = 'play';
  show('title', false);
  show('end', false);
  show('levelup', false);
  show('pause', false);
  show('hud', true);
  Platform.gameplayStart();
}

// ---- 입력 ----
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (screen === 'levelup' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) pick(Number(e.code.slice(-1)) - 1);
  if ((e.code === 'Escape' || e.code === 'KeyP') && (screen === 'play' || screen === 'paused')) togglePause();
  if ((e.code === 'Enter' || e.code === 'Space') && (screen === 'title' || screen === 'end')) {
    e.preventDefault();
    if (screen === 'end') again();
    else startRun();
  }
  if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  stick = null;
});

let stick = null; // { id, ox, oy, dx, dy } (CSS px)
canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'play') return;
  initAudio();
  canvas.setPointerCapture(e.pointerId);
  stick = { id: e.pointerId, ox: e.offsetX, oy: e.offsetY, dx: 0, dy: 0 };
});
canvas.addEventListener('pointermove', (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  let dx = (e.offsetX - stick.ox) / 44, dy = (e.offsetY - stick.oy) / 44;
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

function readInput() {
  if (AUTOPLAY) return botInput(g);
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
function openLevelup() {
  screen = 'levelup';
  stick = null;
  const box = $('cards');
  box.innerHTML = '';
  g.choices.forEach((id, i) => {
    const u = upgradeInfo(id);
    const lv = id === 'refill' ? '' : `Lv.${g.lv[id] + 1}`;
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = `<span class="key">${i + 1}</span><b>${u.name}</b><small>${lv}</small><span>${u.desc}</span>`;
    b.addEventListener('click', () => pick(i));
    box.appendChild(b);
  });
  show('levelup', true);
  // 실수로 연타해서 고르는 것 방지
  box.classList.add('locked');
  setTimeout(() => box.classList.remove('locked'), 350);
}
function pick(i) {
  if (screen !== 'levelup' || $('cards').classList.contains('locked')) return;
  if (chooseUpgrade(g, i)) {
    show('levelup', false);
    screen = 'play';
    handleEvents();
  }
}

// ---- 일시정지 / 음소거 ----
function togglePause() {
  if (screen === 'play') {
    screen = 'paused';
    show('pause', true);
    Platform.gameplayStop();
    suspendAudio();
  } else if (screen === 'paused') {
    screen = 'play';
    show('pause', false);
    Platform.gameplayStart();
    resumeAudio();
  }
}
function toggleMute() {
  setMuted(!isMuted());
  try {
    localStorage.setItem('lk_muted', isMuted() ? '1' : '0');
  } catch {}
  $('mute').textContent = isMuted() ? '🔇' : '🔊';
}
$('mute').textContent = isMuted() ? '🔇' : '🔊';
$('mute').addEventListener('click', toggleMute);
$('pauseBtn').addEventListener('click', togglePause);
$('resume').addEventListener('click', togglePause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'play' && !AUTOPLAY) togglePause();
});

// ---- 종료 ----
function endRun(won) {
  screen = 'end';
  stick = null;
  Platform.gameplayStop();
  best.runs = (best.runs || 0) + 1;
  const newBest = g.time > best.time;
  if (newBest) best.time = g.time;
  if (g.kills > best.kills) best.kills = g.kills;
  if (won) best.wins = (best.wins || 0) + 1;
  saveBest(best);
  const mm = Math.floor(g.time / 60), ss = Math.floor(g.time % 60);
  $('endTitle').textContent = won ? '새벽이 왔다!' : '등불이 꺼졌다';
  $('endTitle').className = won ? 'won' : '';
  $('endStats').innerHTML =
    `버틴 시간 <b>${mm}:${String(ss).padStart(2, '0')}</b>${newBest && !won ? ' <em>최고 기록!</em>' : ''}<br>` +
    `처치 <b>${g.kills}</b> · 레벨 <b>${g.level}</b>`;
  $('endTip').textContent = won
    ? `지금까지 새벽을 ${best.wins}번 맞았습니다.`
    : TIPS[Math.floor(Math.random() * TIPS.length)];
  show('end', true);
  show('hud', false);
}
const TIPS = [
  '팁: 빛 안에 들어온 그림자는 서서히 탑니다. 빛을 크게 유지하세요.',
  '팁: 불씨를 주우면 빛이 다시 커집니다.',
  '팁: "도는 반딧불"은 몸에 붙는 적을 막아줍니다.',
  '팁: "섬광"은 둘러싸였을 때 길을 엽니다.',
  '팁: 큰 그림자(보스)는 2:30 과 0:30 에 나타납니다.',
];
async function again() {
  await Platform.commercialBreak();
  startRun();
}
$('start').addEventListener('click', startRun);
$('again').addEventListener('click', again);

function renderTitleBest() {
  if (best.time > 0) {
    const mm = Math.floor(best.time / 60), ss = Math.floor(best.time % 60);
    $('best').textContent = `최고 기록 ${mm}:${String(ss).padStart(2, '0')} · 새벽 ${best.wins || 0}회`;
  }
}
renderTitleBest();

// ---- 이벤트 → 소리/흔들림 ----
function handleEvents() {
  for (const ev of g.events) {
    playEvent(ev.t);
    if (ev.t === 'hurt') R.shake = Math.max(R.shake, 6);
    if (ev.t === 'boss' || ev.t === 'bosskill') R.shake = Math.max(R.shake, 10);
    if (ev.t === 'nova') R.shake = Math.max(R.shake, 2);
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
function newTitleGame() {
  const tg = createGame(7); // 타이틀 화면 배경용 데모
  tg.viewRadius = viewRadius(R);
  warp(tg, 40);
  return tg;
}
let titleGame = newTitleGame();

function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  debug.frames++;
  if (!R.w || !R.h) fit();
  try {
    if (screen === 'title') {
      if (titleGame.state === 'levelup') chooseUpgrade(titleGame, botChoose(titleGame));
      if (titleGame.state !== 'play' || titleGame.time > 120) titleGame = newTitleGame();
      titleGame.viewRadius = viewRadius(R);
      update(titleGame, dt, botInput(titleGame));
      titleGame.events.length = 0;
      draw(R, titleGame, null);
    } else if (g) {
      if (screen === 'play') {
        acc += dt;
        while (acc >= STEP && screen === 'play') {
          acc -= STEP;
          update(g, STEP, readInput());
          debug.steps++;
          handleEvents();
          if (g.state === 'levelup') {
            if (AUTOPLAY) chooseUpgrade(g, botChoose(g));
            else openLevelup();
          } else if (g.state === 'dead' || g.state === 'won') {
            endRun(g.state === 'won');
            if (AUTOPLAY) setTimeout(startRun, 1500);
          }
        }
      } else acc = 0;
      R.shake = Math.max(0, R.shake - dt * 30);
      draw(R, g, { stick: screen === 'play' ? stick : null });
    }
  } catch (err) {
    debug.errors.push(String(err && err.stack ? err.stack : err));
    console.error(err);
  }
  requestAnimationFrame(frame);
}

Platform.init().then(() => {
  Platform.loadingFinished();
  if (AUTOPLAY) startRun();
  requestAnimationFrame(frame);
});

// 테스트/디버그용 (열거되지 않는 getter 라 JSON 직렬화엔 안 나옴)
Object.defineProperty(debug, 'game', { get: () => g });
Object.defineProperty(debug, 'screen', { get: () => screen });
