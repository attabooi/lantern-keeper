// 포털별 배포 빌드: node tools/build.mjs [itch] [crazygames] [poki]   (인자 없으면 전부)
// - dist/<target>/ 폴더 (로컬 확인용: npm start 후 http://localhost:8080/dist/<target>/)
// - dist/lantern-keeper-<target>.zip (index.html 이 ZIP 최상단)
// 차이점은 src/build-config.js 의 target 하나뿐이고, SDK 는 platform.js 가 target 에 따라 동적으로 불러온다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip, readZip } from './zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const SLUG = 'lantern-keeper';

// 포털 빌드에 넣지 않을 웹 전용 요소(PWA·외부 링크용 메타)
const WEB_ONLY_FILES = ['manifest.webmanifest', 'sw.js'];
const ALLOWED_URLS = [
  'https://sdk.crazygames.com/',
  'https://game-cdn.poki.com/',
  'http://www.w3.org/2000/svg', // 인라인 SVG 네임스페이스
];

function runtimeFiles() {
  const src = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`);
  // 포털 빌드에는 파비콘만 (큰 PWA 아이콘은 웹 버전 전용)
  const icons = fs.existsSync(path.join(ROOT, 'icons/favicon-32.png')) ? ['icons/favicon-32.png'] : [];
  return ['index.html', 'style.css', ...src, ...icons];
}

function transform(file, buf, target) {
  if (file === 'src/build-config.js') {
    return Buffer.from(`// 빌드 스크립트가 생성함 (tools/build.mjs)\nexport const BUILD = { target: '${target}', version: '${VERSION}' };\n`);
  }
  if (file === 'index.html') {
    let html = buf.toString('utf8');
    // 포털 빌드: 웹 전용 블록 제거 (<!-- web-only --> ... <!-- /web-only -->)
    html = html.replace(/<!-- web-only -->[\s\S]*?<!-- \/web-only -->\s*/g, '');
    return Buffer.from(html);
  }
  return buf;
}

function checkUrls(file, text) {
  const urls = text.match(/https?:\/\/[^\s'"`)<>]+/g) || [];
  return urls.filter((u) => !ALLOWED_URLS.some((a) => u.startsWith(a)));
}

const TARGETS = {
  itch: 'itch',
  crazygames: 'crazygames',
  poki: 'poki',
};

const wanted = process.argv.slice(2).filter((a) => TARGETS[a]);
const list = wanted.length ? wanted : Object.keys(TARGETS);
let failed = false;

for (const name of list) {
  const target = TARGETS[name];
  const outDir = path.join(ROOT, 'dist', name);
  fs.rmSync(outDir, { recursive: true, force: true });
  const entries = [];
  for (const f of runtimeFiles()) {
    if (WEB_ONLY_FILES.includes(f)) continue;
    const data = transform(f, fs.readFileSync(path.join(ROOT, f)), target);
    if (/\.(html|js|css)$/.test(f)) {
      const bad = checkUrls(f, data.toString('utf8'));
      if (bad.length) {
        console.error(`[${name}] 외부 URL 발견 ${f}: ${bad.join(', ')}`);
        failed = true;
      }
    }
    entries.push({ name: f, data });
    fs.mkdirSync(path.dirname(path.join(outDir, f)), { recursive: true });
    fs.writeFileSync(path.join(outDir, f), data);
  }
  const zip = makeZip(entries);
  const zipPath = path.join(ROOT, 'dist', `${SLUG}-${name}.zip`);
  fs.writeFileSync(zipPath, zip);
  // 검증: 다시 읽어서 CRC·index.html 위치 확인
  const back = readZip(zip);
  const ok = back.every((e) => e.crcOk) && back.some((e) => e.name === 'index.html');
  if (!ok) failed = true;
  const total = entries.reduce((s, e) => s + e.data.length, 0);
  console.log(`${name.padEnd(11)} ${entries.length}개 파일, 원본 ${(total / 1024).toFixed(1)}KB → zip ${(zip.length / 1024).toFixed(1)}KB ${ok ? 'OK' : 'ZIP 검증 실패'}  ${path.relative(ROOT, zipPath)}`);
}
if (failed) process.exit(1);
