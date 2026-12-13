/**
 * docx 渲染分片：styles（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { esc } from './xml.js';
import { pPrXml, rPrXml } from './ooxml.js';
import { appendStyles } from './package.js';

const DEFAULT_BULLETS = ['•', '◦', '▪'];
export const LIST_INDENT = 420;

export function resolveHeadingStyleId(ctx, depth) {
  const role = `h${Math.min(depth, 6)}`;
  const explicit = ctx.profile.styles[role]?.styleId;
  if (explicit && ctx.styleMap.has(explicit)) return explicit;
  const wanted = [`heading ${depth}`, `标题 ${depth}`, `Heading${depth}`, `H${depth}`];
  for (const [, s] of ctx.styleMap) {
    if (wanted.includes(s.name) && s.type === 'paragraph') return s.styleId;
  }
  const byOutline = [...ctx.styleMap.values()].find((s) => s.type === 'paragraph' && s.outlineLvl === depth - 1);
  return byOutline?.styleId ?? null;
}

// ---------------------------------------------------------------- 自定义样式（样式即标记）
/**
 * 用自定义 styleId 承载「MD 里存在但 Word 里没有等价物」的语义，
 * 反向解析时可 100% 还原：
 *   mdwordCode_<lang>  → 代码块及其语言
 *   mdwordCallout_<k>  → 提示块种类
 *   mdwordHr           → 分隔线
 *   mdwordCaption      → 图/表题注
 */
export function prepareCustomStyles(ctx) {
  const { profile } = ctx;
  const defs = [];
  const roleStyle = (role) => profile.styles[role] ?? profile.styles.body;
  const mk = (styleId, role, name) => {
    const s = roleStyle(role);
    return {
      styleId,
      name,
      pPr: pPrXml(s.para, {}),
      rPr: rPrXml(s.font, {}),
    };
  };
  defs.push(mk('mdwordHr', 'hrStyle', 'mdword HR'));
  defs.push(mk('mdwordCaption', 'caption', 'mdword Caption'));
  defs.push(mk('mdwordQuote', 'quote', 'mdword Quote'));
  const codeBase = roleStyle('code');
  // 基样式：所有代码块共用外观
  defs.push({
    styleId: 'mdwordCode',
    name: 'mdword Code',
    pPr: pPrXml(codeBase.para, {}),
    rPr: rPrXml(codeBase.font, {}),
  });
  for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
    defs.push(mk(`mdwordCallout_${kind}`, 'quote', `mdword Callout ${kind}`));
  }
  const added = appendStyles(ctx.pkg, defs);
  return added;
}

export function ensureCodeStyle(ctx, lang, inQuote = false) {
  const base = `mdwordCode_${sanitizeStyleId(lang || 'text')}`;
  const id = inQuote ? `mdwordQuote_${base}` : base;
  if (ctx.customStyles.has(id)) return id;
  appendStyles(ctx.pkg, [{ styleId: id, name: `mdword Code ${lang || 'text'}${inQuote ? ' (quote)' : ''}`, basedOn: inQuote ? 'mdwordCode' : 'mdwordCode', pPr: '', rPr: '' }]);
  ctx.customStyles.add(id);
  return id;
}

/**
 * 生成「封面/目录/引用内嵌块」等专用标记样式：
 * 反向解析时据此还原容器语义（否则引号里的列表/代码会掉到引用外面）。
 */
export function ensureMarkerStyle(ctx, id, role, opts = {}) {
  if (ctx.customStyles.has(id)) return id;
  const s = ctx.profile.styles[role] ?? ctx.profile.styles.body;
  appendStyles(ctx.pkg, [
    {
      styleId: id,
      name: `mdword ${id}`,
      ...(opts.basedOn ? { basedOn: opts.basedOn } : {}),
      pPr: opts.empty || opts.basedOn ? '' : pPrXml(s.para, {}),
      rPr: opts.empty || opts.basedOn ? '' : rPrXml(s.font, {}),
    },
  ]);
  ctx.customStyles.add(id);
  return id;
}

export const sanitizeStyleId = (s) => String(s).replace(/[^\w\-]/g, '_');

// ---------------------------------------------------------------- 编号
export function createNumbering(pkg, warn) {
  pkg.ensureNumberingPart();
  let xml = pkg.numberingXml;
  let maxAbs = -1;
  let maxNum = 0;
  for (const m of xml.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)"/g)) maxAbs = Math.max(maxAbs, +m[1]);
  for (const m of xml.matchAll(/<w:num [^>]*w:numId="(\d+)"/g)) maxNum = Math.max(maxNum, +m[1]);

  const pushAbstract = (frag) => {
    maxAbs += 1;
    const withId = frag.replace('__ABSID__', String(maxAbs));
    // abstractNum 必须排在所有 w:num 之前（XSD 顺序）
    const firstNum = xml.search(/<w:num [^>]*w:numId=/);
    if (firstNum > 0) xml = xml.slice(0, firstNum) + withId + xml.slice(firstNum);
    else xml = xml.replace('</w:numbering>', `${withId}</w:numbering>`);
    return maxAbs;
  };

  const bulletAbsId = pushAbstract(abstractNumXml('bullet', DEFAULT_BULLETS));
  const decimalAbsId = pushAbstract(abstractNumXml('decimal'));

  const api = {
    newList({ ordered, start = 1 }) {
      maxNum += 1;
      const numId = maxNum;
      const absId = ordered ? decimalAbsId : bulletAbsId;
      // 每个有序列表都显式 startOverride，否则 Word 会把“同一个 abstractNum 的
      // 多个 numId”当成同一条连续编号，导致第二段列表从 77、78 这种数字接着排。
      // 无序列表不需要 startOverride。
      const lvlOverride = ordered
        ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride>`
        : '';
      const frag = `<w:num w:numId="${numId}"><w:abstractNumId w:val="${absId}"/>${lvlOverride}</w:num>`;
      xml = xml.replace('</w:numbering>', `${frag}</w:numbering>`);
      return numId;
    },
    flush() {
      pkg.numberingXml = xml;
      pkg.setPart('word/numbering.xml', xml);
    },
  };
  return api;
}

export function abstractNumXml(kind, bullets = []) {
  const levels = [];
  for (let lvl = 0; lvl < 9; lvl++) {
    const left = (lvl + 1) * LIST_INDENT;
    const ind = `<w:pPr><w:ind w:left="${left}" w:hanging="${LIST_INDENT}"/></w:pPr>`;
    const text = kind === 'bullet' ? bullets[lvl % bullets.length] : `%${lvl + 1}.`;
    const fmt = kind === 'bullet' ? 'bullet' : 'decimal';
    levels.push(
      `<w:lvl w:ilvl="${lvl}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${esc(text)}"/>` +
        `<w:lvlJc w:val="left"/>${ind}</w:lvl>`
    );
  }
  return (
    `<w:abstractNum w:abstractNumId="__ABSID__"><w:multiLevelType w:val="hybridMultilevel"/>` +
    levels.join('') +
    `</w:abstractNum>`
  );
}
