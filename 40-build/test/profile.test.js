import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProfile, Profile, deepMerge } from '../src/adapters/outbound/profile/load.js';
import { tmpDir, cleanup } from '../testkit/helpers.js';

test('内置默认配置档可加载，且角色齐全', () => {
  const p = loadProfile(null);
  assert.equal(p.name, 'default');
  for (const role of ['body', 'h1', 'h2', 'h3', 'code', 'table', 'quote', 'caption', 'coverTitle', 'footer']) {
    assert.ok(p.styles[role], `缺少角色 ${role}`);
  }
  assert.equal(p.page.w, 11906); // A4 纵向
  assert.ok(p.textWidth() > 0);
  assert.equal(p.warnings.length, 0, `默认档不该有告警: ${p.warnings.join('; ')}`);
});

test('用户档深合并到默认档，且只覆盖声明的键', () => {
  const p = loadProfile({ styles: { body: { font: { size: '12pt' } } } });
  assert.equal(p.styles.body.font.size, 24); // 12pt → 24 half-point
  assert.equal(p.styles.body.para.align, 'both'); // 默认值保留
  assert.equal(p.styles.h1.font.size, 36); // 未声明的角色不受影响
});

test('$theme 引用可解析（含 headerFooter 等非 styles 区域）', () => {
  const p = loadProfile({
    theme: { colors: { border: 'ABCDEF' } },
    headerFooter: { header: { left: 'X', borderBottom: { color: '$theme.colors.border' } } },
  });
  assert.equal(p.headerFooter.header.borderBottom.color, 'ABCDEF');
});

test('长度单位在归一化阶段就转成 twip / half-point', () => {
  const p = loadProfile({ styles: { body: { font: { size: '10.5pt' }, para: { left: '1cm', line: 1.5 } } } });
  assert.equal(p.styles.body.font.size, 21);
  assert.equal(p.styles.body.para.left, 567);
  assert.equal(p.styles.body.para.line, 360);
});

test('引用不存在的角色会进 warnings，而不是静默忽略', () => {
  const p = loadProfile({ map: { heading1: { role: 'nope' } } });
  assert.ok(p.warnings.some((w) => w.includes('nope')));
});

test('未知顶层键会告警', () => {
  const p = loadProfile({ somethingUnknown: 1 });
  assert.ok(p.warnings.some((w) => w.includes('somethingUnknown')));
});

test('从 YAML 文件加载相对模板路径会被解析成绝对路径', () => {
  const dir = tmpDir('profile');
  try {
    const file = join(dir, 'p.yaml');
    writeFileSync(file, 'template: tpl.docx\n', 'utf8');
    const p = loadProfile(file);
    assert.ok(p.template.endsWith(join('profile-x', '..', 'tpl.docx')) || p.template.includes(dir));
  } finally {
    cleanup(dir);
  }
});

test('deepMerge 数组整体替换、对象递归合并', () => {
  const out = deepMerge({ a: { x: 1, y: 2 }, list: [1, 2] }, { a: { y: 3 }, list: [9] });
  assert.deepEqual(out, { a: { x: 1, y: 3 }, list: [9] });
});

test('Profile.style() 对未知角色抛错而非返回 undefined', () => {
  const p = loadProfile(null);
  assert.throws(() => p.style('not-exist'), /未定义的样式角色/);
});
