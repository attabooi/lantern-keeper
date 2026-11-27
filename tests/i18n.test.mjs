// 다국어·저장소·ZIP 도구 테스트
import test from 'node:test';
import assert from 'node:assert/strict';
import { _tables, t, setLang, LANGS } from '../src/i18n.js';
import { UPGRADES } from '../src/sim.js';
import { load, save, loadRaw } from '../src/storage.js';
import { makeZip, readZip } from '../tools/zip.mjs';

test('모든 언어가 같은 키 집합을 가진다', () => {
  const tables = _tables();
  const base = Object.keys(tables.ko).sort();
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(tables[l]).sort(), base, `${l} 키 불일치`);
    for (const k of base) assert.ok(String(tables[l][k]).length > 0, `${l}.${k} 비어 있음`);
  }
});

test('모든 업그레이드에 이름·설명 번역이 있다', () => {
  const tables = _tables();
  for (const l of LANGS) {
    for (const u of [...UPGRADES, { id: 'refill' }]) {
      assert.ok(tables[l][`up.${u.id}.name`], `${l} up.${u.id}.name`);
      assert.ok(tables[l][`up.${u.id}.desc`], `${l} up.${u.id}.desc`);
    }
  }
});

test('변수 치환과 언어 전환', () => {
  setLang('ko');
  assert.equal(t('hud.kills', { n: 5 }), '처치 5');
  setLang('en');
  assert.equal(t('hud.kills', { n: 5 }), 'Kills 5');
  assert.equal(t('없는.키'), '없는.키');
  setLang('xx');
  assert.equal(t('end.again'), 'Play again', '모르는 언어는 영어');
});

test('저장소: localStorage 가 없어도 세션 메모리로 동작', () => {
  assert.equal(load('nope', 7), 7);
  save('k', { a: 1 });
  assert.deepEqual(load('k', null), { a: 1 });
  assert.equal(loadRaw('k'), '{"a":1}');
});

test('ZIP 작성기: 되읽기·CRC 일치', () => {
  const z = makeZip([
    { name: 'index.html', data: Buffer.from('<!doctype html>hello') },
    { name: 'src/a.js', data: Buffer.from('x'.repeat(5000)) },
  ]);
  const back = readZip(z);
  assert.deepEqual(back.map((e) => e.name), ['index.html', 'src/a.js']);
  assert.ok(back.every((e) => e.crcOk));
  assert.equal(back[1].data.length, 5000);
});
