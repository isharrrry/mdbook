/**
 * docx 渲染分片：table（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { nodeText } from '../../../application/core/mdast.js';
import { pPrXml, tableCellXml, tableRowXml, tableXml, pgNumTypeXml } from './ooxml.js';
import { styleOf, renderListItems } from './blocks.js';
import { renderInline } from './inline.js';
import { renderBlock } from './write.js';
import { insertIntoSection } from './assemble.js';

export function textWidthFromSectPr(pkg, profile) {
  const m = /<w:pgSz\b[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"/.exec(pkg.bodyXml);
  const mar = /<w:pgMar\b[^>]*w:left="(\d+)"[^>]*w:right="(\d+)"/.exec(pkg.bodyXml);
  if (m && mar) return parseInt(m[1], 10) - parseInt(mar[1], 10) - parseInt(mar[2], 10);
  return profile.textWidth();
}

// ---------------------------------------------------------------- 表格
export function renderTable(ctx, node) {
  const style = styleOf(ctx, 'table');
  const headRoleStyle = ctx.profile.styles[ctx.profile.map.table?.headRole ?? 'tableHead'] ?? style;

  const rows = node.children ?? [];
  if (!rows.length) return '';
  const nCols = Math.max(...rows.map((r) => r.children?.length ?? 0));
  // 列多/行内容长的表在竖排 A4 里会被挤成细高条：自动切一节横向页面来放，表后切回竖向
  const land = planLandscapeSection(ctx, rows, nCols);
  const total = land ? land.textWidth : ctx.textWidthTwip;
  const colWidths = computeColumnWidths(ctx, rows, nCols, total);

  const tableStyle = ctx.profile.styles.table;
  const zebra = ctx.profile.map.table?.zebra; // 隔行底色，false/空 = 关闭
  const colAlign = node.align ?? [];
  const rowsXml = rows.map((row, ri) => {
    const isHeader = ri === 0 && (ctx.profile.fromWord?.table?.headerRowByFirstRow ?? true);
    const shaded = !isHeader && zebra && ri % 2 === 0 ? zebra : undefined;
      const cells = [];
    for (let ci = 0; ci < nCols; ci++) {
      const cell = row.children?.[ci];
      const cs = isHeader ? headRoleStyle : tableStyle;
      const inner = cell
        ? renderCellParagraphs(ctx, cell, cs, colAlign[ci], isHeader, colWidths[ci])
        : `<w:p>${pPrXml({ ...(cs.inheritStyle ? {} : cs.para) }, {})}</w:p>`;
      cells.push(
        tableCellXml(inner, {
          width: colWidths[ci],
          shading: isHeader ? cs.shading ?? tableStyle.shading : shaded,
          vAlign: 'center',
        })
      );
    }
    return tableRowXml(cells, { isHeader });
  });

  const tableXmlOut = tableXml({
    rowsXml: rowsXml.join(''),
    colWidths,
    borders: tableStyle.borders,
    cellMargin: tableStyle.cellMargin ?? 57,
  });
  // 横向节：表前用竖向 sectPr 收尾前一节（顺带分页），表后用横向 sectPr 收尾本节
  return land ? land.before + tableXmlOut + land.after : tableXmlOut;
}

/**
 * 列宽按"字数权重"分配（不再均分，也不再被单个超长单元格带偏）：
 *   权重 = sqrt(该列总字数)  —— 开方压缩，个别超长单元格不会独占宽度
 *   下限 = min(该列最长单元格, 4 字) —— 短列（序号/数量/日期）锁定为自身宽度，绝不换行
 *   上限 = 正文宽度 × 45%     —— 任何一列都不至于把整张表吃掉
 * 三轮"抬下限 / 压上限 + 剩余按权重再分"，最后把舍入误差补给最宽的列。
 * 保证 Σ列宽 == 正文宽度，固定布局下不会溢出页边距。
 */
export function computeColumnWidths(ctx, rows, nCols, totalTwip) {
  if (nCols <= 0) return [];
  const st = ctx.profile.styles.table ?? {};
  const charTwip = (st.font?.size ?? 21) * 10; // 一个中文字宽 ≈ 字号（pt）→ twip
  const pad = Math.max(140, Math.round((st.cellMargin ?? 57) * 2.4)); // 单元格左右留白 + 富余

  const totals = new Array(nCols).fill(0);
  const maxes = new Array(nCols).fill(2);
  for (const r of rows) {
    for (let ci = 0; ci < nCols; ci++) {
      const len = nodeText(r.children?.[ci] ?? {}).trim().length;
      totals[ci] += len;
      if (len > maxes[ci]) maxes[ci] = len;
    }
  }

  // 权重按列数分档（实测数据驱动）：
  //   2 列 = 典型的「编号/名称 + 长描述」，内容差异极大，用线性权重，长列直接吃到饱；
  //   3 列以上 = 各列内容量往往相近，线性会让最长列把别人挤死（实测 SDD 表格行数 +41%），
  //             用 sqrt 压缩差异更均衡。
  const useLinear = nCols <= 2;
  const weights = totals.map((t) => (useLinear ? Math.max(t, 1) : Math.sqrt(Math.max(t, 1))));
  // 下限：短列锁定自身宽度（最多按 8 字 / 4 字计），绝不换行
  const floorCap = useLinear ? 8 : 4;
  const floors = maxes.map((m) => Math.min(m, floorCap) * charTwip + pad);
  // 上限不能用固定百分比：3 列时固定 45% 会把长列压死，剩下 55% 白给两个短列。
  // 改成「总宽 - 其他列的下限之和」，即长列最多吃掉别人用不上的宽度。
  const ceilingOf = (i) => Math.max(floors[i], totalTwip - floors.reduce((s, f, j) => s + (j === i ? 0 : f), 0));

  const widths = new Array(nCols).fill(0);
  const settled = new Array(nCols).fill(false);
  let remaining = totalTwip;
  let freeWeight = weights.reduce((a, b) => a + b, 0);

  for (let round = 0; round < 3 && remaining > 0; round++) {
    let changed = false;
    for (let i = 0; i < nCols; i++) {
      if (settled[i]) continue;
      const share = freeWeight > 0 ? (remaining * weights[i]) / freeWeight : remaining / nCols;
      const ceil = ceilingOf(i);
      if (share < floors[i] || share > ceil) {
        const fixed = Math.min(Math.max(share, floors[i]), ceil);
        widths[i] = Math.round(fixed);
        settled[i] = true;
        remaining -= Math.round(fixed);
        freeWeight -= weights[i];
        changed = true;
      }
    }
    if (!changed) break;
  }
  // 剩下没定的按权重分
  const restFree = widths.map((_, i) => i).filter((i) => !settled[i]);
  if (restFree.length) {
    const sw = restFree.reduce((a, i) => a + weights[i], 0);
    for (const i of restFree) widths[i] = Math.round(sw > 0 ? (remaining * weights[i]) / sw : remaining / restFree.length);
  }
  // 兜底：每列至少能放一个字，然后用最宽的列吸收差额，保证总和精确
  const minCol = charTwip + pad;
  for (let i = 0; i < nCols; i++) if (widths[i] < minCol) widths[i] = minCol;
  const diff = totalTwip - widths.reduce((a, b) => a + b, 0);
  if (diff !== 0) {
    let widest = 0;
    for (let i = 1; i < nCols; i++) if (widths[i] > widths[widest]) widest = i;
    widths[widest] = Math.max(minCol, widths[widest] + diff);
  }
  return widths;
}

/**
 * 宽表横排判据（判据来自"这张表在竖排下要摞多少行"，而不是单纯列数）：
 *   map.table.landscapeAtPages     竖排预估高度 ≥ N 页（默认 1；0 关闭）
 *   map.table.landscapeAtColumns   列数 ≥ N 强制横排（默认 0 关闭）
 * 为什么按页高：横排的代价是表格前后各一次分页（约浪费一页），
 * 只有真的"一整页都放不下"的长表才划算；列多但很矮的表竖排照样好看。
 */
export function planLandscapeSection(ctx, rows, nCols) {
  const spec = ctx.profile.map.table ?? {};
  const minPages = Number(spec.landscapeAtPages ?? 0);
  const minCols = Number(spec.landscapeAtColumns ?? 0);
  if (minPages <= 0 && minCols <= 0) return null;
  const pages = estimateTablePages(ctx, rows, nCols);
  const wanted = (minPages > 0 && pages >= minPages) || (minCols > 0 && nCols >= minCols);
  if (!wanted) return null;
  const wrap = makeLandscapeWrap(ctx);
  if (wrap) {
    ctx.landscapeTables = ctx.landscapeTables ?? [];
    ctx.landscapeTables.push({ nCols, rows: rows.length, pages });
  }
  return wrap;
}

/** 竖排下这张表大概占几页：按每列每行能放几个字折行，逐行累加行高 */
export function estimateTablePages(ctx, rows, nCols) {
  const st = ctx.profile.styles.table ?? {};
  const halfPt = st.font?.size ?? 21; // half-point
  const lineFactor = st.para?.line ? st.para.line / 240 : 1.15;
  const charTwip = halfPt * 10; // 一个中文字宽 ≈ 字号（pt）→ twip
  const colWidth = ctx.textWidthTwip / Math.max(nCols, 1);
  const charsPerLine = Math.max(4, Math.floor(colWidth / charTwip));
  const rowHeight = charTwip * lineFactor;
  let total = rowHeight; // 表头行
  for (const r of rows) {
    const lines = Math.max(1, ...(r.children ?? []).map((c) => Math.ceil(nodeText(c).trim().length / charsPerLine)));
    total += lines * rowHeight;
  }
  return total / pageBodyHeightTwip(ctx);
}

export function pageBodyHeightTwip(ctx) {
  const base = lastSectPrXml(ctx.pkg.bodyXml);
  const num = (re) => Number(re.exec(base)?.[1] ?? 0);
  const h = num(/<w:pgSz[^>]*w:h="(\d+)"/);
  const top = num(/<w:pgMar[^>]*w:top="(\d+)"/);
  const bottom = num(/<w:pgMar[^>]*w:bottom="(\d+)"/);
  const usable = h - top - bottom;
  return usable > 0 ? usable : 12960;
}

/**
 * 把「当前内容」包进一个横向节：前面用竖向 sectPr 收尾上一节（顺带分页），
 * 后面用横向 sectPr 收尾本节，正文后面的内容自然回到竖向。
 */
export function makeLandscapeWrap(ctx) {
  const base = lastSectPrXml(ctx.pkg.bodyXml);
  if (!base) return null;
  const landscapeSect = orientSectPr(base, 'landscape');
  const portraitSect = orientSectPr(base, 'portrait');
  if (!landscapeSect || !portraitSect) return null;
  // 页码：正文起始编号挂到「第一个被切断的竖排节」上；此后的节（含横排节）连续编号，
  // 否则每个横排表都会把页码重置一次。
  const paginate = ctx.profile.page.paginate ?? {};
  const needPgNum = !ctx.landscapeApplied && (paginate.bodyStart !== undefined || paginate.bodyFormat);
  const beforeSect = needPgNum
    ? insertIntoSection(portraitSect, pgNumTypeXml({ start: paginate.bodyStart, format: paginate.bodyFormat }))
    : portraitSect;
  ctx.landscapeApplied = true;
  return {
    before: sectionBreakParagraph(beforeSect),
    after: sectionBreakParagraph(landscapeSect),
    textWidth: textWidthOfSectPr(landscapeSect),
  };
}

/**
 * 宽扁的 mermaid 图在竖排 A4 里缩到正文宽度后字会小到看不清。
 * 默认只告警不改变版式（一地横竖页跳来跳去更难读）；
 * 想要「每张宽图独占一页横向」就打开 render.mermaid.landscapeWhenWider。
 */
export function planLandscapeForImage(ctx, imageWidthPx) {
  const cfg = ctx.profile.raw?.render?.mermaid ?? {};
  if (cfg.landscapeWhenWider !== true) return null;
  const spec = ctx.profile.map.image ?? {};
  const portraitTarget = pxWidthOf(ctx.textWidthTwip) * parsePercent(spec.maxWidth, 0.9);
  if (imageWidthPx <= portraitTarget * 1.3) return null;
  return makeLandscapeWrap(ctx);
}

export function lastSectPrXml(bodyXml) {
  const all = [...String(bodyXml ?? '').matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)];
  return all.length ? all[all.length - 1][0] : '';
}

/** 把 sectPr 改成指定朝向：A4 竖 11906×16838，横就是长边在前 + w:orient="landscape" */
export function orientSectPr(sectXml, orient) {
  const pgSz = /<w:pgSz\b[^>]*\/>/.exec(sectXml)?.[0];
  if (!pgSz) return '';
  const num = (k) => Number(new RegExp(`w:${k}="(\\d+)"`).exec(pgSz)?.[1] ?? 0);
  const shortSide = Math.min(num('w'), num('h'));
  const longSide = Math.max(num('w'), num('h'));
  if (!shortSide || !longSide) return '';
  const size = orient === 'landscape'
    ? `<w:pgSz w:w="${longSide}" w:h="${shortSide}" w:orient="landscape"/>`
    : `<w:pgSz w:w="${shortSide}" w:h="${longSide}"/>`;
  const inner = sectXml.replace(/^<w:sectPr[^>]*>/, '').replace(/<\/w:sectPr>\s*$/, '');
  // 去掉可能存在的「连续分节」与页码重编号：横向节要自己另起一页、页码继续往下走
  const cleaned = inner.replace(pgSz, size).replace(/<w:type\b[^>]*\/>/g, '').replace(/<w:pgNumType\b[^>]*\/>/g, '');
  return `<w:sectPr>${cleaned}</w:sectPr>`;
}

export function textWidthOfSectPr(sectXml) {
  const w = Number(/<w:pgSz[^>]*w:w="(\d+)"/.exec(sectXml)?.[1] ?? 0);
  const l = Number(/<w:pgMar[^>]*w:left="(\d+)"/.exec(sectXml)?.[1] ?? 0);
  const r = Number(/<w:pgMar[^>]*w:right="(\d+)"/.exec(sectXml)?.[1] ?? 0);
  return w > 0 ? w - l - r : 0;
}

/** twip → CSS 像素（96dpi：1px = 15twip） */
export function pxWidthOf(twip) {
  return Math.floor(twip / 15);
}

export function parsePercent(spec, fallback) {
  if (typeof spec === 'string' && spec.endsWith('%')) return parseFloat(spec) / 100;
  return fallback;
}

/** 承载 sectPr 的空段落：节在这里结束，字号/行距压到最小，肉眼几乎看不到 */
export function sectionBreakParagraph(sectXml) {
  if (!sectXml) return '';
  return `<w:p>${pPrXml(
    { line: 20, lineRule: 'exact', spaceBefore: 0, spaceAfter: 0, sectPr: sectXml },
    { rPr: '<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>' }
  )}</w:p>`;
}

export function renderCellParagraphs(ctx, cell, cs, colAlign, isHeader, cellWidthTwip) {
  // 单元格里的图片按列宽约束（留 120twip 边距）
  const prevMax = ctx.cellImageMaxWidth;
  if (cellWidthTwip) ctx.cellImageMaxWidth = Math.max(600, cellWidthTwip - 120);
  try {
    return renderCellParagraphsInner(ctx, cell, cs, colAlign, isHeader);
  } finally {
    ctx.cellImageMaxWidth = prevMax;
  }
}

export function renderCellParagraphsInner(ctx, cell, cs, colAlign, isHeader) {
  // 列有显式对齐就用列的；否则表头沿用表头样式、正文不写 jc，
  // 这样回读时「未指定对齐」与「显式左对齐」才可区分
  const align = colAlign ?? (isHeader ? cs.para?.align : undefined);
  const para = () => {
    const p = { ...(cs.inheritStyle ? {} : cs.para) };
    p.align = align;
    return p;
  };
  const blocks = cell.children ?? [];
  if (!blocks.length) return `<w:p>${pPrXml(para(), {})}</w:p>`;
  const BLOCK = new Set(['paragraph', 'list', 'heading', 'code', 'table', 'blockquote', 'callout', 'thematicBreak', 'pageBreak']);
  if (!blocks.some((b) => BLOCK.has(b.type))) {
    return `<w:p>${pPrXml(para(), {})}${renderInline(ctx, blocks, cs.font)}</w:p>`;
  }
  return blocks
    .map((b) => {
      if (b.type === 'paragraph') {
        return `<w:p>${pPrXml(para(), {})}${renderInline(ctx, b.children, cs.font)}</w:p>`;
      }
      if (b.type === 'list') {
        return renderListItems(ctx, b, { numId: ctx.numbering.newList({ ordered: b.ordered, start: b.start ?? 1 }), ilvl: 0, style: cs });
      }
      return renderBlock(ctx, b, { level: 0 });
    })
    .join('');
}
