/**
 * docx → IR(mdast)
 * 反查优先级：自定义样式标记 > 模板样式名/Id 反查表 > outlineLvl > 指纹推断 > 正文
 */
import JSZip from 'jszip';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { assertDocxBuffer, decodeXml, parseRels, parseStyles, resolveRelTarget, REL_TYPE } from './package.js';
import { makeSlug } from '../../../application/core/mdast.js';

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export async function docxToMarkdown({ buffer, profile, outDir, assetDir, log = () => {} }) {
  const warnings = [];
  const warn = (m) => {
    warnings.push(m);
    log(`[warn] ${m}`);
  };
  assertDocxBuffer(buffer);
  const zip = await JSZip.loadAsync(buffer);
  const readText = async (n) => (zip.file(n) ? zip.file(n).async('string') : null);

  const docXml = (await readText('word/document.xml')) ?? '';
  const stylesXml = (await readText('word/styles.xml')) ?? '';
  const numberingXml = (await readText('word/numbering.xml')) ?? '';
  const relsXml = (await readText('word/_rels/document.xml.rels')) ?? '';
  const styleMap = parseStyles(stylesXml);
  const rels = parseRels(relsXml);
  const numbering = parseNumbering(numberingXml);
  const bodyXml = /<w:body>([\s\S]*)<\/w:body>/.exec(docXml)?.[1] ?? '';
  const defaults = parseDocDefaults(stylesXml);

  const state = {
    profile,
    styleMap,
    numbering,
    rels,
    zip,
    warn,
    defaults,
    headingSizes: [],
    imageCounter: 0,
    assets: [],
    outDir: outDir ?? process.cwd(),
    assetDir: assetDir ?? 'assets',
    usedAnchors: new Map(),
  };
  state.resolveRole = buildRoleResolver(state);

  const blocks = splitBlocks(bodyXml).filter((b) => !/^<w:sectPr/.test(b));
  const stats = collectStats(blocks, state);
  state.headingSizes = stats.headingSizes;
  state.bodySize = stats.bodySize;
  // 配置档里声明的字号 → 标题层级（learn 出来的档一定带这组值，于是它也能反向读取同类文档）
  // 与正文同字号的角色（如 h4=h1 都是 10.5pt 的档）不能用来识别标题，否则整篇正文都会被当成标题
  state.profileHeadingSizes = new Map();
  const bodySize = state.profile.styles.body?.font?.size;
  for (let d = 1; d <= 6; d++) {
    const sz = state.profile.styles[`h${d}`]?.font?.size;
    if (!sz) continue;
    if (bodySize && sz <= bodySize) continue;
    if (!state.profileHeadingSizes.has(sz)) state.profileHeadingSizes.set(sz, d);
  }

  const children = await aggregate(blocks, state);
  const headings = [];
  for (const n of children) {
    if (n.type !== 'heading') continue;
    n.anchor = makeSlug(textOf(n), state.usedAnchors);
    headings.push({ depth: n.depth, text: textOf(n), anchor: n.anchor });
  }
  const title = headings.find((h) => h.depth === 1)?.text ?? '';
  const ir = {
    type: 'root',
    children,
    frontMatter: {},
    meta: { title, headings, vars: {}, source: 'docx' },
  };
  return { ir, warnings, assets: state.assets, styleMap };
}

function textOf(node) {
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map(textOf).join('');
}

/** 文档默认字体/字号：大量中文文档把正文格式放在这里，段落本身不写任何 rPr */
function parseDocDefaults(stylesXml) {
  const block = /<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/.exec(stylesXml)?.[1] ?? '';
  const normal = /<w:style [^>]*w:styleId="(?:Normal|1)"[^>]*>([\s\S]*?)<\/w:style>/.exec(stylesXml)?.[1] ?? '';
  const pick = (re) => re.exec(block)?.[1] ?? re.exec(normal)?.[1];
  return {
    size: intOrUndef(pick(/<w:sz w:val="(\d+)"/)),
    ascii: pick(/<w:rFonts[^>]*w:ascii="([^"]+)"/),
    eastAsia: pick(/<w:rFonts[^>]*w:eastAsia="([^"]+)"/),
  };
}

// ---------------------------------------------------------------- 样式反查
function buildRoleResolver(state) {
  const { profile, styleMap } = state;
  const byStyleId = new Map();
  const byName = new Map();
  const explicit = profile.fromWord?.styleRole ?? {};
  for (const [name, mdEl] of Object.entries(explicit)) {
    if (styleMap.has(name)) byStyleId.set(name, mdEl);
    byName.set(name, mdEl);
  }
  // profile.map 里声明了 styleId 的角色 → 反向 md 元素
  for (const [mdEl, spec] of Object.entries(profile.map)) {
    const role = spec?.role;
    if (!role) continue;
    const styleId = profile.styles[role]?.styleId;
    if (styleId) {
      byStyleId.set(styleId, mdEl);
      const name = styleMap.get(styleId)?.name;
      if (name) byName.set(name, mdEl);
    }
  }
  for (const [id, s] of styleMap) {
    if (s.type !== 'paragraph') continue;
    const m = /^heading\s*(\d)$/i.exec(s.name) ?? /^标题\s*(\d)$/.exec(s.name) ?? /^H(\d)$/.exec(s.name);
    if (m) byStyleId.set(id, `heading${m[1]}`);
  }
  return (pInfo) => {
    const id = pInfo.styleId;
    const s = id ? styleMap.get(id) : undefined;
    if (id) {
      const qCodeM = /^mdwordQuote_code_(.+)$/.exec(id);
      if (qCodeM) return { kind: 'code', lang: qCodeM[1] === 'text' ? '' : qCodeM[1], inQuote: true };
      if (id === 'mdwordQuote_li') return { kind: 'list', inQuote: true };
      const codeM = /^mdwordCode_(.+)$/.exec(id);
      if (codeM) return { kind: 'code', lang: codeM[1] === 'text' ? '' : codeM[1] };
      if (id === 'mdwordHr') return { kind: 'thematicBreak' };
      if (id === 'mdwordCaption') return { kind: 'caption' };
      if (id === 'mdwordQuote') return { kind: 'quote' };
      const calloutM = /^mdwordCallout_(\w+)$/.exec(id);
      if (calloutM) return { kind: 'callout', calloutKind: calloutM[1] };
    }
    if (pInfo.outlineLvl !== undefined) return { kind: 'heading', depth: Math.min(pInfo.outlineLvl + 1, 6) };
    const byId = id ? byStyleId.get(id) : undefined;
    if (byId) return mdElementToKind(byId);
    if (s) {
      const byNm = byName.get(s.name);
      if (byNm) return mdElementToKind(byNm);
      const m = /^heading\s*(\d)$/i.exec(s.name) ?? /^标题\s*(\d)$/.exec(s.name);
      if (m) return { kind: 'heading', depth: Math.min(+m[1], 6) };
      if (s.outlineLvl !== undefined) return { kind: 'heading', depth: Math.min(s.outlineLvl + 1, 6) };
    }
    if (pInfo.numPr) return { kind: 'list' };
    if (pInfo.borderLeft) return { kind: 'quote' };
    if (pInfo.fingerprint) {
      const fp = pInfo.fingerprint;
      if (fp.mono) return { kind: 'code', lang: '' };
      if (fp.headingDepth) return { kind: 'heading', depth: fp.headingDepth };
    }
    return { kind: 'paragraph' };
  };
}

/**
 * 指纹推断：给「没有样式、只有直接格式」的段落猜语义（中文文档的常态）。
 * 只用两类证据，都可解释：
 *   1) 等宽西文字体 → 代码
 *   2) 字号：先查配置档声明的大小（learn 出来的档），再退回本文档内部的字号排名
 * 注意：只在样式反查全部落空后才会被采用（resolveRole 的检查顺序保证了这一点）。
 */
function inferFingerprint(p, state) {
  const cfg = state.profile.fromWord ?? {};
  if (cfg.fingerprintFallback === false) return undefined;
  const text = (p.text ?? '').trim();
  const fp = {};
  if (p.maxSize && text && text.length <= 200) {
    const firstAscii = p.runs.find((r) => r.ascii)?.ascii;
    fp.mono = firstAscii ? MONO_RE.test(firstAscii) : false;
  }
  if (p.maxSize && cfg.headingBySize !== false && !p.numPr) {
    const len = text.length;
    const biggerThanBody = state.bodySize === undefined || p.maxSize > state.bodySize;
    if (len > 0 && len <= 80 && !/\n/.test(text) && biggerThanBody) {
      if (state.profileHeadingSizes?.has(p.maxSize)) {
        fp.headingDepth = state.profileHeadingSizes.get(p.maxSize);
        fp.evidence = `字号 ${p.maxSize / 2}pt 命中配置档标题字号`;
      } else if (state.headingSizes?.length) {
        const idx = state.headingSizes.indexOf(p.maxSize);
        if (idx >= 0 && idx < 6) {
          fp.headingDepth = idx + 1;
          fp.evidence = `字号 ${p.maxSize / 2}pt 为全文第 ${idx + 1} 大字号`;
        }
      }
    }
  }
  return Object.keys(fp).length ? fp : undefined;
}

function mdElementToKind(mdEl) {
  const m = /^heading(\d)$/.exec(mdEl);
  if (m) return { kind: 'heading', depth: Math.min(+m[1], 6) };
  if (mdEl === 'codeBlock') return { kind: 'code', lang: '' };
  if (mdEl === 'blockquote') return { kind: 'quote' };
  if (mdEl === 'list') return { kind: 'list' };
  if (mdEl === 'paragraph') return { kind: 'paragraph' };
  if (mdEl === 'caption') return { kind: 'caption' };
  if (mdEl === 'callout') return { kind: 'callout', calloutKind: 'note' };
  return { kind: 'paragraph' };
}

// ---------------------------------------------------------------- 统计（指纹推断）
function collectStats(blocks, state) {
  const sizeHist = new Map();
  const probes = [];
  for (const b of blocks) {
    if (!/^<w:p[\s>]/.test(b)) continue;
    const p = parseParagraph(b, state.defaults);
    if (p.styleId) continue;
    if (p.numPr) continue;
    const text = p.runs.map((r) => r.text).join('').trim();
    if (!text) continue;
    const sizes = p.runs.map((r) => r.size).filter(Boolean);
    if (!sizes.length) continue;
    const size = Math.max(...sizes);
    const bold = p.runs.some((r) => r.bold);
    sizeHist.set(size, (sizeHist.get(size) ?? 0) + 1);
    probes.push({ size, bold, text });
  }
  const bodySize = [...sizeHist.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const headingSizes = [...sizeHist.keys()]
    .filter((s) => bodySize !== undefined && s > bodySize)
    .sort((a, b) => b - a)
    .slice(0, 6);
  return { bodySize, headingSizes, probes };
}

// ---------------------------------------------------------------- 块解析
function splitBlocks(xml) {
  const out = [];
  const re = /<(w:p|w:tbl|w:sdt|w:sectPr)[\s>]/g;
  let i = 0;
  while (i < xml.length) {
    re.lastIndex = i;
    const m = re.exec(xml);
    if (!m) break;
    const tag = m[1];
    const start = m.index;
    const tagRe = new RegExp(`<${tag}(?=[\\s>])|</${tag}>`, 'g');
    tagRe.lastIndex = start;
    let depth = 0;
    let mm;
    let end = -1;
    while ((mm = tagRe.exec(xml))) {
      if (mm[0][1] === '/') {
        depth--;
        if (depth === 0) {
          end = tagRe.lastIndex;
          break;
        }
      } else depth++;
    }
    if (end < 0) break;
    const chunk = xml.slice(start, end);
    if (tag === 'w:sdt') {
      // 内容控件：解开，递归处理内部块
      const inner = /<w:sdtContent>([\s\S]*)<\/w:sdtContent>/.exec(chunk)?.[1];
      if (inner) out.push(...splitBlocks(inner));
    } else {
      out.push(chunk);
    }
    i = end;
  }
  return out;
}

function parseParagraph(xml, defaults = {}) {
  const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(xml)?.[1] ?? '';
  const styleId = /<w:pStyle w:val="([^"]+)"/.exec(pPr)?.[1];
  const outlineLvl = intOrUndef(/<w:outlineLvl w:val="(-?\d+)"/.exec(pPr)?.[1]);
  const numPrM = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pPr)?.[1];
  const numPr = numPrM
    ? {
        ilvl: intOrUndef(/<w:ilvl w:val="(-?\d+)"/.exec(numPrM)?.[1]) ?? 0,
        numId: intOrUndef(/<w:numId w:val="(-?\d+)"/.exec(numPrM)?.[1]),
      }
    : null;
  const indLeft = intOrUndef(/<w:ind [^>]*w:left="(-?\d+)"/.exec(pPr)?.[1]) ?? intOrUndef(/<w:ind [^>]*w:start="(-?\d+)"/.exec(pPr)?.[1]);
  const align = /<w:jc w:val="([^"]+)"/.exec(pPr)?.[1];
  const hasBorder = /<w:pBdr>/.test(pPr);
  const borderLeft = /<w:pBdr>[\s\S]*?<w:left [^>]*w:val="(?!nil)([^"]+)"/.test(pPr);
  const hasShd = /<w:shd [^>]*w:fill="([0-9A-Fa-f]{6})"/.exec(pPr)?.[1];
  const pageBreakBefore = /<w:pageBreakBefore\b/.test(pPr);

  const runs = [];
  const links = [];
  const images = [];
  // 顺序扫描 w:r / w:hyperlink
  const tokenRe = /<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r\b[^>]*\/>|<w:r\b[^>]*>[\s\S]*?<\/w:r>|<w:br\b[^>]*\/>/g;
  let m;
  while ((m = tokenRe.exec(xml))) {
    if (m[1] !== undefined) {
      const rid = /r:id="([^"]+)"/.exec(m[1])?.[1];
      const inner = m[2];
      const innerRuns = extractRuns(inner, defaults);
      links.push({ rid, runs: innerRuns.length });
      for (const r of innerRuns) {
        r.link = rid;
        runs.push(r);
      }
      continue;
    }
    const chunk = m[0];
    if (/^<w:br\b/.test(chunk)) {
      const type = /w:type="([^"]+)"/.exec(chunk)?.[1];
      runs.push({ text: '\n', br: true, brType: type });
      continue;
    }
    const r = extractRun(chunk, defaults);
    if (r) runs.push(r);
  }

  const hasPageBreak = /<w:br\b[^>]*w:type="page"/.test(xml);
  const hasDrawing = /<w:drawing\b/.test(xml);
  const hasField = /<w:instrText[^>]*>([\s\S]*?)<\/w:instrText>/.test(xml);
  const sizes = runs.map((r) => r.size).filter(Boolean);

  return {
    type: 'p',
    styleId,
    outlineLvl,
    numPr,
    indLeft,
    align,
    hasBorder,
    borderLeft,
    shd: hasShd,
    pageBreakBefore,
    maxSize: sizes.length ? Math.max(...sizes) : undefined,
    runs,
    hasPageBreak,
    hasDrawing,
    hasField,
    text: runs.map((r) => r.text).join(''),
    images: extractImages(xml),
    xml,
  };
}

function extractRuns(innerXml, defaults = {}) {
  const out = [];
  const re = /<w:r\b[^>]*\/>|<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
  let m;
  while ((m = re.exec(innerXml))) {
    const r = extractRun(m[0], defaults);
    if (r) out.push(r);
  }
  return out;
}

function extractRun(chunk, defaults = {}) {
  const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(chunk)?.[1] ?? '';
  const textParts = [];
  const inner = chunk.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, '');
  const tokRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:drawing\b/g;
  let m;
  while ((m = tokRe.exec(inner))) {
    if (m[1] !== undefined) textParts.push(decodeXml(m[1]));
    else if (m[0].startsWith('<w:tab')) textParts.push('\t');
    else if (m[0].startsWith('<w:br')) textParts.push('\n');
    else if (m[0].startsWith('<w:drawing')) textParts.push('');
  }
  const text = textParts.join('');
  const rStyle = /<w:rStyle w:val="([^"]+)"/.exec(rPr)?.[1];
  const ascii = /<w:rFonts[^>]*w:ascii="([^"]+)"/.exec(rPr)?.[1];
  const eastAsia = /<w:rFonts[^>]*w:eastAsia="([^"]+)"/.exec(rPr)?.[1];
  const size = intOrUndef(/<w:sz w:val="(\d+)"/.exec(rPr)?.[1]) ?? defaults.size;
  const bold = /<w:b\/>|<w:b w:val="(1|true|on)"/.test(rPr);
  const italic = /<w:i\/>|<w:i w:val="(1|true|on)"/.test(rPr);
  const strike = /<w:strike\/>|<w:strike w:val="(1|true|on)"/.test(rPr);
  const mono = isMono(ascii, rStyle);
  if (!text && !mono) return null;
  return { text, rStyle, ascii, eastAsia, size, bold, italic, strike, mono };
}

const MONO_RE = /consolas|courier|monaco|menlo|mono|仿宋|等线.*code|Source Code|Inconsolata|Fira Code/i;
const isMono = (ascii, rStyle) => (rStyle && /code/i.test(rStyle)) || (ascii ? MONO_RE.test(ascii) : false);

function extractImages(xml) {
  const out = [];
  const re = /<a:blip\b[^>]*r:embed="([^"]+)"/g;
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

// ---------------------------------------------------------------- 表格
function parseTable(xml, state) {
  const rows = [];
  const colAligns = [];
  const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const rowXml = rm[1];
    const cells = [];
    const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
    let cm;
    while ((cm = cellRe.exec(rowXml))) {
      const cellXml = cm[1];
      const gridSpan = intOrUndef(/<w:gridSpan w:val="(\d+)"/.exec(cellXml)?.[1]);
      const spans = gridSpan && gridSpan > 1 ? gridSpan : 1;
      const inner = splitBlocks(cellXml).filter((b) => /^<w:p[\s>]/.test(b));
      const paras = inner.map((p) => parseParagraph(p, state.defaults));
      const text = paras
        .map((p) => p.runs.map((r) => r.text).join(''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const jc = paras[0]?.align;
      const isHeaderRow = rows.length === 0;
      const nodes = paras[0] ? runsToInline(paras[0], state, { uniform: isHeaderRow }) : [];
      if (paras.length > 1) state.warn('单元格内多段落，已合并为一行（GFM 不支持单元格内换行分块）');
      for (let i = 0; i < spans; i++) {
        const idx = cells.length;
        cells.push(i === 0 ? { text, nodes } : { text: '', nodes: [] });
        // 首行（表头）不参与列对齐推断，否则「表头居中」会污染所有列
        if (jc && rows.length > 0) colAligns[idx] = colAligns[idx] === undefined ? jc : colAligns[idx] === jc ? jc : 'mixed';
      }
      if (spans > 1) state.warn('表格存在合并单元格，已按空单元格补齐（GFM 无法表达合并）');
    }
    rows.push(cells);
  }
  const align = colAligns.map((a) => (a === 'center' || a === 'right' || a === 'left' ? a : null));
  return { rows, align };
}

// ---------------------------------------------------------------- 聚合
async function aggregate(blocks, state) {
  const out = [];
  let listStack = [];
  let quoteBuf = [];
  let codeBuf = null;
  let pendingCaption = null;

  const flushQuote = () => {
    if (!quoteBuf.length) return;
    out.push({ type: 'blockquote', children: quoteBuf });
    quoteBuf = [];
  };
  const flushCode = () => {
    if (!codeBuf) return;
    const value = codeBuf.lines.join('\n');
    out.push({ type: 'code', lang: codeBuf.lang, value });
    codeBuf = null;
  };
  const flushList = () => {
    listStack = [];
  };

  for (const block of blocks) {
    if (/^<w:tbl[\s>]/.test(block)) {
      flushQuote(); flushCode(); flushList();
      const { rows, align } = parseTable(block, state);
      if (!rows.length) continue;
      // 全空表格（常见于封面/目录的版式表格）不产出，否则会变成一堆只有分隔线的空表
      if (!rows.some((r) => r.some((c) => String(c.text ?? '').trim()))) continue;
      const head = rows[0];
      const body = rows.slice(1);
      const nCols = Math.max(...rows.map((r) => r.length));
      out.push({
        type: 'table',
        align: Array.from({ length: nCols }, (_, i) => align[i] ?? null),
        children: [head, ...body].map((cells) => ({
          type: 'tableRow',
          children: Array.from({ length: nCols }, (_, i) => ({
            type: 'tableCell',
            children: cells[i]?.nodes ?? [],
          })),
        })),
      });
      if (pendingCaption) { out.push(pendingCaption); pendingCaption = null; }
      continue;
    }
    const p = parseParagraph(block, state.defaults);
    // 跳过 mdword 自动生成的封面 / 目录 / 原生 TOC 域
    if (isAutoBlock(p, state)) continue;
    p.fingerprint = inferFingerprint(p, state);
    const role = state.resolveRole(p);
    if (!p.text.trim() && !p.hasDrawing && !p.hasPageBreak && role.kind !== 'thematicBreak' && role.kind !== 'quote') continue;

    // 分页符
    if (p.hasPageBreak) {
      flushQuote(); flushCode(); flushList();
      out.push({ type: 'pageBreak' });
      continue;
    }

    if (role.kind === 'code') {
      if (state.profile.fromWord?.aggregate?.code === false) {
        flushQuote(); flushCode(); flushList();
        out.push({ type: 'paragraph', children: runsToInline(p, state) });
        continue;
      }
      if (role.inQuote) {
        flushCode(); flushList();
        quoteBuf.push({ type: 'code', lang: role.lang ?? '', value: p.text.replace(/\n$/, '') });
        continue;
      }
      flushQuote(); flushList();
      if (codeBuf && codeBuf.lang !== (role.lang ?? '')) flushCode();
      if (!codeBuf) codeBuf = { lang: role.lang ?? '', lines: [] };
      codeBuf.lines.push(...p.text.split('\n'));
      continue;
    }
    flushCode();

    if (role.kind === 'list' || p.numPr) {
      if (state.profile.fromWord?.aggregate?.list === false) {
        flushQuote();
        out.push({ type: 'paragraph', children: runsToInline(p, state) });
        continue;
      }
      if (!role.inQuote) flushQuote();
      const { ilvl = 0, numId } = p.numPr ?? {};
      const ordered = isOrdered(state.numbering, numId, ilvl);
      const item = { type: 'listItem', spread: false, children: [{ type: 'paragraph', children: runsToInline(p, state) }] };
      const taskM = /^([☐☑☒])\s*/.exec(p.text);
      if (taskM) {
        item.checked = taskM[1] === '☑';
        item.children[0].children = runsToInline({ ...p, runs: stripTaskPrefix(p.runs) }, state);
      }
      // 用栈维持嵌套：以 (numId, ilvl) 作为列表身份，numId 变化即新列表
      while (listStack.length && listStack[listStack.length - 1].level > ilvl) listStack.pop();
      const top = listStack[listStack.length - 1];
      if (top && top.level === ilvl && top.numId === numId) {
        top.node.children.push(item);
      } else {
        while (listStack.length && listStack[listStack.length - 1].level >= ilvl) listStack.pop();
        const parent = listStack[listStack.length - 1];
        const listNode = {
          type: 'list',
          ordered,
          start: startOf(state.numbering, numId, ilvl),
          spread: false,
          children: [item],
        };
        if (parent) {
          // 嵌套列表必须落在「父列表的最后一个列表项」内，否则会拍平
          const lastItem = parent.node.children[parent.node.children.length - 1];
          if (lastItem?.type === 'listItem') lastItem.children.push(listNode);
          else parent.node.children.push(listNode);
        } else if (role.inQuote) quoteBuf.push(listNode);
        else out.push(listNode);
        listStack.push({ level: ilvl, numId, node: listNode });
      }
      continue;
    }
    flushList();

    if (role.kind === 'heading') {
      flushQuote();
      if (pendingCaption) { out.push(pendingCaption); pendingCaption = null; }
      out.push({ type: 'heading', depth: role.depth, children: runsToInline(p, state, { heading: true }) });
      continue;
    }
    if (role.kind === 'quote') {
      if (state.profile.fromWord?.aggregate?.quote === false) {
        flushList(); flushQuote();
        out.push({ type: 'paragraph', children: runsToInline(p, state) });
        continue;
      }
      flushList();
      quoteBuf.push({ type: 'paragraph', children: runsToInline(p, state) });
      continue;
    }
    flushQuote();
    if (role.kind === 'thematicBreak') {
      out.push({ type: 'thematicBreak' });
      continue;
    }
    if (role.kind === 'callout') {
      if (pendingCaption) { out.push(pendingCaption); pendingCaption = null; }
      out.push({
        type: 'callout',
        kind: role.calloutKind ?? 'note',
        children: [{ type: 'paragraph', children: runsToInline(p, state) }],
      });
      continue;
    }
    if (role.kind === 'caption') {
      const cap = { type: 'paragraph', children: runsToInline(p, state), data: { caption: true } };
      pendingCaption = cap;
      continue;
    }
    if (p.hasDrawing) {
      const imgs = await resolveImages(p, state);
      for (const img of imgs) out.push(img);
      continue;
    }
    if (pendingCaption) { out.push(pendingCaption); pendingCaption = null; }
    out.push({ type: 'paragraph', children: runsToInline(p, state) });
  }
  flushQuote();
  flushCode();
  if (pendingCaption) out.push(pendingCaption);
  return mergeCaptions(out);
}

/** 图/表题注合并回前一个图片段落 */
function mergeCaptions(nodes) {
  const out = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (n.data?.caption && prev?.type === 'paragraph' && prev.children?.length === 1 && prev.children[0].type === 'image') {
      prev.children[0].title = textOf(n);
      continue;
    }
    out.push(n);
  }
  return out;
}

/** 封面/目录等自动内容：读回时不予输出 */
function isAutoBlock(p, state) {
  const id = p.styleId ?? '';
  if (/^mdword(?:Cover|Toc|FrontBreak)/.test(id)) return true;
  const name = state.styleMap.get(id)?.name ?? '';
  if (/^mdword (?:Cover|Toc|FrontBreak)/.test(name)) return true;
  if (/^(toc\s*\d?|toc heading|目录\s*\d?)$/i.test(name)) return true;
  if (/TOC \\o/.test(p.xml)) return true;
  return false;
}

/** 标题统一加粗/斜体（来自样式而非强调）时，回写 MD 不应再包 ** __ */
function suppressUniformEmphasis(segs) {
  const solid = segs.filter((s) => s.text && s.text.trim());
  if (!solid.length) return segs;
  const out = solid.map((s) => ({ ...s }));
  if (out.every((s) => s.bold)) for (const s of out) s.bold = false;
  if (out.every((s) => s.italic)) for (const s of out) s.italic = false;
  return out;
}

function stripTaskPrefix(runs) {
  const copy = runs.map((r) => ({ ...r }));
  for (const r of copy) {
    if (!r.text) continue;
    r.text = r.text.replace(/^([☐☑☒])\s*/, '');
    break;
  }
  return copy;
}

async function resolveImages(p, state) {
  const out = [];
  for (const embed of p.images) {
    const rel = state.rels.find((r) => r.id === embed);
    if (!rel) {
      state.warn(`图片引用丢失: ${embed}`);
      continue;
    }
    const partName = resolveRelTarget(rel.target);
    const buf = state.zip.file(partName) ? await state.zip.file(partName).async('nodebuffer') : null;
    if (!buf) {
      state.warn(`图片零件缺失: ${partName}`);
      continue;
    }
    const ext = (partName.match(/\.(\w+)$/)?.[1] ?? 'png').toLowerCase();
    state.imageCounter += 1;
    const pattern = state.profile.fromWord?.image?.namePattern ?? 'img-{n}.{ext}';
    const name = pattern.replace(/\{n\}/g, String(state.imageCounter)).replace(/\{ext\}/g, ext);
    const dir = join(state.outDir, state.assetDir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), buf);
    state.assets.push({ name, path: join(state.assetDir, name).replace(/\\/g, '/') });
    const alt = guessAlt(p);
    out.push({
      type: 'paragraph',
      children: [{ type: 'image', url: `${state.assetDir}/${name}`, alt: alt || name, title: null }],
    });
  }
  return out;
}

function guessAlt(p) {
  const m = /<wp:docPr[^>]*descr="([^"]*)"/.exec(p.xml);
  return m ? decodeXml(m[1]) : '';
}

// ---------------------------------------------------------------- 行内还原
function runsToInline(p, state, opts = {}) {
  const segs = [];
  for (const r of p.runs ?? []) {
    if (!r.text) continue;
    const key = `${r.mono ? 'c' : ''}${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${r.strike ? 's' : ''}${r.link ? `l${r.link}` : ''}`;
    const prev = segs[segs.length - 1];
    if (prev && prev.key === key) prev.text += r.text;
    else segs.push({ key, text: r.text, ...r });
  }
  const useSegs = opts.heading || opts.uniform ? suppressUniformEmphasis(segs) : segs;
  const nodes = [];
  for (const s of useSegs) {
    if (!s.text) continue;
    nodes.push(wrapSegment(s, state));
  }
  // 首尾空白剪裁
  if (nodes.length && nodes[0].type === 'text') nodes[0].value = nodes[0].value.replace(/^[ \t]+$/, '');
  return nodes;
}

function wrapSegment(seg, state) {
  if (seg.mono) return { type: 'inlineCode', value: seg.text };
  let node = { type: 'text', value: seg.text };
  if (seg.strike) node = { type: 'delete', children: [node] };
  if (seg.italic) node = { type: 'emphasis', children: [node] };
  if (seg.bold) node = { type: 'strong', children: [node] };
  if (seg.link) {
    const rel = state.rels.find((r) => r.id === seg.link);
    node = { type: 'link', url: rel?.target ?? '#', title: null, children: [node] };
  }
  return node;
}

// ---------------------------------------------------------------- numbering
function parseNumbering(xml) {
  const abstracts = new Map();
  const nums = new Map();
  if (!xml) return { abstracts, nums };
  const absRe = /<w:abstractNum [^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g;
  let m;
  while ((m = absRe.exec(xml))) {
    const id = +m[1];
    const levels = [];
    const lvlRe = /<w:lvl w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g;
    let lm;
    while ((lm = lvlRe.exec(m[2]))) {
      const body = lm[2];
      levels[+lm[1]] = {
        numFmt: /<w:numFmt w:val="([^"]+)"/.exec(body)?.[1] ?? 'decimal',
        start: intOrUndef(/<w:start w:val="(-?\d+)"/.exec(body)?.[1]) ?? 1,
        text: /<w:lvlText w:val="([^"]*)"/.exec(body)?.[1] ?? '',
      };
    }
    abstracts.set(id, levels);
  }
  const numRe = /<w:num w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g;
  while ((m = numRe.exec(xml))) {
    const id = +m[1];
    const absId = intOrUndef(/<w:abstractNumId w:val="(\d+)"/.exec(m[2])?.[1]);
    const startOverride = intOrUndef(/<w:lvlOverride w:ilvl="0">\s*<w:startOverride w:val="(-?\d+)"/.exec(m[2])?.[1]);
    nums.set(id, { absId, startOverride });
  }
  return { abstracts, nums };
}

function levelInfo(numbering, numId, ilvl = 0) {
  const num = numbering.nums.get(numId);
  if (!num) return null;
  const levels = numbering.abstracts.get(num.absId);
  return levels?.[ilvl] ?? levels?.[0] ?? null;
}

function isOrdered(numbering, numId, ilvl) {
  const lv = levelInfo(numbering, numId, ilvl);
  return lv ? lv.numFmt !== 'bullet' : true;
}

function startOf(numbering, numId, ilvl) {
  const num = numbering.nums.get(numId);
  const lv = levelInfo(numbering, numId, ilvl);
  return num?.startOverride ?? lv?.start ?? 1;
}

const intOrUndef = (v) => (v === undefined ? undefined : parseInt(v, 10));
