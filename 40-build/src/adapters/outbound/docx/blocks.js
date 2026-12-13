/**
 * docx 渲染分片：blocks（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { pPrXml, paraXml, textRunXml } from './ooxml.js';
import { ensureMarkerStyle, LIST_INDENT } from './styles.js';
import { renderInline } from './inline.js';
import { renderBlock } from './write.js';

export function styleOf(ctx, mdElement) {
  const { spec, style, role } = ctx.profile.styleFor(mdElement);
  return { ...style, spec, role };
}

/**
 * inheritStyle 的语义是「字号/间距/加粗/颜色这些外观交给模板样式」，但**字体名不能丢**：
 * learn 反解出来的 eastAsia/ascii 是模板正文里显式写过的证据（例如标题段落写死了黑体+Times New Roman）。
 * 丢掉它们就会落回模板样式里的主题字体——很多 Office/WPS 模板的 heading 是 Calibri + MS Gothic（日文字体），
 * 中文标题会变成日文字形，中英混排还会出现同一行粗细不匀。
 */
export function inheritFont(style) {
  if (!style?.inheritStyle) return style?.font ?? {};
  const f = style.font ?? {};
  const out = {};
  // 字体名 + 斜体开关可以覆盖（模板样式里 h4..h6 常带斜体，用户不要斜体就得显式关掉）；
  // 字号/加粗/颜色仍然完全交给模板样式。
  for (const k of ['ascii', 'hAnsi', 'eastAsia', 'cs', 'italic']) if (f[k] !== undefined) out[k] = f[k];
  return out;
}

export function pageBreakXml() {
  return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
}

/** 封面/目录区自带的分页符：打标记，回读时忽略（它不是 md 里的分页意图） */
export function frontPageBreakXml(ctx) {
  ensureMarkerStyle(ctx, 'mdwordFrontBreak', 'body', { empty: true });
  return `<w:p><w:pPr><w:pStyle w:val="mdwordFrontBreak"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>`;
}

export function renderCaption(ctx, node) {
  const style = styleOf(ctx, 'caption');
  return `<w:p>${pPrXml({ pStyle: ctx.customStyles.has('mdwordCaption') ? 'mdwordCaption' : undefined, ...(style.inheritStyle ? {} : style.para) })}${renderInline(ctx, node.children, style.font)}</w:p>`;
}

export function renderList(ctx, node, state) {
  const style = styleOf(ctx, 'list');
  const numId = ctx.numbering.newList({ ordered: node.ordered, start: node.start ?? 1 });
  return renderListItems(ctx, node, {
    numId,
    ilvl: state.listLevel ?? 0,
    style,
    inQuote: (state.quoteDepth ?? 0) > 0,
  });
}

export function renderListItems(ctx, node, { numId, ilvl, style, inQuote = false }) {
  const out = [];
  const liStyle = inQuote ? ensureMarkerStyle(ctx, 'mdwordQuote_li', 'list') : null;
  for (const item of node.children ?? []) {
    if (item.type !== 'listItem') continue;
    let first = true;
    for (const child of item.children ?? []) {
      if (child.type === 'list') {
        out.push(renderListItems(ctx, child, { numId: ctx.numbering.newList({ ordered: child.ordered, start: child.start ?? 1 }), ilvl: ilvl + 1, style, inQuote }));
        continue;
      }
      const indent = { left: (ilvl + 1) * LIST_INDENT, hanging: first ? LIST_INDENT : 0 };
      if (child.type === 'paragraph' || child.type === 'heading') {
        const para = { ...(style.inheritStyle ? {} : style.para), ...indent };
        if (liStyle) para.pStyle = liStyle;
        if (first) para.numPr = { numId, ilvl };
        const runs = renderInline(ctx, child.children, style.font);
        out.push(paraXml(first && item.checked != null ? `${taskRun(ctx, item.checked, style.font)}${runs}` : runs, para, style.font));
      } else {
        const xml = renderBlock(ctx, child, { quoteDepth: inQuote ? 1 : 0, listLevel: ilvl });
        out.push(xml);
      }
      first = false;
    }
  }
  return out.join('');
}

export function taskRun(ctx, checked, font) {
  return textRunXml(checked ? '☑ ' : '☐ ', font);
}

export function renderQuote(ctx, node, state) {
  const style = styleOf(ctx, 'blockquote');
  const depth = (state.quoteDepth ?? 0) + 1;
  const bump = (depth - 1) * 240;
  const parts = (node.children ?? []).map((child) => {
    if (child.type === 'paragraph' || child.type === 'heading') {
      const para = { ...(style.inheritStyle ? {} : style.para) };
      if (bump) para.left = (para.left ?? 0) + bump;
      para.pStyle = ctx.customStyles.has('mdwordQuote') ? 'mdwordQuote' : undefined;
      return paraXml(renderInline(ctx, child.children, style.font), para, style.font);
    }
    return renderBlock(ctx, child, { ...state, quoteDepth: depth, listLevel: state.listLevel ?? 0 });
  });
  return parts.join('');
}

export function renderCallout(ctx, node, state) {
  const kind = node.kind ?? 'note';
  const style = styleOf(ctx, 'callout');
  const pStyle = `mdwordCallout_${kind}`;
  const parts = (node.children ?? []).map((child) => {
    if (child.type === 'paragraph' || child.type === 'heading') {
      return `<w:p>${pPrXml({ pStyle: ctx.customStyles.has(pStyle) ? pStyle : undefined, ...(style.inheritStyle ? {} : style.para) })}${renderInline(ctx, child.children, style.font)}</w:p>`;
    }
    return renderBlock(ctx, child, state);
  });
  return parts.join('');
}
