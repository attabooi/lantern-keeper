// 포털 SDK 어댑터. 게임 코드는 Platform 의 메서드만 호출한다.
// 대상(target)은 src/build-config.js (빌드 스크립트가 교체) 또는 테스트용 ?platform= 파라미터로 정해진다.
//   web / itch : 광고 없음 (no-op)
//   crazygames : CrazyGames HTML5 SDK v3
//   poki       : Poki SDK v2
// SDK 로딩 실패(광고 차단 등)여도 게임은 항상 정상 동작해야 한다 → 모든 호출을 try/catch, 초기화에 시간 제한.
import { BUILD } from './build-config.js';

const SDK_URL = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
};

let params;
try {
  params = new URLSearchParams(location.search);
} catch {
  params = new URLSearchParams();
}
const forced = params.get('platform');
const TARGET = forced && ['web', 'itch', 'crazygames', 'poki'].includes(forced) ? forced : BUILD.target;

function loadScript(src, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    const to = setTimeout(() => reject(new Error('sdk timeout')), timeoutMs);
    s.onload = () => {
      clearTimeout(to);
      resolve();
    };
    s.onerror = () => {
      clearTimeout(to);
      reject(new Error('sdk load error'));
    };
    document.head.appendChild(s);
  });
}

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    console.warn('[platform]', e);
    return undefined;
  }
}

// 광고 중 소리 끄기·일시정지 등을 게임이 등록
const hooks = { adStart: () => {}, adEnd: () => {} };

const base = {
  target: TARGET,
  ready: false,
  ads: false, // 광고 가능 여부 (SDK 초기화 성공 + 광고 차단 아님)
  inGameplay: false,
  setAdHooks(h) {
    Object.assign(hooks, h);
  },
  async init() {},
  loadingFinished() {},
  _start() {},
  _stop() {},
  gameplayStart() {
    if (this.inGameplay) return;
    this.inGameplay = true;
    safe(() => this._start());
  },
  gameplayStop() {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    safe(() => this._stop());
  },
  happytime() {},
  async commercialBreak() {},
  async rewardedBreak() {
    return false;
  },
  get hasRewarded() {
    return this.ads;
  },
};

const crazygames = Object.assign(Object.create(base), {
  sdk: null,
  async init() {
    try {
      await loadScript(SDK_URL.crazygames);
      this.sdk = window.CrazyGames && window.CrazyGames.SDK;
      if (!this.sdk) return;
      await Promise.race([this.sdk.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('init timeout')), 8000))]);
      this.ready = true;
      this.ads = this.sdk.environment !== 'disabled';
      safe(() => this.sdk.game.loadingStart());
      // 광고 차단 감지 시 보상형 버튼을 숨기기 위해
      try {
        const blocked = await this.sdk.ad.hasAdblock();
        if (blocked) this.ads = false;
      } catch {}
    } catch (e) {
      console.warn('[platform] CrazyGames SDK 사용 불가:', e && e.message);
    }
  },
  loadingFinished() {
    if (this.ready) safe(() => this.sdk.game.loadingStop());
  },
  _start() {
    if (this.ready) this.sdk.game.gameplayStart();
  },
  _stop() {
    if (this.ready) this.sdk.game.gameplayStop();
  },
  happytime() {
    if (this.ready) safe(() => this.sdk.game.happytime());
  },
  _ad(type) {
    return new Promise((resolve) => {
      if (!this.ready || !this.ads) return resolve(false);
      let started = false;
      const done = (ok) => {
        if (started) safe(() => hooks.adEnd());
        resolve(ok);
      };
      safe(() =>
        this.sdk.ad.requestAd(type, {
          adStarted: () => {
            started = true;
            safe(() => hooks.adStart());
          },
          adFinished: () => done(true),
          adError: () => done(false),
        }),
      );
    });
  },
  async commercialBreak() {
    await this._ad('midgame');
  },
  async rewardedBreak() {
    return this._ad('rewarded');
  },
});

const poki = Object.assign(Object.create(base), {
  async init() {
    try {
      await loadScript(SDK_URL.poki);
      if (!window.PokiSDK) return;
      const local = ['localhost', '127.0.0.1'].includes(location.hostname);
      try {
        await window.PokiSDK.init();
        this.ads = true;
      } catch {
        // 광고 차단 등: 게임은 계속, 광고만 없음
        this.ads = false;
      }
      this.ready = true;
      if (local) safe(() => window.PokiSDK.setDebug(true));
    } catch (e) {
      console.warn('[platform] Poki SDK 사용 불가:', e && e.message);
    }
  },
  loadingFinished() {
    if (this.ready) safe(() => window.PokiSDK.gameLoadingFinished());
  },
  _start() {
    if (this.ready) window.PokiSDK.gameplayStart();
  },
  _stop() {
    if (this.ready) window.PokiSDK.gameplayStop();
  },
  async commercialBreak() {
    if (!this.ready) return;
    try {
      await window.PokiSDK.commercialBreak(() => safe(() => hooks.adStart()));
    } catch {}
    safe(() => hooks.adEnd());
  },
  async rewardedBreak() {
    if (!this.ready || !this.ads) return false;
    let ok = false;
    try {
      ok = !!(await window.PokiSDK.rewardedBreak(() => safe(() => hooks.adStart())));
    } catch {}
    safe(() => hooks.adEnd());
    return ok;
  },
});

const web = Object.create(base);

export const Platform = TARGET === 'crazygames' ? crazygames : TARGET === 'poki' ? poki : web;
