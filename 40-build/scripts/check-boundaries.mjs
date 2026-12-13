#!/usr/bin/env node
/**
 * 边界门禁（check-boundaries）：机械检查 src 的分层依赖方向。
 * 依据《项目结构规范》R6/V2——边界不能"靠自觉"，必须在提交前被脚本拦截。
 *
 * 目标结构（application/adapters 分层 + 端口注入，见 30-design/ADR.md）：
 *   bin ──→ src/index.js（组合根，唯一装配点）──→ adapters/inbound/cli
 *                                            └─→ application ──(端口注入)──→ adapters/outbound/*
 *
 * 规则（五条铁律 + 两条入口约束，零破例）：
 *   R1 application/** 不得 import adapters/**        —— 依赖倒置，经端口注入
 *   R2 application/** 不得 import 格式技术包           —— 核心层零技术依赖
 *   R3 adapters/inbound 不得 import adapters/outbound —— 入站不直接抓实现
 *   R4 只有 src/index.js 允许同时依赖 application 与 adapters —— 组合根唯一
 *   R5 child_process 只允许出现在 render 与 postprocess —— 外部进程隔离
 *   R6 bin/mdbook.js ≤ 40 行                        —— 入口瘦（V9）
 *   R7 bin/mdbook.js 只允许 import node:* 与 ../src/index.js —— 入口只做装配
 *
 * 用法：cd 40-build && node scripts/check-boundaries.mjs
 * 退出码：0 = 全部通过；1 = 存在违规（列出前 30 条）。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(PKG, 'src');

/** 递归收集 .js 文件 */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** 提取文件的静态 import/export-from 目标 + 动态 import('字面量') 目标（createRequire 属 CJS 互操作，不在扫描范围） */
function importsOf(file) {
  const text = readFileSync(file, 'utf8');
  const re = /^import[\s\S]*?from\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]|^export\s*(?:\{[^}]*\}|\*)\s*from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/gm;
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const target = m[1] ?? m[2] ?? m[3] ?? m[4];
    if (target) out.push(target);
  }
  return out;
}

/** 格式技术包清单：这些库只能出现在 adapters（R2） */
const TECH = [
  'marked', 'jszip', 'yaml', 'micromark', 'mdast-util',
  'mermaid', 'image-size', 'fast-xml-parser', 'word-extractor',
];

const violations = [];
const srcFiles = walk(SRC);

// 结构就位检查：目标结构还没建出来时先报结构问题，不做伪判定
if (!existsSync(join(SRC, 'application')) || !existsSync(join(SRC, 'adapters'))) {
  violations.push('结构未就位：缺少 src/application 或 src/adapters（先完成分层重构）');
}

for (const f of srcFiles) {
  const rel = relative(SRC, f).replaceAll('\\', '/');
  const deps = importsOf(f);
  for (const d of deps) {
    const tech = TECH.some((t) => d === t || d.startsWith(t + '/'));
    const toAdapters = /^\.\.?\/.*adapters\//.test(d) || d.startsWith('./adapters') || d.startsWith('../adapters');
    if (rel.startsWith('application/') && toAdapters) violations.push(`R1 ${rel} → ${d}`);
    if (rel.startsWith('application/') && tech) violations.push(`R2 ${rel} → ${d}`);
    if (rel.startsWith('adapters/inbound') && (d.startsWith('../outbound') || d.startsWith('./outbound'))) violations.push(`R3 ${rel} → ${d}`);
    if (d === 'node:child_process' && !/^adapters\/outbound\/(render|postprocess)\//.test(rel)) violations.push(`R5 ${rel} → child_process`);
  }
}

// R4 组合根唯一
for (const f of srcFiles) {
  const rel = relative(SRC, f).replaceAll('\\', '/');
  if (rel === 'index.js') continue;
  const deps = importsOf(f);
  const hasApp = deps.some((d) => /\.\.?\/.*application\//.test(d) || d.startsWith('./application') || d.startsWith('../application'));
  const hasAda = deps.some((d) => /\.\.?\/.*adapters\//.test(d) || d.startsWith('./adapters') || d.startsWith('../adapters'));
  if (hasApp && hasAda) violations.push(`R4 ${rel} 同时依赖 application 与 adapters`);
}

// R6/R7 入口约束
const bin = join(PKG, 'bin', 'mdbook.js');
if (existsSync(bin)) {
  const text = readFileSync(bin, 'utf8');
  const lines = text.split('\n').filter((l) => l.trim()).length;
  if (lines > 40) violations.push(`R6 bin/mdbook.js ${lines} 行（≤40）`);
  for (const d of importsOf(bin)) {
    if (!d.startsWith('node:') && d !== '../src/index.js') violations.push(`R7 bin/mdbook.js → ${d}（只允许 node:* 与 ../src/index.js）`);
  }
}

if (violations.length) {
  console.error(`check-boundaries：${violations.length} 处违规`);
  for (const v of violations.slice(0, 30)) console.error('  - ' + v);
  process.exit(1);
}
console.log('check-boundaries：全部规则通过（组合根唯一、核心零技术依赖、外部进程隔离）');
