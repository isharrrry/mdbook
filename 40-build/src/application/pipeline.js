/**
 * 转换管线（应用层）：md2docx / docx2md / verifyRoundTrip 的编排。
 *
 * 依赖倒置：格式实现（解析/写 docx/配置加载）一律经 createPipeline(ports) 注入，
 * 本文件不 import 任何 adapters；装配由组合根 src/index.js 完成。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, basename, join } from 'node:path';
import { InputError } from '../errors.js';
import { applyTransforms } from './transform.js';

const silent = () => {};

/** 装配转换管线：返回对外可用的三个用例函数 */
export function createPipeline(ports) {
  const { loadProfile, parseMarkdown, irToMarkdown, markdownToDocx, docxToMarkdown, isLegacyDoc, legacyDocToIr } = ports;

  /** Markdown 文本/文件 → docx Buffer */
  async function md2docx({ input, mdText, output, profile, mdDir: mdDirOpt, log = silent }) {
    const prof = loadProfile(profile);
    if (!mdText && input && !existsSync(input)) throw new InputError(`找不到输入文件: ${input}`);
    const text = mdText ?? readFileSync(input, 'utf8');
    const mdDir = mdDirOpt ? resolve(mdDirOpt) : input ? dirname(resolve(input)) : process.cwd();
    const warnings = [...prof.warnings];
    const warn = (m) => {
      warnings.push(m);
      log(m);
    };
    let ir = parseMarkdown(text, { anchors: prof.fidelity.anchors !== false });
    ir = applyTransforms(ir, prof, { mdDir, warn, parseMarkdown });
    const res = await markdownToDocx({ ir, profile: prof, mdDir, log });
    const buffer = res.buffer;
    if (output) {
      mkdirSync(dirname(resolve(output)), { recursive: true });
      writeFileSync(output, buffer);
    }
    return { buffer, ir, warnings: [...warnings, ...res.warnings], profile: prof, report: res.report };
  }

  /** docx（Buffer 或文件） → Markdown 文本；.doc（Word 97-2003）走纯文本通道 */
  async function docx2md({ input, buffer, output, outDir: outDirOpt, profile, log = silent, assetDir = 'assets' }) {
    const prof = loadProfile(profile);
    if (!buffer && input && !existsSync(input)) throw new InputError(`找不到输入文件: ${input}`);
    const buf = buffer ?? readFileSync(input);
    const outDir = outDirOpt ? resolve(outDirOpt) : output ? dirname(resolve(output)) : process.cwd();

    if (isLegacyDoc(buf)) {
      const legacy = await legacyDocToIr(buf);
      const md = irToMarkdown(legacy.ir);
      if (output) {
        mkdirSync(dirname(resolve(output)), { recursive: true });
        writeFileSync(output, md, 'utf8');
      }
      return { markdown: md, ir: legacy.ir, warnings: [...prof.warnings, ...legacy.warnings], profile: prof, assets: [] };
    }

    const res = await docxToMarkdown({ buffer: buf, profile: prof, outDir, assetDir, log });
    const md = irToMarkdown(res.ir, { frontMatter: prof.fidelity.frontMatter ?? null });
    if (output) {
      mkdirSync(dirname(resolve(output)), { recursive: true });
      writeFileSync(output, md, 'utf8');
    }
    return { markdown: md, ir: res.ir, warnings: [...prof.warnings, ...res.warnings], profile: prof, assets: res.assets };
  }

  /** 往返校验：md → docx → md 的幂等性
   *  以**语义 AST** 比较为准（转义/表格补空格/换行方式等纯排版差异不计入），
   *  同时给出文本 diff 供人阅读。 */
  async function verifyRoundTrip({ input, profile, log = silent }) {
    const src = readFileSync(input, 'utf8');
    // 校验的是 md 语义是否幂等：mermaid 若渲染成图，回读只能得到图片引用，
    // 因此这里强制走「代码块」路径（渲染开关只管 md→docx 的最终外观）。
    const prof = loadProfile(profile);
    const raw = { ...prof.raw, render: { ...(prof.raw.render ?? {}), mermaid: { ...(prof.raw.render?.mermaid ?? {}), enabled: false } } };
    const { buffer } = await md2docx({ mdText: src, profile: raw, log });
    // 中间产物写到系统临时目录，不在源码目录留垃圾
    const tmpDir = mkdtempSync(join(tmpdir(), 'mdbook-verify-'));
    try {
      const back = await docx2md({ buffer, profile, output: join(tmpDir, basename(input)), assetDir: 'assets' });
      return judge(src, back.markdown, back.warnings);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  function judge(src, backMarkdown, warnings) {
    const norm = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    const A = norm(irToMarkdown(parseMarkdown(src)));
    const B = norm(backMarkdown);
    const astA = canonicalAst({ children: flattenEmphasis(parseMarkdown(src).children) });
    const astB = canonicalAst({ children: flattenEmphasis(parseMarkdown(backMarkdown).children) });
    const same = JSON.stringify(astA) === JSON.stringify(astB);
    let diff = '';
    if (!same) {
      const astDiff = firstAstDiff(astA, astB) ?? '(无法定位)';
      const la = A.split('\n');
      const lb = B.split('\n');
      const lines = [];
      for (let i = 0; i < Math.max(la.length, lb.length); i++) {
        if (la[i] === lb[i]) continue;
        lines.push(`行 ${i + 1}:${charDiff(la[i] ?? '<无>', lb[i] ?? '<无>')}`);
        if (lines.length >= 6) break;
      }
      diff = `AST 首个差异点: ${astDiff}\n文本差异（可能只是排版）：\n${lines.join('\n')}`;
    }
    return { same, diff, original: A, roundTripped: B, warnings };
  }

  return { md2docx, docx2md, verifyRoundTrip };
}

const KEEP_KEYS = new Set(['type', 'value', 'children', 'depth', 'ordered', 'start', 'align', 'url', 'title', 'lang', 'checked', 'kind', 'marks']);

/** 只打印首个差异点前后一小段，避免整行长表格刷屏 */
function charDiff(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 30);
  return `\n  - …${a.slice(from, i + 60)}…\n  + …${b.slice(from, i + 60)}…`;
}

function canonicalAst(node) {
  if (Array.isArray(node)) {
    const list = node.map(canonicalAst).filter((x) => x !== null);
    // 归一化分段：相邻且标记相同的文本合并（md 强调边界 vs Word 连续 run 的分段差异不应算作不同）
    const out = [];
    for (const item of list) {
      const prev = out[out.length - 1];
      if (item.type === 'text' && prev?.type === 'text' && (prev.marks ?? '') === (item.marks ?? '')) {
        out[out.length - 1] = { ...prev, value: prev.value + item.value };
        continue;
      }
      out.push(item);
    }
    // 空白只在整段首尾裁掉，中间的空格必须保留（否则 ⑤ 与后面的字会粘在一起）
    if (out[0]?.type === 'text') out[0].value = out[0].value.replace(/^\s+/, '');
    const last = out[out.length - 1];
    if (last?.type === 'text') last.value = last.value.replace(/\s+$/, '');
    return out.filter((x) => !(x.type === 'text' && x.value === ''));
  }
  if (!node || typeof node !== 'object') return node;
  const out = {};
  // 键序无关：统一排序后再比较，避免因对象字面量构造顺序产生假差异
  for (const k of [...Object.keys(node)].sort()) {
    if (!KEEP_KEYS.has(k)) continue;
    out[k] = canonicalAst(node[k]);
  }
  if (out.type === 'text') {
    out.value = String(out.value ?? '').replace(/\s+/g, ' ');
    if (!out.value) return null;
  }
  return out;
}

/**
 * 强调嵌套顺序在 Word 里不存在（只有 b/i/strike 开关），
 * 所以 **~~x~~** 与 ~~**x**~~ 必须视为等价：把强调"拍平"成文本上的标记集合。
 */
function flattenEmphasis(node) {
  if (Array.isArray(node)) return node.flatMap(flattenEmphasis);
  if (!node || typeof node !== 'object') return node;
  if (node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete') {
    const tag = node.type === 'strong' ? 'b' : node.type === 'emphasis' ? 'i' : 's';
    return (node.children ?? []).flatMap((c) => {
      const flat = flattenEmphasis(c);
      for (const f of flat) {
        if (f.type === 'text') f.marks = [...new Set([...(f.marks ?? []), tag])].sort().join('');
        else if (f.children) f.children = f.children.map((x) => (x.type === 'text' ? { ...x, marks: [...new Set([...(x.marks ?? []), tag])].sort().join('') } : x));
      }
      return flat;
    });
  }
  if (Array.isArray(node.children)) return [{ ...node, children: flattenEmphasis(node.children) }];
  return [node];
}

function firstAstDiff(a, b, path = 'root') {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') {
    return `${path}\n    原: ${short(a)}\n    回: ${short(b)}`;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: 结构不同（数组 vs 对象）`;
  if (Array.isArray(a)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (JSON.stringify(a[i]) === JSON.stringify(b[i])) continue;
      return firstAstDiff(a[i], b[i], `${path}[${i}]`) ?? `${path}[${i}]: 不同`;
    }
    return `${path}: 元素顺序不同`;
  }
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    return firstAstDiff(a[k], b[k], `${path}.${k}`) ?? `${path}.${k}: 不同`;
  }
  return `${path}: 内容不同`;
}

function short(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s === undefined ? '<无>' : String(s).slice(0, 120);
}
