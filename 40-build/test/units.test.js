import test from 'node:test';
import assert from 'node:assert/strict';
import { toTwip, toHalfPt, toEmu, pxToEmu, lineToTwips } from '../src/application/core/units.js';

test('长度换算：pt/cm/mm/in → twip', () => {
  assert.equal(toTwip('1pt'), 20);
  assert.equal(toTwip('10.5pt'), 210);
  assert.equal(toTwip('2.54cm'), 1440);
  assert.equal(toTwip('1in'), 1440);
  assert.equal(toTwip('25.4mm'), 1440);
  assert.equal(toTwip(120), 120);
});

test('字号换算：pt → half-point', () => {
  assert.equal(toHalfPt('10.5pt'), 21);
  assert.equal(toHalfPt('12pt'), 24);
  assert.equal(toHalfPt('9pt'), 18);
});

test('图片尺寸：cm → EMU，px(96dpi) → EMU', () => {
  assert.equal(toEmu('2.54cm'), 914400);
  assert.equal(pxToEmu(96), 914400);
});

test('行距倍数 → twip', () => {
  assert.equal(lineToTwips(1), 240);
  assert.equal(lineToTwips(1.5), 360);
});

test('非法长度抛错而不是静默返回 0', () => {
  assert.throws(() => toTwip('十磅'), /无法解析长度/);
});
