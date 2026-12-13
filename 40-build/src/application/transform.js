/** IR 变换管线：裁剪(crop) → 替换(replace) → 附加(attach) */
import { readFileSync, existsSync } from 'node:fs';
import { resolve as rp } from 'node:path';
import { nodeText } from './core/mdast.js';
// parseMarkdown 由调用方（pipeline/组合根）注入，保持本层零适配器依赖

export function applyTransforms(ir, profile, { mdDir = process.cwd(), warn = () => {}, parseMarkdown } = {}) {
  let tree = ir;
  tree = crop(tree, profile.crop ?? {}, warn);
  tree = replaceAll(tree, profile.replace ?? {}, {}, warn);
  tree = attach(tree, profile.attach ?? [], { mdDir, profile, warn, meta: tree.meta, parseMarkdown });
  return tree;
}

// ---------------------------------------------------------------- 裁剪
export function crop(ir, cfg, warn) {
  let children = ir.children ?? [];

  if (cfg.dropNodes?.length) {
    const drop = new Set(cfg.dropNodes);
    const before = children.length;
    children = children.filter((n) => !drop.has(n.type));
    if (children.length !== before) warn(`裁剪：丢弃 ${before - children.length} 个 ${[...drop].join('/')} 节点`);
  }

  if (cfg.maxHeadingDepth && cfg.maxHeadingDepth < 6) {
    const max = cfg.maxHeadingDepth;
    let count = 0;
    children = children.map((n) => {
      if (n.type === 'heading' && n.depth > max) {
        count++;
        return { ...n, type: 'paragraph' };
      }
      return n;
    });
    if (count) warn(`裁剪：${count} 个标题降级为正文（maxHeadingDepth=${max}）`);
  }

  const inc = cfg.includeSections ?? [];
  const exc = cfg.excludeSections ?? [];
  if (inc.length) {
    const kept = filterSections(children, inc, true);
    warn(`裁剪：按白名单保留 ${kept.length}/${children.length} 个块`);
    children = kept;
  }
  if (exc.length) {
    const kept = filterSections(children, exc, false);
    warn(`裁剪：按黑名单移除 ${children.length - kept.length} 个块`);
    children = kept;
  }

  if (cfg.table?.trimEmptyColumns) children = children.map(trimTable);
  if (cfg.table?.trimEmptyRows) children = children.map(trimTableRows);

  const limits = cfg.limits ?? {};
  const onOverflow = cfg.onOverflow ?? 'warn';
  const overflow = (msg, produce) => {
    if (onOverflow === 'error') throw new Error(`裁剪超限：${msg}`);
    warn(`裁剪超限：${msg}${onOverflow === 'truncate' ? '（已截断）' : '（保留原样）'}`);
    return onOverflow === 'truncate' ? produce() : undefined;
  };
  if (limits.textPerBlock) {
    children = children.map((n) => {
      const t = nodeText(n);
      if (t.length <= limits.textPerBlock) return n;
      const replaced = overflow(`块长度 ${t.length} > ${limits.textPerBlock}`, () => ({
        type: 'paragraph',
        children: [{ type: 'text', value: `${t.slice(0, limits.textPerBlock)}…` }],
      }));
      return replaced ?? n;
    });
  }
  if (limits.tableRows) {
    children = children.map((n) => {
      if (n.type !== 'table' || n.children.length <= limits.tableRows) return n;
      const replaced = overflow(`表格行数 ${n.children.length} > ${limits.tableRows}`, () => ({
        ...n,
        children: n.children.slice(0, limits.tableRows),
      }));
      return replaced ?? n;
    });
  }
  if (limits.imageCount) {
    let seen = 0;
    const walk = (node) => {
      if (node.type === 'image') {
        seen++;
        if (seen <= limits.imageCount) return node;
        const replaced = overflow(`图片数量超过 ${limits.imageCount}`, () => ({ type: 'text', value: '' }));
        return replaced ?? node;
      }
      if (node.children) node.children = node.children.map(walk);
      return node;
    };
    children = children.map(walk);
  }

  const stripKeys = cfg.stripFrontMatterKeys ?? [];
  let frontMatter = ir.frontMatter ?? {};
  if (stripKeys.length) {
    frontMatter = { ...frontMatter };
    for (const k of stripKeys) delete frontMatter[k];
  }
  return { ...ir, children, frontMatter };
}

/** 按标题层级切分，include=true 保留命中节，false 移除命中节 */
function filterSections(children, patterns, include) {
  const ranges = [];
  const stack = [];
  children.forEach((n, i) => {
    if (n.type !== 'heading') return;
    while (stack.length && stack[stack.length - 1].depth >= n.depth) {
      const s = stack.pop();
      s.end = i;
    }
    const item = { start: i, depth: n.depth, text: nodeText(n), end: children.length };
    stack.push(item);
    ranges.push(item);
  });
  while (stack.length) stack.pop().end = children.length;

  const hit = new Array(children.length).fill(false);
  for (const r of ranges) {
    if (!patterns.some((p) => wildcard(p, r.text))) continue;
    for (let i = r.start; i < r.end; i++) hit[i] = true;
  }
  return children.filter((_, i) => (include ? hit[i] : !hit[i]));
}

function wildcard(pattern, text) {
  const re = new RegExp('^' + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*') + '$');
  return re.test(text);
}

function trimTable(node) {
  if (node.type !== 'table') return node;
  const cells = node.children ?? [];
  if (!cells.length) return node;
  const nCols = Math.max(...cells.map((r) => r.children.length));
  const empty = new Array(nCols).fill(true);
  for (const row of cells) {
    row.children.forEach((c, i) => {
      if (isEmptyCell(c)) return;
      empty[i] = false;
    });
  }
  const keep = empty.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0);
  if (keep.length === nCols || !keep.length) return node;
  return {
    ...node,
    align: keep.map((i) => node.align?.[i] ?? null),
    children: cells.map((r) => ({ ...r, children: keep.map((i) => r.children[i] ?? { type: 'tableCell', children: [] }) })),
  };
}

function trimTableRows(node) {
  if (node.type !== 'table') return node;
  const rows = node.children ?? [];
  const kept = rows.filter((r) => r.children.some((c) => !isEmptyCell(c)));
  return kept.length === rows.length ? node : { ...node, children: kept };
}

const isEmptyCell = (c) => !nodeText(c).trim();

// ---------------------------------------------------------------- 替换
export function replaceAll(ir, cfg, ctx = {}, warn = () => {}) {
  const vars = { ...(ir.meta?.vars ?? {}) };

  const applyRules = (root) => {
    const walk = (node, scope) => {
      if (!node.children) {
        if (node.type === 'text' || node.type === 'inlineCode') {
          node.value = applyToText(node.value, scope);
        }
        return node;
      }
      const nextScope = scopeFor(node, scope);
      node.children = node.children.map((c) => walk(c, nextScope));
      return node;
    };
    const scopeFor = (node, scope) => {
      if (node.type === 'heading') return 'heading';
      if (node.type === 'code') return 'code';
      if (node.type === 'table') return 'table';
      if (node.type === 'link') return 'link';
      return scope;
    };
    const applyToText = (value, scope) => {
      let out = String(value ?? '');
      for (const rule of normalizeRules) {
        if (rule.on && rule.on !== 'both' && rule.on !== 'md') continue;
        if (rule.scope && rule.scope !== scope && !(rule.scope === 'text' && scope === 'text')) continue;
        out = regexReplace(out, rule, warn);
      }
      for (const rule of cfg.rules ?? []) {
        if (rule.scope && rule.scope !== scope) continue;
        out = regexReplace(out, rule, warn);
      }
      if (tokens) {
        out = out.replace(tokens, (whole, key) => {
          const v = vars[key];
          if (v === undefined) {
            const mode = cfg.tokens?.onMissing ?? 'warn';
            if (mode === 'warn') warn(`占位符未解析: {{${key}}}`);
            if (mode === 'empty') return '';
            return whole;
          }
          return String(v);
        });
      }
      return out;
    };
    return walk(root, 'text');
  };

  const normalizeRules = cfg.normalize ?? [];
  const tokens = cfg.tokens?.pattern ? new RegExp(cfg.tokens.pattern, 'g') : null;
  return applyRules(structuredClone(ir));
}

function regexReplace(text, rule, warn) {
  if (!rule.find) return text;
  try {
    const flags = (rule.flags ?? '').includes('g') ? rule.flags : `${rule.flags ?? ''}g`;
    return text.replace(new RegExp(rule.find, flags), rule.replace ?? '');
  } catch (e) {
    warn(`替换规则无效（${rule.find}）: ${e.message}`);
    return text;
  }
}

// ---------------------------------------------------------------- 附加
export function attach(ir, items, { mdDir, profile, warn, meta, parseMarkdown }) {
  if (!items.length) return ir;
  let children = [...(ir.children ?? [])];
  for (const item of items) {
    if (!whenHolds(item.when, meta)) continue;
    const nodes = buildAttachNodes(item, { mdDir, warn, parseMarkdown });
    if (!nodes.length) continue;
    const at = item.at ?? { end: 'doc' };
    if (at.end === 'doc') {
      if (at.pageBreakBefore) children.push({ type: 'pageBreak' });
      children = children.concat(nodes);
    } else if (at.after) {
      const [kind, text] = splitAnchor(at.after);
      const idx = children.findIndex((n) => matchesAnchor(n, kind, text));
      if (idx < 0) {
        warn(`附加：未找到锚点 ${at.after}，已追加到文末`);
        children = children.concat(nodes);
      } else {
        children = [...children.slice(0, idx + 1), ...nodes, ...children.slice(idx + 1)];
      }
    } else if (at.begin === 'doc') {
      children = nodes.concat(children);
    }
  }
  return { ...ir, children };
}

function splitAnchor(anchor) {
  const m = /^(h[1-6]):(.*)$/.exec(anchor);
  if (!m) return ['h1', anchor];
  return [m[1], m[2]];
}

function matchesAnchor(node, kind, text) {
  if (node.type !== 'heading') return false;
  const depth = Number(kind.slice(1));
  if (node.depth > depth) return false;
  return nodeText(node).includes(text);
}

function whenHolds(when, meta) {
  if (when === undefined || when === null || when === 'always') return true;
  if (typeof when !== 'string') return !!when;
  const expr = when.trim();
  if (!expr) return true;
  const m = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(expr);
  const key = m ? m[1] : expr;
  const v = meta?.vars?.[key] ?? meta?.[key];
  return !(v === undefined || v === null || v === '' || v === false || v === 'false');
}

function buildAttachNodes(item, { mdDir, warn, parseMarkdown }) {
  if (item.type === 'pageBreak') return [{ type: 'pageBreak' }];
  if (item.type === 'text') {
    return [{ type: 'paragraph', children: [{ type: 'text', value: String(item.value ?? '') }] }];
  }
  if (item.type === 'md') {
    const p = rp(mdDir, item.source);
    if (!existsSync(p)) {
      warn(`附加：片段文件不存在 ${p}`);
      return [];
    }
    const { frontMatter, children } = parseMarkdown(readFileSync(p, 'utf8'));
    return children;
  }
  warn(`附加：未知类型 ${item.type}`);
  return [];
}
