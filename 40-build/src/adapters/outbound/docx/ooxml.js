/**
 * OOXML 片段序列化。
 * 铁律：w:pPr / w:rPr 等容器元素的**子元素顺序**受 XSD 约束，顺序错 Word 会拒绝打开，
 * 因此一律走 orderedEl(固定字段表)，绝不按对象键序拼接。
 */
import { el, esc, orderedEl } from './xml.js';

export const PPR_ORDER = [
  'pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr',
  'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap',
  'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd',
  'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
  'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr',
  'sectPr', 'pPrChange',
];

export const RPR_ORDER = [
  'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline',
  'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing',
  'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText',
  'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath',
];

const BORDER_SIDES = ['top', 'left', 'bottom', 'right', 'between', 'bar'];
const TABLE_BORDER_KEYS = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];

/** 归一化 font → w:rPr 片段 */
export function rPrXml(font = {}, extra = {}) {
  const f = { ...font, ...extra };
  const o = {};
  if (f.rStyle) o.rStyle = el('w:rStyle', { 'w:val': f.rStyle });
  const rFonts = {};
  if (f.ascii) rFonts['w:ascii'] = f.ascii;
  if (f.hAnsi ?? f.ascii) rFonts['w:hAnsi'] = f.hAnsi ?? f.ascii;
  if (f.eastAsia) {
    rFonts['w:eastAsia'] = f.eastAsia;
    rFonts['w:hint'] = 'eastAsia';
  }
  if (f.cs ?? f.ascii) rFonts['w:cs'] = f.cs ?? f.ascii;
  if (Object.keys(rFonts).length) o.rFonts = el('w:rFonts', rFonts);
  if (f.bold !== undefined) o.b = el('w:b', { 'w:val': f.bold ? undefined : 'false' });
  if (f.bold !== undefined) o.bCs = el('w:bCs', { 'w:val': f.bold ? undefined : 'false' });
  if (f.italic !== undefined) o.i = el('w:i', { 'w:val': f.italic ? undefined : 'false' });
  if (f.italic !== undefined) o.iCs = el('w:iCs', { 'w:val': f.italic ? undefined : 'false' });
  if (f.strike) o.strike = el('w:strike');
  if (f.vanish) o.vanish = el('w:vanish');
  if (f.snapToGrid === false) o.snapToGrid = el('w:snapToGrid', { 'w:val': '0' });
  if (f.color) o.color = el('w:color', { 'w:val': f.color });
  if (f.spacing !== undefined) o.spacing = el('w:spacing', { 'w:val': f.spacing });
  if (f.kerning !== undefined) o.kern = el('w:kern', { 'w:val': f.kerning });
  if (f.scale !== undefined) o.w = el('w:w', { 'w:val': f.scale });
  if (f.size !== undefined) o.sz = el('w:sz', { 'w:val': f.size });
  if (f.size !== undefined) o.szCs = el('w:szCs', { 'w:val': f.size });
  if (f.highlight) o.highlight = el('w:highlight', { 'w:val': f.highlight });
  if (f.underline) o.u = el('w:u', { 'w:val': f.underline === true ? 'single' : f.underline });
  if (f.shading) o.shd = el('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': f.shading });
  if (f.vertAlign) o.vertAlign = el('w:vertAlign', { 'w:val': f.vertAlign });
  if (f.lang) o.lang = el('w:lang', f.lang);
  return orderedEl('w:rPr', RPR_ORDER, o);
}

function bordersXml(tag, borders, keys) {
  const parts = [];
  for (const side of keys) {
    const b = borders[side];
    if (!b) {
      parts.push(el(`w:${side}`, { 'w:val': 'nil' }));
      continue;
    }
    parts.push(
      el(`w:${side}`, {
        'w:val': b.style,
        'w:sz': b.size,
        'w:space': b.space ?? 0,
        'w:color': b.color,
      })
    );
  }
  return el(tag, null, parts);
}

/** 归一化 para → w:pPr 片段 */
export function pPrXml(para = {}, extra = {}) {
  const p = { ...para, ...extra };
  const o = {};
  if (p.pStyle) o.pStyle = el('w:pStyle', { 'w:val': p.pStyle });
  if (p.keepNext) o.keepNext = el('w:keepNext');
  if (p.keepLines) o.keepLines = el('w:keepLines');
  if (p.pageBreakBefore) o.pageBreakBefore = el('w:pageBreakBefore');
  if (p.widowControl !== undefined) o.widowControl = el('w:widowControl', { 'w:val': p.widowControl ? '1' : '0' });
  if (p.numPr) {
    o.numPr = el('w:numPr', null, [
      p.numPr.ilvl !== undefined ? el('w:ilvl', { 'w:val': p.numPr.ilvl }) : '',
      p.numPr.numId !== undefined ? el('w:numId', { 'w:val': p.numPr.numId }) : '',
    ]);
  }
  if (p.borders) o.pBdr = bordersXml('w:pBdr', p.borders, BORDER_SIDES);
  if (p.shading) o.shd = el('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': p.shading });
  if (p.tabs?.length) {
    o.tabs = el(
      'w:tabs',
      null,
      p.tabs.map((t) => el('w:tab', { 'w:val': t.val ?? 'left', 'w:pos': t.pos, 'w:leader': t.leader }))
    );
  }
  if (p.snapToGrid === false) o.snapToGrid = el('w:snapToGrid', { 'w:val': '0' });
  if (p.line !== undefined || p.spaceBefore !== undefined || p.spaceAfter !== undefined) {
    o.spacing = el('w:spacing', {
      'w:before': p.spaceBefore ?? 0,
      'w:beforeLines': p.beforeLines,
      'w:after': p.spaceAfter ?? 0,
      'w:afterLines': p.afterLines,
      'w:line': p.line,
      'w:lineRule': p.line !== undefined ? p.lineRule ?? 'auto' : undefined,
    });
  }
  if (
    p.firstLine !== undefined || p.firstLineChars !== undefined || p.left !== undefined ||
    p.right !== undefined || p.hanging !== undefined || p.hangingChars !== undefined || p.leftChars !== undefined
  ) {
    // 首行缩进按「字符」表达时，补一个 twip 兜底值（Word 自身两者都写）
    let firstLine = p.firstLine;
    if (firstLine === undefined && p.firstLineChars && p.fontSize) {
      firstLine = Math.round((p.firstLineChars / 100) * (p.fontSize / 2) * 20);
    }
    o.ind = el('w:ind', {
      'w:left': p.left,
      'w:leftChars': p.leftChars,
      'w:right': p.right,
      'w:hanging': p.hanging,
      'w:hangingChars': p.hangingChars,
      'w:firstLine': firstLine,
      'w:firstLineChars': p.firstLineChars,
    });
  }
  if (p.contextualSpacing) o.contextualSpacing = el('w:contextualSpacing');
  if (p.align) o.jc = el('w:jc', { 'w:val': p.align });
  if (p.outlineLvl !== undefined) o.outlineLvl = el('w:outlineLvl', { 'w:val': p.outlineLvl });
  if (p.rPr) o.rPr = p.rPr;
  if (p.sectPr) o.sectPr = p.sectPr;
  return orderedEl('w:pPr', PPR_ORDER, o);
}

/** 文本 run：空白边界加 xml:space="preserve" */
export function textRunXml(text, font, extra = {}) {
  if (text === '' ) return '';
  const needsPreserve = /^\s|\s$|\s{2,}/.test(text) || text.includes('\t');
  const parts = [];
  if (text.includes('\t')) {
    const segs = text.split('\t');
    segs.forEach((s, i) => {
      if (i > 0) parts.push(el('w:tab'));
      if (s) parts.push(el('w:t', needsPreserve ? { 'xml:space': 'preserve' } : undefined, esc(s)));
    });
  } else {
    parts.push(el('w:t', needsPreserve ? { 'xml:space': 'preserve' } : undefined, esc(text)));
  }
  return `<w:r>${rPrXml(font, extra)}${parts.join('')}</w:r>`;
}

/** <w:br/> */
export function brXml(font) {
  return `<w:r>${rPrXml(font)}<w:br/></w:r>`;
}

/** 空段落 / 带样式的段落 */
export function paraXml(innerXml, para = {}, font = {}) {
  const pPr = pPrXml({ ...para, fontSize: font?.size }, { rPr: rPrXml(font) });
  return `<w:p>${pPr}${innerXml}</w:p>`;
}

/** 域代码：<w:fldSimple> 太受限，用 fldChar 三段式（PAGE/NUMPAGES/TOC 都用它） */
export function fieldXml(instr, font, placeholder = '') {
  return (
    `<w:r>${rPrXml(font)}<w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>` +
    `<w:r>${rPrXml(font)}<w:instrText xml:space="preserve">${esc(instr)}</w:instrText></w:r>` +
    `<w:r>${rPrXml(font)}<w:fldChar w:fldCharType="separate"/></w:r>` +
    (placeholder ? textRunXml(placeholder, font) : `<w:r>${rPrXml(font)}<w:t/></w:r>`) +
    `<w:r>${rPrXml(font)}<w:fldChar w:fldCharType="end"/></w:r>`
  );
}

export function hyperlinkXml(relId, innerXml, tooltip) {
  return `<w:hyperlink r:id="${relId}"${tooltip ? ` w:tooltip="${esc(tooltip).slice(0, 200)}"` : ''} w:history="1">${innerXml}</w:hyperlink>`;
}

/** 内嵌图片（wp:inline） */
export function drawingXml({ relId, docPrId, cx, cy, name, descr }) {
  const extent = { cx, cy };
  return (
    `<w:r><w:drawing xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"` +
    ` xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"` +
    ` xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"` +
    ` xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"` +
    ` xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${extent.cx}" cy="${extent.cy}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="${docPrId}" name="${esc(name)}" descr="${esc(descr ?? '')}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${esc(name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${extent.cx}" cy="${extent.cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>` +
    `</wp:inline></w:drawing></w:r>`
  );
}

/** 表格 */
export function tableXml({ rowsXml, colWidths, borders, cellMargin, layout = 'fixed' }) {
  const tblPr = orderedEl('w:tblPr', ['tblStyle', 'tblpPr', 'tblW', 'jc', 'tblInd', 'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook'], {
    tblW: el('w:tblW', { 'w:w': '5000', 'w:type': 'pct' }),
    jc: el('w:jc', { 'w:val': 'center' }),
    tblBorders: borders ? bordersXml('w:tblBorders', borders, TABLE_BORDER_KEYS) : '',
    tblLayout: el('w:tblLayout', { 'w:type': layout }),
    tblCellMar: cellMargin
      ? el('w:tblCellMar', null, [
          el('w:top', { 'w:w': cellMargin, 'w:type': 'dxa' }),
          el('w:left', { 'w:w': Math.round(cellMargin * 1.5), 'w:type': 'dxa' }),
          el('w:bottom', { 'w:w': cellMargin, 'w:type': 'dxa' }),
          el('w:right', { 'w:w': Math.round(cellMargin * 1.5), 'w:type': 'dxa' }),
        ])
      : '',
    tblLook: el('w:tblLook', { 'w:val': '04A0', 'w:firstRow': '1', 'w:lastRow': '0', 'w:firstColumn': '0', 'w:lastColumn': '0', 'w:noHBand': '0', 'w:noVBand': '1' }),
  });
  const grid = el('w:tblGrid', null, colWidths.map((w) => el('w:gridCol', { 'w:w': w })));
  return `<w:tbl>${tblPr}${grid}${rowsXml}</w:tbl>`;
}

export function tableRowXml(cellsXml, { isHeader = false } = {}) {
  const trPr = orderedEl('w:trPr', ['cnfStyle', 'divId', 'gridBefore', 'gridAfter', 'wBefore', 'wAfter', 'cantSplit', 'trHeight', 'tblHeader', 'tblCellSpacing', 'jc', 'hidden'], {
    cantSplit: el('w:cantSplit'),
    tblHeader: isHeader ? el('w:tblHeader') : '',
  });
  return `<w:tr>${trPr}${cellsXml.join('')}</w:tr>`;
}

export function tableCellXml(innerXml, { width, shading, align = 'both', vAlign = 'center' } = {}) {
  const tcPr = orderedEl('w:tcPr', ['cnfStyle', 'tcW', 'gridSpan', 'hMerge', 'vMerge', 'tcBorders', 'shd', 'noWrap', 'tcMar', 'textDirection', 'tcFitText', 'vAlign', 'hideMark'], {
    tcW: el('w:tcW', { 'w:w': width, 'w:type': 'dxa' }),
    shd: shading ? el('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': shading }) : '',
    vAlign: el('w:vAlign', { 'w:val': vAlign }),
  });
  return `<w:tc>${tcPr}${innerXml}</w:tc>`;
}

/** 节属性：页码格式 */
export function pgNumTypeXml({ start, format }) {
  return el('w:pgNumType', {
    'w:start': start,
    'w:fmt': format && format !== 'decimal' ? format : undefined,
  });
}
