// 저장소 래퍼. localStorage 는 시크릿 모드·iframe·용량 초과에서 예외를 던질 수 있으므로 모든 접근을 감싼다.
// 포털 SDK(예: CrazyGames data 모듈)가 있으면 setBackend 로 교체할 수 있다.
const PREFIX = 'lk_';

let backend = null;
function ls() {
  if (backend) return backend;
  try {
    const s = window.localStorage;
    const k = '__lk_probe__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}
const memory = new Map(); // 저장이 막힌 환경에서도 한 세션 동안은 유지

export function setBackend(b) {
  backend = b;
}

export function loadRaw(key) {
  try {
    const s = ls();
    if (s) {
      const v = s.getItem(PREFIX + key);
      if (v != null) return v;
    }
  } catch {}
  return memory.has(key) ? memory.get(key) : null;
}

export function saveRaw(key, value) {
  memory.set(key, value);
  try {
    const s = ls();
    if (s) {
      s.setItem(PREFIX + key, value);
      return true;
    }
  } catch {}
  return false;
}

export function load(key, fallback) {
  const v = loadRaw(key);
  if (v == null) return fallback;
  try {
    const parsed = JSON.parse(v);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  return saveRaw(key, JSON.stringify(value));
}
