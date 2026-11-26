// 포털 SDK 어댑터. 지금은 전부 아무것도 안 함(no-op).
// Poki / CrazyGames 에 올릴 때 이 파일만 바꾸면 되도록 게임 코드는 여기만 호출한다.
//  - Poki:  PokiSDK.gameplayStart() / gameplayStop() / commercialBreak() / rewardedBreak()
//  - CrazyGames: window.CrazyGames.SDK.game.gameplayStart() / gameplayStop(), SDK.ad.requestAd('midgame'|'rewarded')
// 주의: 두 포털 모두 "외부 광고 금지, 자기 SDK 광고만 허용". GitHub Pages 버전에는 광고를 넣지 않는다.
export const Platform = {
  name: 'web',
  async init() {},
  loadingFinished() {},
  gameplayStart() {},
  gameplayStop() {},
  // 판과 판 사이 전면 광고 자리. 끝나면 resolve.
  async commercialBreak() {},
  // 보상형 광고 자리 (예: 광고 보고 부활). 시청 완료 시 true.
  async rewardedBreak() {
    return false;
  },
};
