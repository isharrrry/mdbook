#!/usr/bin/env node
/**
 * 全仓 Markdown 相对链接检查（check-links）。
 *
 * 原理：扫描仓库内所有 .md，提取 `[文字](目标)` 与 `![alt](目标)` 的链接目标，
 * 对仓库内相对路径做文件存在性校验；http(s)/mailto/纯锚点/绝对路径不判。
 * 退出码：0 = 全部可解析；1 = 存在断链（列出明细）。
 *
 * 用法（仓库根）：node 50-verify/scripts/check-links.mjs
 * 用途：文档合并/改名后的防复发门禁；与 check-boundaries 一起构成发布前检查。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仓库根 = 本文件上两级（50-verify/scripts/ → 根）
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 不进入的目录：第三方、git、产物、工作区记忆 */
const SKIP = /(^|[\\/])(node_modules|\.git|out|\.workbuddy)([\\/]|$)/;

/** 递归收集 .md 文件 */
function walkMd(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = resolve(dir, name);
    if (SKIP.test(p) || SKIP.test(name)) continue;
    const st = statSync(p);
    if (st.isDirectory()) walkMd(p, out);
    else if (name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** 提取 markdown 链接目标（链接 + 图片，含可选的 "title" 部分） */
function linkTargets(text) {
  const re = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const out = [];
  let m;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

const broken = [];
const files = walkMd(ROOT);

for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const target of linkTargets(text)) {
    // 外部协议、邮件、纯锚点、绝对路径（/ 开头或盘符）不判
    if (/^(https?:|mailto:|file:|#)/.test(target)) continue;
    const pathPart = target.split('#')[0];
    if (!pathPart) continue; // 纯锚点 #xxx
    if (/^[/\\]/.test(pathPart) || /^[A-Za-z]:[\\/]/.test(pathPart)) continue;
    const abs = normalize(resolve(dirname(f), pathPart));
    if (!existsSync(abs)) {
      broken.push(`${relative(ROOT, f).replaceAll('\\', '/')}  →  ${target}`);
    }
  }
}

if (broken.length) {
  console.error(`check-links：${broken.length} 处断链`);
  for (const b of broken.slice(0, 40)) console.error('  - ' + b);
  process.exit(1);
}
console.log(`check-links：${files.length} 个 md 全部链接可解析`);
