/**
 * docx 模板 → 配置档（learn）
 * 两种来源都支持：
 *   A. 模板真的有样式（pStyle + outlineLvl）→ 直接绑定 styleId + inheritStyle
 *   B. 中文文档常见的「样式缺失、全靠直接格式」→ 按指纹聚类 + 字号排序推断角色
 * 永远输出 review 清单：每项带 confidence 与证据，人确认后再用。
 */
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import YAML from 'yaml';
import { assertDocxBuffer, decodeXml, parseStyles } from '../docx/package.js';
import { loadProfile } from './load.js';
import { toTwip } from '../../../application/core/units.js';

const P_RE = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g;

export async function learnProfile({ docxPath, buffer, name }) {
  const buf = buffer ?? readFileSync(docxPath);
  try {
    assertDocxBuffer(buf);
  } catch (e) {
    throw new Error(`learn 需要 .docx：${e.message}`);
  }
  const zip = await JSZip.loadAsync(buf);
  const docXml = (await zip.file('word/document.xml').async('string')) ?? '';
  const stylesXml = (zip.file('word/styles.xml') && (await zip.file('word/styles.xml').async('string'))) || '';
  const numberingXml = (zip.file('word/numbering.xml') && (await zip.file('word/numbering.xml').async('string'))) || '';
  const styleMap = parseStyles(stylesXml);
  const defaults = parseDocDefaults(stylesXml);
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(docXml)?.[1] ?? docXml;

  const records = collectRecords(body, defaults);
  const review = [];

  // ---------- 1. 样式层：谁的 outlineLvl / 名称像标题 ----------
  const headingByStyle = new Map();
  for (const [id, s] of styleMap) {
    if (s.type !== 'paragraph') continue;
    const m = /^heading\s*(\d)$/i.exec(s.name) ?? /^标题\s*(\d)$/.exec(s.name);
    if (m) headingByStyle.set(+m[1], id);
    else if (s.outlineLvl !== undefined && s.outlineLvl >= 0 && s.outlineLvl < 6 && !headingByStyle.has(s.outlineLvl + 1)) {
      headingByStyle.set(s.outlineLvl + 1, id);
    }
  }

  // ---------- 2. 指纹聚类 ----------
  const clusters = new Map();
  for (const r of records) {
    const key = sigKey(r);
    const c = clusters.get(key) ?? { key, count: 0, sample: r, styleIds: new Map() };
    c.count++;
    if (r.styleId) c.styleIds.set(r.styleId, (c.styleIds.get(r.styleId) ?? 0) + 1);
    if (textLen(r) > textLen(c.sample)) c.sample = r;
    clusters.set(key, c);
  }
  const list = [...clusters.values()].sort((a, b) => b.count - a.count);
  // 正文簇：排除表格内、列表、等宽、带 outlineLvl 的段落——否则"表格里最常见的字号"会被误当正文
  const bodyCluster =
    list.find((c) => !c.sample.inTable && !c.sample.numPr && c.sample.outlineLvl === undefined && !c.sample.mono) ??
    list.find((c) => !c.sample.numPr && c.sample.outlineLvl === undefined && !c.sample.mono) ??
    list[0];

  // ---------- 3. 角色判定 ----------
  const styles = {};
  const map = {};
  const styleRole = {};

  const push = (role, entry, confidence, evidence, suggestion) => {
    styles[role] = entry;
    review.push({ path: `styles.${role}`, role, confidence, evidence, suggestion });
  };

  // 正文
  if (bodyCluster) {
    push('body', styleFromRecord(bodyCluster.sample, { cluster: bodyCluster }), bodyCluster.styleIds.size ? 0.95 : 0.8,
      `出现 ${bodyCluster.count} 次的段落指纹（字号 ${bodyCluster.sample.size ?? '继承'}${bodyCluster.sample.bold ? ' 加粗' : ''}）`);
  }

  // 列表与表格的字号分别按各自段落推断，避免"正文 12pt 但列表 10.5pt"的割裂
  const listSize = dominantSize(records.filter((r) => r.numPr?.numId));
  if (listSize && (!bodyCluster || listSize.size !== bodyCluster.sample.size)) {
    styles.list = { font: { size: `${listSize.size / 2}pt` } };
    review.push({ path: 'styles.list', role: 'list', confidence: 0.7, evidence: `模板里带编号段落的常用字号 ${listSize.size / 2}pt（${listSize.count} 段）` });
  }
  const tableSize = dominantSize(records.filter((r) => r.inTable));
  if (tableSize) {
    styles.table = {
      ...(styles.table ?? {}),
      font: { size: `${tableSize.size / 2}pt` },
    };
    review.push({ path: 'styles.table.font', role: 'table', confidence: 0.7, evidence: `模板表格内常用字号 ${tableSize.size / 2}pt（${tableSize.count} 段）` });
  }

  // 标题：优先样式，其次字号排序
  const headingRoles = [];
  for (let d = 1; d <= 6; d++) {
    const styleId = headingByStyle.get(d);
    if (styleId) {
      headingRoles.push(d);
      const s = styleMap.get(styleId);
      const rec = records.find((r) => r.styleId === styleId);
      push(`h${d}`, styleFromRecord(rec ?? s, { styleId, inheritStyle: true }), 0.95, `模板样式 ${styleId}（name=${s.name}, outlineLvl=${s.outlineLvl}）`);
      map[`heading${d}`] = { role: `h${d}` };
      styleRole[s.name] = `heading${d}`;
      styleRole[styleId] = `heading${d}`;
    }
  }
  if (headingRoles.length < 6) {
    const bodySize = bodyCluster?.sample.size ?? 21;
    const usedSizes = new Set(headingRoles.map((d) => styleMap.get(headingByStyle.get(d))?.size).filter(Boolean));
    const pick = (strict) => {
      const map2 = new Map();
      for (const c of list) {
        const s = c.sample.size;
        if (!s || s <= bodySize) continue;
        if (c.sample.numPr) continue;
        if (usedSizes.has(s)) continue;
        if (textLen(c) > 80) continue; // 标题一般不长
        if (strict) {
          // 封面/署名类文字通常是「居中 + 只出现一次」，先排除，避免把封面标题判成 h1
          if (c.sample.align === 'center') continue;
          if (c.count < 2) continue;
        }
        if (!map2.has(s)) map2.set(s, c);
      }
      return map2;
    };
    let sizeClusters = pick(true);
    if (!sizeClusters.size) sizeClusters = pick(false);
    const sizes = [...sizeClusters.keys()].sort((a, b) => b - a);
    let depth = 1;
    for (const size of sizes) {
      while (headingRoles.includes(depth)) depth++;
      if (depth > 6) break;
      const c = sizeClusters.get(size);
      push(`h${depth}`, styleFromRecord(c.sample, { cluster: c }), 0.6,
        `无对应标题样式，按字号推断：${size / 2}pt（${c.count} 段，如「${String(c.sample.text ?? '').slice(0, 20)}」）`,
        '建议在 Word 中把标题套用「标题 1..N」样式后重新 learn');
      map[`heading${depth}`] = { role: `h${depth}` };
      headingRoles.push(depth);
      depth++;
    }
  }

  // 代码：等宽字体
  const codeCluster = list.find((c) => c.sample.mono && !c.sample.numPr);
  if (codeCluster) {
    push('code', styleFromRecord(codeCluster.sample, { cluster: codeCluster }), 0.65, `等宽字体 ${codeCluster.sample.ascii}，${codeCluster.count} 段`);
    map.codeBlock = { role: 'code' };
  } else {
    review.push({ path: 'styles.code', role: 'code', confidence: 0, evidence: '未发现等宽字体段落', suggestion: '可手工指定代码块样式，或忽略' });
  }

  // 引用：左边框或左缩进且非列表
  const quoteCluster = list.find((c) => c.sample.borderLeft && !c.sample.numPr);
  if (quoteCluster) {
    push('quote', styleFromRecord(quoteCluster.sample, { cluster: quoteCluster }), 0.6, '带左边框的段落');
    map.blockquote = { role: 'quote' };
  }

  // 列表
  const hasNumbering = records.some((r) => r.numPr?.numId);
  if (hasNumbering) {
    const bullet = firstBulletChars(numberingXml);
    map.list = { role: 'list' };
    review.push({ path: 'fromWord.list', role: 'list', confidence: 0.9, evidence: `检测到编号列表定义，项目符号 ${bullet.join(' ')}` });
  }

  // 表格
  const tblXml = /<w:tbl\b[\s\S]*?<\/w:tbl>/.exec(body)?.[0];
  if (tblXml) {
    const borders = parseTblBorders(tblXml);
    const headShd = /<w:tr\b[\s\S]*?<w:shd [^>]*w:fill="([0-9A-Fa-f]{6})"/.exec(tblXml)?.[1];
    // 与上面推断出的字号合并，不要整体覆盖
    styles.table = { ...(styles.table ?? {}), borders, cellMargin: '0.1cm' };
    review.push({ path: 'styles.table.borders', role: 'table', confidence: 0.7, evidence: '取自模板中第一张表的边框设置' });
    if (headShd) styles.tableHead = { shading: headShd.toUpperCase() };
  }

  // 页面
  const page = parsePage(docXml);

  // 主题字体
  const themeFonts = parseThemeFonts(stylesXml);

  const partial = {
    version: 1,
    name: name ?? 'learned',
    template: docxPath ?? null,
    page,
    theme: { fonts: themeFonts },
    styles,
    map,
    fromWord: { styleRole, fingerprintFallback: true },
  };

  const base = loadProfile(null).raw;
  const merged = mergeDeep(base, partial);
  return {
    profile: merged,
    yaml: renderProfileYaml(merged, review, { source: docxPath ? docxPath.split(/[\\/]/).pop() : (name ?? '内存中的 docx') }),
    review: sortReview(review),
  };
}

/**
 * 产出「一个文件搞定双向互转」的配置档：
 *   · 头部注释说明来源与待确认项数量
 *   · 正文是完整 profile（md2docx 用 styles/map/cover/…；docx2md 用 fromWord）
 *   · 末尾 review: 段保存人工确认清单（loadProfile 会忽略它）
 */
function renderProfileYaml(profile, review, meta = {}) {
  const sorted = sortReview(review);
  const low = sorted.filter((r) => r.confidence < 0.7);
  const doc = stripUndefined({ ...profile, ...(sorted.length ? { review: sorted } : {}) });
  const header = [
    `# mdbook 配置档 —— 反解自「${meta.source ?? '未知' }」`,
    '# 同一个文件驱动两个方向：',
    '#   md → docx ：styles / map / cover / toc / headerFooter / replace / attach / crop',
    '#   docx → md ：fromWord（样式名→元素的反查表 + 指纹推断开关）',
    low.length
      ? `# ⚠ ${low.length} 项判定置信度 < 0.7，需要你确认；明细见文件末尾 review: 段（不影响使用，可整段删除）`
      : '# 全部判定均为高置信度（review: 段可整段删除）',
  ].join('\n');
  return `${header}\n\n${YAML.stringify(doc, { lineWidth: 120 })}`;
}

// ---------------------------------------------------------------- 记录提取
function collectRecords(body, defaults = {}) {
  const out = [];
  const tableRanges = [...body.matchAll(/<w:tbl\b[\s\S]*?<\/w:tbl>/g)].map((m) => [m.index, m.index + m[0].length]);
  const inTable = (i) => tableRanges.some(([s, e]) => i >= s && i < e);
  let m;
  P_RE.lastIndex = 0;
  while ((m = P_RE.exec(body))) {
    const xml = m[0];
    const text = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((x) => decodeXml(x[1])).join('');
    const rec = fingerprint(xml, defaults);
    rec.text = text;
    rec.inTable = inTable(m.index);
    out.push(rec);
  }
  return out;
}

/** 某一批段落里出现最多的字号（half-point），用来分别推断正文/列表/表格的字号 */
function dominantSize(records) {
  const hist = new Map();
  for (const r of records) {
    if (!r.size) continue;
    hist.set(r.size, (hist.get(r.size) ?? 0) + 1);
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? { size: top[0], count: top[1] } : null;
}

/** docDefaults 里的默认字体/字号：模板常把正文格式放在这里，段落本身不写
 *  注意优先级：Normal 样式 > docDefaults（Word 里 Normal 就是在 docDefaults 之上做的覆盖）。
 *  很多模板的 docDefaults 是 Office 默认残留（Cambria + MS Mincho 日文），
 *  照抄它会让中文正文落到日文字体上，所以 Normal 有值时以 Normal 为准。 */
function parseDocDefaults(stylesXml) {
  const block = /<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/.exec(stylesXml)?.[1] ?? '';
  const normal = /<w:style [^>]*w:styleId="(?:Normal|1)"[^>]*>([\s\S]*?)<\/w:style>/.exec(stylesXml)?.[1] ?? '';
  const pick = (re) => re.exec(normal)?.[1] ?? re.exec(block)?.[1];
  return {
    size: intOrUndef(pick(/<w:sz w:val="(\d+)"/)),
    ascii: pick(/<w:rFonts[^>]*w:ascii="([^"]+)"/),
    eastAsia: pick(/<w:rFonts[^>]*w:eastAsia="([^"]+)"/),
  };
}

function fingerprint(xml, defaults = {}) {
  const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(xml)?.[1] ?? '';
  const firstRun = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/.exec(xml)?.[1] ?? '';
  const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(firstRun)?.[1] ?? '';
  const ascii = /<w:rFonts[^>]*w:ascii="([^"]+)"/.exec(rPr)?.[1] ?? defaults.ascii;
  const eastAsia = /<w:rFonts[^>]*w:eastAsia="([^"]+)"/.exec(rPr)?.[1] ?? defaults.eastAsia;
  const size = intOrUndef(/<w:sz w:val="(\d+)"/.exec(rPr)?.[1]) ?? defaults.size;
  const bold = /<w:b\/>|<w:b w:val="(1|true|on)"/.test(rPr);
  const italic = /<w:i\/>|<w:i w:val="(1|true|on)"/.test(rPr);
  const align = /<w:jc w:val="([^"]+)"/.exec(pPr)?.[1];
  const indLeft = intOrUndef(/<w:ind [^>]*w:(?:left|start)="(\d+)"/.exec(pPr)?.[1]);
  const indFirstLine = intOrUndef(/<w:ind [^>]*w:firstLine="(\d+)"/.exec(pPr)?.[1]);
  const indFirstLineChars = intOrUndef(/<w:ind [^>]*w:firstLineChars="(\d+)"/.exec(pPr)?.[1]);
  const spaceBefore = intOrUndef(/<w:spacing [^>]*w:before="(\d+)"/.exec(pPr)?.[1]);
  const spaceAfter = intOrUndef(/<w:spacing [^>]*w:after="(\d+)"/.exec(pPr)?.[1]);
  const line = intOrUndef(/<w:spacing [^>]*w:line="(\d+)"/.exec(pPr)?.[1]);
  const lineRule = /<w:spacing [^>]*w:lineRule="([^"]+)"/.exec(pPr)?.[1];
  const outlineLvl = intOrUndef(/<w:outlineLvl w:val="(-?\d+)"/.exec(pPr)?.[1]);
  const styleId = /<w:pStyle w:val="([^"]+)"/.exec(pPr)?.[1];
  const numPrM = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pPr)?.[1];
  const numPr = numPrM
    ? { ilvl: intOrUndef(/<w:ilvl w:val="(\d+)"/.exec(numPrM)?.[1]) ?? 0, numId: intOrUndef(/<w:numId w:val="(\d+)"/.exec(numPrM)?.[1]) }
    : null;
  const borderLeft = /<w:pBdr>[\s\S]*?<w:left [^>]*w:val="(?!nil)([^"]+)"/.test(pPr);
  const shading = /<w:pBdr>[\s\S]*?<\/w:pBdr>/.test(pPr) && /<w:shd [^>]*w:fill="([0-9A-Fa-f]{6})"/.exec(pPr)?.[1];
  return {
    styleId, ascii, eastAsia, size, bold, italic, align, indLeft, indFirstLine, indFirstLineChars,
    spaceBefore, spaceAfter, line, lineRule, outlineLvl, numPr, borderLeft, shading: shading || undefined,
    mono: ascii ? /consolas|courier|monaco|menlo|mono/i.test(ascii) : false,
  };
}

const textLen = (r) => (r.text ?? '').length;
const intOrUndef = (v) => (v === undefined ? undefined : parseInt(v, 10));

function sigKey(r) {
  return [
    r.size, r.bold, r.italic, r.ascii, r.eastAsia, r.align, r.indLeft, r.indFirstLine, r.indFirstLineChars,
    r.spaceBefore, r.spaceAfter, r.line, r.lineRule, r.borderLeft, r.shading, r.numPr ? 'num' : '', r.mono ? 'mono' : '',
    r.outlineLvl,
  ].join('|');
}

// ---------------------------------------------------------------- 输出样式
function styleFromRecord(rec, { styleId, inheritStyle, cluster } = {}) {
  const out = {};
  if (styleId) out.styleId = styleId;
  if (inheritStyle) out.inheritStyle = true;
  const font = {};
  if (rec.size) font.size = `${rec.size / 2}pt`;
  if (rec.bold) font.bold = true;
  if (rec.italic) font.italic = true;
  if (rec.ascii) font.ascii = rec.ascii;
  if (rec.eastAsia) font.eastAsia = rec.eastAsia;
  if (Object.keys(font).length) out.font = font;
  const para = {};
  if (rec.align) para.align = rec.align;
  if (rec.line) para.line = rec.line / 240;
  if (rec.spaceBefore !== undefined) para.spaceBefore = `${rec.spaceBefore}twip`;
  if (rec.spaceAfter !== undefined) para.spaceAfter = `${rec.spaceAfter}twip`;
  if (rec.indFirstLineChars) para.firstLineChars = rec.indFirstLineChars / 100;
  else if (rec.indFirstLine) para.firstLine = `${rec.indFirstLine}twip`;
  if (rec.indLeft) para.left = `${rec.indLeft}twip`;
  if (rec.outlineLvl !== undefined) para.outlineLvl = rec.outlineLvl;
  if (Object.keys(para).length) out.para = para;
  return out;
}

function firstBulletChars(numberingXml) {
  const out = new Set();
  for (const m of numberingXml.matchAll(/<w:numFmt w:val="bullet"\/>\s*<w:lvlText w:val="([^"]*)"/g)) out.add(m[1]);
  return out.size ? [...out].slice(0, 3) : ['•', '◦', '▪'];
}

function parseTblBorders(tblXml) {
  const tblPr = /<w:tblPr>([\s\S]*?)<\/w:tblPr>/.exec(tblXml)?.[1] ?? '';
  const b = /<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/.exec(tblPr)?.[1];
  if (!b) return undefined;
  const top = /<w:top [^>]*w:sz="(\d+)"[^>]*w:color="([^"]+)"/.exec(b);
  return top ? { style: 'single', size: +top[1], color: top[2] === 'auto' ? '000000' : top[2].toUpperCase() } : undefined;
}

function parsePage(docXml) {
  const sect = [...docXml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].pop()?.[0] ?? '';
  const pgSz = /<w:pgSz[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"/.exec(sect);
  const pgMar = /<w:pgMar[^>]*w:top="(\d+)"[^>]*w:right="(\d+)"[^>]*w:bottom="(\d+)"[^>]*w:left="(\d+)"/.exec(sect);
  if (!pgSz || !pgMar) return undefined;
  const w = +pgSz[1];
  const h = +pgSz[2];
  const landscape = w > h;
  return {
    size: { w: `${w}twip`, h: `${h}twip` },
    orientation: landscape ? 'landscape' : 'portrait',
    margins: {
      top: `${pgMar[1]}twip`,
      right: `${pgMar[2]}twip`,
      bottom: `${pgMar[3]}twip`,
      left: `${pgMar[4]}twip`,
    },
  };
}

function parseThemeFonts(stylesXml) {
  const ascii = /<w:rFonts[^>]*w:ascii="([^"]+)"/.exec(stylesXml)?.[1];
  const eastAsia = /<w:rFonts[^>]*w:eastAsia="([^"]+)"/.exec(stylesXml)?.[1];
  const out = {};
  if (ascii) out.ascii = ascii;
  if (eastAsia) out.eastAsia = eastAsia;
  return out;
}

// ---------------------------------------------------------------- 工具
function sortReview(review) {
  const order = { body: 0, h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
  return review.sort((a, b) => (order[a.role] ?? 99) - (order[b.role] ?? 99) || a.path.localeCompare(b.path));
}

function mergeDeep(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object' ? mergeDeep(base[k], v) : v;
  }
  return out;
}

function stripUndefined(obj) {
  if (Array.isArray(obj)) return obj.map(stripUndefined);
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = stripUndefined(v);
  }
  return out;
}
