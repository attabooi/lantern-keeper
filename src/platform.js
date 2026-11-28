// 포털 SDK 어댑터 (공식 문서·실제 SDK 로컬 실행으로 검증한 버전, .audit/portal 감사 결과 반영)
// 게임 코드는 Platform 의 메서드만 호출한다. 대상은 src/build-config.js 의 BUILD.target.
//   web / itch : 광고 없음 (no-op)
//   crazygames : <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js">  (HTML5 SDK v3)
//   poki       : <script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js">  (Poki SDK v2)
// 원칙: SDK 가 없거나 실패해도 게임은 그대로 돈다. 광고 Promise 는 "반드시" 끝난다(resolve).
import { BUILD } from './build-config.js';

const SDK_URL = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
};

// ?platform= 강제는 로컬 개발 주소에서만 (Poki "Clean build": 배포본에 디버그 경로 남기지 않기)
const LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
let forced = null;
try {
  if (LOCAL) forced = new URLSearchParams(location.search).get('platform');
} catch {}
const TARGET = forced && ['web', 'itch', 'crazygames', 'poki'].includes(forced) ? forced : BUILD.target;

function loadScript(src, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    const to = setTimeout(() => reject(new Error('sdk timeout')), timeoutMs);
    s.onload = () => (clearTimeout(to), resolve());
    s.onerror = () => (clearTimeout(to), reject(new Error('sdk load error')));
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

// 게임이 등록하는 훅: 광고 중 소리, SDK 음소거 설정
const hooks = { adMute: () => {}, adUnmute: () => {}, sdkMute: () => {} };

const base = {
  target: TARGET,
  ready: false,
  ads: false, // 광고 요청 가능 (SDK 정상 + 광고 차단 아님)
  adblock: false, // 광고 차단 감지됨
  adblockNotice: false, // 차단 시 '왜 안 되는지' 문구를 보여야 하는 포털인가 (CG: 필수, Poki: 금지)
  midgameAfterRewardOffer: false, // 보상형 제안이 떴던 사망 화면 뒤 재시작에 중간광고 허용? (CG 금지)
  inGameplay: false,
  setHooks(h) {
    Object.assign(hooks, h);
  },
  async init() {},
  loadingFinished() {},
  _start() {},
  _stop() {},
  // 같은 이벤트가 연속으로 두 번 나가지 않게 (Poki: "SDK events should not fire twice in succession")
  gameplayStart() {
    if (this.inGameplay) return;
    this.inGameplay = true;
    safe(() => this._start());
  },
  // reason: 'pause' | 'menu' | 'end' | 'blur'(탭 숨김 자동 일시정지)
  gameplayStop(reason) {
    if (!this.inGameplay) return;
    if (reason === 'blur' && this.ignoreBlur) return; // CG: 포커스 이동/탭 전환 때는 부르지 말 것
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
  language() {
    return null; // 'ko' | 'en' ... SDK 가 아는 플레이어 언어
  },
  deviceType() {
    return null; // 'desktop' | 'tablet' | 'mobile'
  },
  storageBackend() {
    return null; // localStorage 대신 쓸 저장소 (CG data 모듈)
  },
};

// ---------------- CrazyGames HTML5 SDK v3 ----------------
const crazygames = Object.assign(Object.create(base), {
  sdk: null,
  ignoreBlur: true,
  adblockNotice: true,
  midgameAfterRewardOffer: false,
  playSec: 0, // 이번 세션 누적 플레이(초). 첫 중간광고는 180초 뒤 (CG midgame-ads-pacing 권장)
  _t: 0,
  // CG SDK 는 같은 이벤트가 1초 안에 다시 오면 "call throttled" 에러를 내고 그 호출을 버린다 (실측).
  // → 원하는 상태(want)와 보낸 상태(sent)를 맞추는 방식으로, 1.05초 간격을 지켜 보낸다.
  _want: false,
  _sent: false,
  _last: { start: -1e9, stop: -1e9 },
  _timer: 0,
  _sync() {
    clearTimeout(this._timer);
    if (!this.ready || this._want === this._sent) return;
    const kind = this._want ? 'start' : 'stop';
    const wait = this._last[kind] + 1050 - performance.now();
    if (wait > 0) {
      this._timer = setTimeout(() => this._sync(), wait);
      return;
    }
    this._last[kind] = performance.now();
    this._sent = this._want;
    safe(() => (this._want ? this.sdk.game.gameplayStart() : this.sdk.game.gameplayStop()));
  },
  async init() {
    try {
      await loadScript(SDK_URL.crazygames);
      this.sdk = window.CrazyGames && window.CrazyGames.SDK;
      if (!this.sdk) return;
      await Promise.race([this.sdk.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('init timeout')), 8000))]);
      // 'disabled'(CG 외 도메인)에서는 모든 SDK 호출이 throw → 사용 안 함
      const env = this.sdk.environment;
      if (env !== 'crazygames' && env !== 'local') return;
      this.ready = true;
      this.ads = true;
      safe(() => this.sdk.game.loadingStart());
      // muteAudio 설정: 게임 안 소리 토글보다 우선 (Full Launch 필수)
      const apply = (s) => safe(() => hooks.sdkMute(!!(s && s.muteAudio)));
      apply(this.sdk.game.settings);
      safe(() => this.sdk.game.addSettingsChangeListener(apply));
      try {
        if (await this.sdk.ad.hasAdblock()) {
          this.adblock = true;
          this.ads = false;
        }
      } catch {}
    } catch (e) {
      console.warn('[platform] CrazyGames SDK 사용 불가:', e && e.message);
    }
  },
  loadingFinished() {
    if (!this.ready) return;
    safe(() => this.sdk.game.loadingStop());
    // SDK 준비 전에 '시작하기'를 눌렀다면 그 gameplayStart 를 이제 보낸다 (순서: loadingStop → gameplayStart)
    if (this.inGameplay) this._sync();
  },
  _start() {
    this._t = performance.now();
    this._want = true;
    this._sync();
  },
  _stop() {
    if (this._t) this.playSec += (performance.now() - this._t) / 1000;
    this._t = 0;
    this._want = false;
    this._sync();
  },
  happytime() {
    if (this.ready) safe(() => this.sdk.game.happytime());
  },
  _ad(type) {
    return new Promise((resolve) => {
      if (!this.ready || !this.ads) return resolve(false);
      let started = false;
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (started) safe(() => hooks.adUnmute()); // CG: 광고가 끝나면 소리 복구
        resolve(ok);
      };
      try {
        this.sdk.ad.requestAd(type, {
          adStarted: () => {
            started = true;
            safe(() => hooks.adMute()); // CG: "실제로 광고가 시작될 때" 음소거
          },
          adFinished: () => done(true),
          adError: (err) => {
            if (err && err.code === 'adblock') {
              this.adblock = true;
              this.ads = false;
            }
            done(false); // unfilled / adCooldown / adsDisabled ... → 그냥 계속, 보상 없음
          },
        });
      } catch (e) {
        console.warn('[platform] requestAd', e);
        done(false); // 동기 예외에도 반드시 끝나야 게임이 안 멈춘다
      }
    });
  },
  async commercialBreak() {
    if (this.playSec < 180) return; // 첫 세션 초반에는 요청하지 않음 (Day-1 리텐션 보호, CG 권장)
    await this._ad('midgame');
  },
  rewardedBreak() {
    return this._ad('rewarded');
  },
  language() {
    const l = safe(() => this.sdk.user.systemInfo.locale) || '';
    return this.ready && l ? l.slice(0, 2).toLowerCase() : null;
  },
  deviceType() {
    return this.ready ? safe(() => this.sdk.user.systemInfo.device.type) || null : null;
  },
  // Progress Save(제출 화면 토글) 를 켰을 때만 사용. 게스트는 SDK 가 알아서 localStorage 에 저장.
  storageBackend() {
    if (!this.ready) return null;
    const d = this.sdk.data;
    try {
      d.getItem('lk_probe'); // dataModuleDisabled 이면 여기서 throw
    } catch {
      return null;
    }
    return {
      getItem: (k) => d.getItem(k),
      setItem: (k, v) => d.setItem(k, String(v)),
      removeItem: (k) => d.removeItem(k),
    };
  },
});

// ---------------- Poki SDK v2 ----------------
const poki = Object.assign(Object.create(base), {
  ignoreBlur: false, // Poki: 일시정지 화면 = 중단 → gameplayStop 필요
  adblockNotice: false, // Poki: 자체 '광고 차단' 문구 금지
  midgameAfterRewardOffer: true,
  async init() {
    try {
      await loadScript(SDK_URL.poki);
      if (!window.PokiSDK) return;
      try {
        await window.PokiSDK.init();
        this.ads = true;
      } catch {
        this.ads = false; // 문서: catch 여도 게임은 그대로 로드
      }
      this.ready = true;
    } catch (e) {
      console.warn('[platform] Poki SDK 사용 불가:', e && e.message);
    }
  },
  loadingFinished() {
    if (!this.ready) return;
    safe(() => window.PokiSDK.gameLoadingFinished());
    // SDK 준비 전에 시작했다면 이제 gameplayStart (순서: gameLoadingFinished → gameplayStart, C2P 집계)
    if (this.inGameplay) safe(() => window.PokiSDK.gameplayStart());
  },
  _start() {
    if (this.ready) window.PokiSDK.gameplayStart();
  },
  _stop() {
    if (this.ready) window.PokiSDK.gameplayStop();
  },
  async commercialBreak() {
    if (!this.ready) return;
    safe(() => hooks.adMute()); // Poki: 광고 "전에" 음소거 (콜백은 안 올 수도 있음)
    try {
      await window.PokiSDK.commercialBreak(() => safe(() => hooks.adMute()));
    } catch {}
    safe(() => hooks.adUnmute());
  },
  async rewardedBreak() {
    if (!this.ready || !this.ads) return false;
    safe(() => hooks.adMute());
    let ok = false;
    try {
      ok = !!(await window.PokiSDK.rewardedBreak(() => safe(() => hooks.adMute())));
    } catch {}
    safe(() => hooks.adUnmute());
    return ok; // false 면 보상 주지 않음 (광고 차단 포함)
  },
  language() {
    return this.ready ? safe(() => window.PokiSDK.getLanguage()) || null : null;
  },
});

const web = Object.create(base);

export const Platform = TARGET === 'crazygames' ? crazygames : TARGET === 'poki' ? poki : web;
