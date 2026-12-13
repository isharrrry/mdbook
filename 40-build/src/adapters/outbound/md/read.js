import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfm } from 'micromark-extension-gfm';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import YAML from 'yaml';
import { makeSlug, nodeText } from '../../../application/core/mdast.js';

/** 拆出 YAML front matter */
export function splitFrontMatter(md) {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(md);
  if (!m) return { frontMatter: {}, body: md };
  let fm = {};
  try {
    fm = YAML.parse(m[1]) ?? {};
  } catch (e) {
    throw new Error(`front matter 解析失败: ${e.message}`);
  }
  return { frontMatter: fm, body: md.slice(m[0].length) };
}

const PAGEBREAK_RE = /^<!--\s*mdword:pagebreak\s*-->$/;
const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i;
const IMG_RE = /<img\b([^>]*)\/?>/gi;
const ATTR_RE = /([\w-]+)\s*=\s*"([^"]*)"|([\w-]+)\s*=\s*'([^']*)'/g;

/**
 * 内嵌 HTML 里的 <img> 要当成图片节点，否则 Word 里这些图会整块消失
 * （技术文档常见写法：<img src="界面图/x.svg" alt="..." style="width:100%">）。
 * 其它 HTML 原样留成 html 节点，由转换层按"忽略 + 告警"处理。
 */
function htmlToNodes(node) {
  const out = [];
  const value = String(node.value ?? '');
  let last = 0;
  IMG_RE.lastIndex = 0;
  let m;
  while ((m = IMG_RE.exec(value))) {
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    let a;
    while ((a = ATTR_RE.exec(m[1]))) attrs[(a[1] ?? a[3]).toLowerCase()] = a[2] ?? a[4] ?? '';
    if (!attrs.src) continue;
    const before = value.slice(last, m.index).trim();
    if (before) out.push({ type: 'html', value: before });
    out.push({ type: 'paragraph', children: [{ type: 'image', url: attrs.src, alt: attrs.alt ?? '', title: attrs.title || null }] });
    last = m.index + m[0].length;
  }
  const rest = value.slice(last).trim();
  if (rest) out.push({ type: 'html', value: rest });
  return out.length ? out : [node];
}

/**
 * `NF-01~~15＋XIF-01~~06＋ACC` 这种"用双波浪线表示区间"的写法会被 GFM 当成删除线。
 * 判定：内容必须含数字，且只由编号/区间常见字符组成（字母数字、+-、全角＋、点、斜杠、下划线、空格）。
 * 命中就把节点还原成纯文本（保留原样的 ~~）。中文/句子型的删除线不受影响。
 */
const RANGE_LIKE_RE = /^[\dA-Za-z０-９＋+\-—~.\/·、_ ]+$/;

function restoreRangeTildes(nodes) {
  return nodes.map((n) => {
    if (n.type === 'delete') {
      const txt = nodeText(n);
      if (/[\d０-９]/.test(txt) && RANGE_LIKE_RE.test(txt)) return { type: 'text', value: `~~${txt}~~` };
      return n;
    }
    if (n.children) return { ...n, children: restoreRangeTildes(n.children) };
    return n;
  });
}

/** markdown 文本 → IR(mdast 扩展) */
export function parseMarkdown(md, opts = {}) {
  const { frontMatter, body } = splitFrontMatter(md);
  const tree = fromMarkdown(body, {
    // singleTilde:false —— 关掉「单个 ~ 也算删除线」。
    // GFM 规范是 `~~删除~~`，但 micromark 默认允许 `~删除~`，于是技术文档里的
    // 区间写法（01~07、ADR-01~12、0.1~120ms、20%~400%）会两两配对，
    // 把中间一大段文字整块划掉。这里只认成对的双波浪线。
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const root = { type: 'root', children: tree.children, frontMatter, meta: {} };

  // 1) <!-- mdword:pagebreak --> → pageBreak 节点
  root.children = root.children.flatMap((n) => {
    if (n.type === 'html' && PAGEBREAK_RE.test(n.value.trim())) return [{ type: 'pageBreak' }];
    if (n.type === 'html') return htmlToNodes(n);
    return [n];
  });

  // 2) `~~NF-01~~15~~XIF-01~~06` 这类编号区间被 GFM 当成删除线 → 还原成文本
  root.children = restoreRangeTildes(root.children);

  // 3) GFM alert（> [!WARNING]）→ callout
  for (const n of root.children) {
    if (n.type !== 'blockquote' || !n.children?.length) continue;
    const first = n.children[0];
    if (first.type !== 'paragraph') continue;
    const t = nodeText(first);
    const m = CALLOUT_RE.exec(t);
    if (!m) continue;
    n.type = 'callout';
    n.kind = m[1].toLowerCase();
    // 去掉首行标记
    const firstText = first.children?.[0];
    if (firstText && firstText.type === 'text') {
      firstText.value = firstText.value.replace(CALLOUT_RE, '');
    }
    if (first.children?.length && !nodeText(first)) n.children.shift();
  }

  // 4) 标题锚点（确定性），供双向链接使用
  const seen = new Map();
  const headings = [];
  for (const n of root.children) {
    if (n.type !== 'heading') continue;
    const text = nodeText(n);
    n.anchor = opts.anchors === false ? undefined : makeSlug(text, seen);
    headings.push({ depth: n.depth, text, anchor: n.anchor });
  }
  root.meta.headings = headings;

  // 5) 元信息
  const fm = frontMatter || {};
  const h1 = headings.find((h) => h.depth === 1);
  root.meta.title = fm.title ?? h1?.text ?? '未命名文档';
  root.meta.subtitle = fm.subtitle ?? '';
  root.meta.docNo = fm.docNo ?? fm.code ?? '';
  root.meta.version = fm.version ?? '';
  root.meta.author = fm.author ?? '';
  root.meta.company = fm.company ?? '';
  root.meta.date = normalizeDate(fm.date);
  root.meta.vars = { ...(fm.vars ?? {}), ...pickVars(fm) };
  return root;
}

function normalizeDate(d) {
  if (!d) return '';
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  return String(d);
}

function pickVars(fm) {
  const out = {};
  for (const [k, v] of Object.entries(fm)) {
    if (['title', 'subtitle', 'docNo', 'code', 'version', 'author', 'company', 'date', 'vars'].includes(k)) continue;
    if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
  }
  return out;
}
