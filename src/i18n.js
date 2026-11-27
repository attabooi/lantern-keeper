// 다국어 문자열. 감지 순서: ?lang= → 저장값 → navigator.languages (ko* → ko, 그 외 en)
import { load, save } from './storage.js';

export const LANGS = ['ko', 'en'];

const STR = {
  ko: {
    'meta.title': '등불지기 · Lantern Keeper',
    'title.name': '등불지기',
    'title.sub': 'LANTERN KEEPER',
    'title.pitch': '빛이 곧 <b>체력</b>이자 <b>무기</b>.<br>그림자를 태우고 불씨를 모아<br><b>5분 뒤 새벽</b>까지 버텨라.',
    'title.start': '시작하기',
    'title.hintPc': '이동: WASD / 방향키 · 일시정지: P · 소리: M',
    'title.hintTouch': '화면 아무 곳이나 누른 채 끌어서 이동',
    'title.best': '최고 기록 {time} · 새벽 {wins}회',
    'title.tag': '빛이 꺼지기 전에, 새벽까지.',
    'title.lang': 'English',
    'lv.header': '레벨 업! 하나를 고르세요',
    'lv.new': '새로 얻음',
    'pause.title': '일시정지',
    'pause.resume': '계속하기',
    'pause.home': '포기하고 나가기',
    'end.dead': '등불이 꺼졌다',
    'end.won': '새벽이 왔다!',
    'end.time': '버틴 시간',
    'end.newBest': '최고 기록!',
    'end.kills': '처치',
    'end.level': '레벨',
    'end.again': '한 판 더',
    'end.wins': '지금까지 새벽을 {n}번 맞았습니다.',
    'hud.light': '빛',
    'hud.kills': '처치 {n}',
    'hud.untilDawn': '새벽까지',
    'hud.pause': '일시정지',
    'hud.mute': '소리 켜기/끄기',
    'tip.0': '팁: 빛 안에 들어온 그림자는 서서히 탑니다. 빛을 크게 유지하세요.',
    'tip.1': '팁: 불씨를 주우면 빛이 다시 커집니다.',
    'tip.2': '팁: "도는 반딧불"은 몸에 붙는 적을 막아줍니다.',
    'tip.3': '팁: "섬광"은 둘러싸였을 때 길을 엽니다.',
    'tip.4': '팁: 큰 그림자(보스)는 2:30 과 0:30 에 나타납니다.',
    'up.spark_count.name': '쌍불씨',
    'up.spark_count.desc': '불씨 탄 +1발',
    'up.spark_rate.name': '부싯돌',
    'up.spark_rate.desc': '불씨 탄 발사 속도 +18%',
    'up.spark_dmg.name': '뜨거운 심지',
    'up.spark_dmg.desc': '불씨 탄 피해 +30%',
    'up.spark_pierce.name': '관통 불꽃',
    'up.spark_pierce.desc': '불씨 탄이 적 1명 더 관통',
    'up.orbit.name': '도는 반딧불',
    'up.orbit.desc': '몸 주위를 도는 불꽃 +1',
    'up.nova.name': '섬광',
    'up.nova.desc': '주기적으로 빛 폭발 (레벨마다 강해짐)',
    'up.light_max.name': '큰 등잔',
    'up.light_max.desc': '최대 빛 반경 +22',
    'up.aura.name': '타오르는 빛',
    'up.aura.desc': '빛 안의 그림자가 더 빨리 탐',
    'up.speed.name': '가벼운 발',
    'up.speed.desc': '이동 속도 +12%',
    'up.magnet.name': '불씨 끌개',
    'up.magnet.desc': '불씨 줍는 거리 +45%',
    'up.refill.name': '기름 붓기',
    'up.refill.desc': '빛을 최대로 채움',
  },
  en: {
    'meta.title': 'Lantern Keeper',
    'title.name': 'Lantern Keeper',
    'title.sub': '등불지기',
    'title.pitch': 'Your light is your <b>health</b> and your <b>weapon</b>.<br>Burn the shadows, gather embers,<br>and survive <b>5 minutes until dawn</b>.',
    'title.start': 'Play',
    'title.hintPc': 'Move: WASD / Arrows · Pause: P · Sound: M',
    'title.hintTouch': 'Touch and drag anywhere to move',
    'title.best': 'Best {time} · Dawns {wins}',
    'title.tag': 'Your light is your life. Survive until dawn.',
    'title.lang': '한국어',
    'lv.header': 'Level up! Choose one',
    'lv.new': 'NEW',
    'pause.title': 'Paused',
    'pause.resume': 'Resume',
    'pause.home': 'Give up',
    'end.dead': 'Your light went out',
    'end.won': 'Dawn has come!',
    'end.time': 'Survived',
    'end.newBest': 'New best!',
    'end.kills': 'Kills',
    'end.level': 'Level',
    'end.again': 'Play again',
    'end.wins': 'You have reached dawn {n} time(s).',
    'hud.light': 'LIGHT',
    'hud.kills': 'Kills {n}',
    'hud.untilDawn': 'until dawn',
    'hud.pause': 'Pause',
    'hud.mute': 'Toggle sound',
    'tip.0': 'Tip: Shadows inside your light slowly burn. Keep your light big.',
    'tip.1': 'Tip: Embers make your light grow again.',
    'tip.2': 'Tip: "Firefly Orbit" protects you from shadows that get close.',
    'tip.3': 'Tip: "Flash" clears a path when you are surrounded.',
    'tip.4': 'Tip: Great Shadows (bosses) appear at 2:30 and 0:30.',
    'up.spark_count.name': 'Twin Sparks',
    'up.spark_count.desc': '+1 spark per volley',
    'up.spark_rate.name': 'Flint',
    'up.spark_rate.desc': 'Spark fire rate +18%',
    'up.spark_dmg.name': 'Hot Wick',
    'up.spark_dmg.desc': 'Spark damage +30%',
    'up.spark_pierce.name': 'Piercing Flame',
    'up.spark_pierce.desc': 'Sparks pierce 1 more shadow',
    'up.orbit.name': 'Firefly Orbit',
    'up.orbit.desc': '+1 flame circling you',
    'up.nova.name': 'Flash',
    'up.nova.desc': 'Periodic burst of light (stronger each level)',
    'up.light_max.name': 'Bigger Lamp',
    'up.light_max.desc': 'Max light radius +22',
    'up.aura.name': 'Burning Light',
    'up.aura.desc': 'Shadows burn faster inside your light',
    'up.speed.name': 'Light Feet',
    'up.speed.desc': 'Move speed +12%',
    'up.magnet.name': 'Ember Pull',
    'up.magnet.desc': 'Ember pickup range +45%',
    'up.refill.name': 'Refill Oil',
    'up.refill.desc': 'Restore your light to full',
  },
};

let lang = 'en';

export function detectLang(params) {
  const q = params && params.get('lang');
  if (q && LANGS.includes(q)) return q;
  const saved = load('lang', null);
  if (saved && LANGS.includes(saved)) return saved;
  try {
    const list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) || [];
    for (const l of list) {
      const base = String(l || '').toLowerCase().split('-')[0];
      if (LANGS.includes(base)) return base;
    }
  } catch {}
  return 'en';
}

export function setLang(l, persist = false) {
  lang = LANGS.includes(l) ? l : 'en';
  if (persist) save('lang', lang);
  try {
    document.documentElement.lang = lang;
  } catch {}
}

export function getLang() {
  return lang;
}

export function has(key) {
  return key in STR[lang] || key in STR.en;
}

export function t(key, vars) {
  let s = STR[lang][key] ?? STR.en[key] ?? key;
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

// data-i18n="key" → textContent, data-i18n-html="key" → innerHTML (정적 문자열만), data-i18n-aria="key" → aria-label
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  root.querySelectorAll('[data-i18n-html]').forEach((el) => (el.innerHTML = t(el.dataset.i18nHtml)));
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  try {
    document.title = t('meta.title');
  } catch {}
}

// 테스트용: 두 언어의 키 집합이 같은지
export function _tables() {
  return STR;
}
