/**
 * docx 渲染分片：inline（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, resolve as rp } from 'node:path';
import imageSize from 'image-size';
import { pxToEmu, toEmu } from '../../../application/core/units.js';
import { brXml, drawingXml, hyperlinkXml, paraXml, textRunXml } from './ooxml.js';
import { styleOf } from './blocks.js';

// ---------------------------------------------------------------- 行内
export function renderInline(ctx, children, baseFont) {
  return (children ?? []).map((n) => renderInlineNode(ctx, n, baseFont)).join('');
}

export function renderInlineNode(ctx, node, baseFont) {
  switch (node.type) {
    case 'text': {
      const text = String(node.value ?? '');
      if (!text) return '';
      return text.split('\n').map((seg, i) => (i === 0 ? textRunXml(seg, baseFont) : brXml(baseFont) + textRunXml(seg, baseFont))).join('');
    }
    case 'strong':
      return renderInline(ctx, node.children, { ...baseFont, bold: true });
    case 'emphasis':
      return renderInline(ctx, node.children, { ...baseFont, italic: true });
    case 'delete':
      return renderInline(ctx, node.children, { ...baseFont, strike: true });
    case 'inlineCode': {
      const cs = styleOf(ctx, 'inlineCode');
      const font = { ...(cs.inheritStyle ? baseFont : cs.font) };
      if (font.size === undefined) font.size = Math.max(16, (baseFont.size ?? 21) - 2);
      // 行内代码也要保住外层的强调（**`x`**、~~`x`~~），否则往返会丢格式
      for (const k of ['bold', 'italic', 'strike']) if (baseFont[k]) font[k] = true;
      return textRunXml(String(node.value ?? ''), font);
    }
    case 'link': {
      const relId = ctx.pkg.addHyperlinkRel(node.url);
      const font = { ...baseFont, color: '2E74B5', underline: 'single' };
      return hyperlinkXml(relId, renderInline(ctx, node.children, font), node.title);
    }
    case 'break':
      return brXml(baseFont);
    case 'image':
      return renderInlineImage(ctx, node, baseFont);
    case 'footnoteReference':
      ctx.warn('脚注引用暂不支持，已忽略');
      return '';
    case 'html':
      return textRunXml(String(node.value ?? ''), baseFont);
    default:
      if (node.children) return renderInline(ctx, node.children, baseFont);
      return node.value !== undefined ? textRunXml(String(node.value), baseFont) : '';
  }
}

// ---------------------------------------------------------------- 图片
export function resolveImagePath(ctx, url) {
  if (!url) return null;
  if (/^https?:/i.test(url)) return { remote: url };
  const p = isAbsolute(url) ? url : rp(ctx.mdDir, decodeURI(url.replace(/^file:\/\//, '')));
  return existsSync(p) ? { path: p } : null;
}

/**
 * 计算图片在 Word 里的实际尺寸。
 * preferredWidth 来自 markdown 图片的 title（约定写法 `![alt](x.png "w=4.13in")`），
 * 用于把原文档里“这张截图本来就这么宽”的信息带过来；仍然受板块宽度 maxWidth 约束。
 */
export function computeExtent(ctx, natural, styleSpec, textWidthTwip = ctx.textWidthTwip, preferredWidth = null) {
  const maxWidthSpec = styleSpec?.maxWidth ?? '100%';
  let maxEmu;
  if (typeof maxWidthSpec === 'string' && maxWidthSpec.endsWith('%')) {
    maxEmu = toEmu(textWidthTwip) * (parseFloat(maxWidthSpec) / 100);
  } else if (maxWidthSpec) {
    maxEmu = toEmu(maxWidthSpec);
  } else {
    maxEmu = toEmu(textWidthTwip);
  }
  // 表格单元格里渲染的图片不能按整页版心算，否则 5.4in 的截图会把单元格撑破
  if (ctx.cellImageMaxWidth) maxEmu = Math.min(maxEmu, toEmu(ctx.cellImageMaxWidth));
  let cx = natural.cx;
  let cy = natural.cy;
  if (preferredWidth) {
    try {
      const target = toEmu(preferredWidth);
      if (target > 0 && cx > 0) {
        cy = Math.round((cy * target) / cx);
        cx = Math.round(target);
      }
    } catch {
      /* 解析不了就按原始像素走 */
    }
  }
  if (cx > maxEmu) {
    const k = maxEmu / cx;
    cx = Math.round(cx * k);
    cy = Math.round(cy * k);
  }
  // 同一段落里有多张图时，统一成同一个宽度（等宽并排），高度按各自比例
  if (ctx.forcedImageWidth && cx > 0) {
    cy = Math.round((cy * ctx.forcedImageWidth) / cx);
    cx = ctx.forcedImageWidth;
  }
  return { cx: Math.max(cx, 1), cy: Math.max(cy, 1) };
}

export function renderInlineImage(ctx, node, baseFont) {
  const prerendered = ctx.svgImages?.get(node);
  if (prerendered) {
    const align = ctx.profile.map.image?.align ?? 'center';
    const spec = ctx.profile.map.image ?? {};
    const { relId, name } = ctx.pkg.addImageBuffer(readFileSync(prerendered.path), 'png');
    const { cx, cy } = computeExtent(ctx, { cx: pxToEmu(prerendered.width), cy: pxToEmu(prerendered.height) }, spec);
    return drawingXml({ relId, docPrId: ++ctx.docPrId, cx, cy, name, descr: node.alt || node.url });
  }
  const resolved = resolveImagePath(ctx, node.url);
  if (!resolved || resolved.remote) {
    ctx.warn(`图片无法内嵌（远程或缺失）: ${node.url}`);
    return textRunXml(`[图片: ${node.alt || node.url}]`, baseFont);
  }
  const buffer = readFileSync(resolved.path);
  const ext = (extname(resolved.path).slice(1) || 'png').toLowerCase();
  let natural = { width: 300, height: 200 };
  try {
    const dim = imageSize(buffer);
    if (dim.width && dim.height) natural = { width: dim.width, height: dim.height };
  } catch {
    ctx.warn(`无法读取图片尺寸，按 300x200 处理: ${node.url}`);
  }
  const spec = ctx.profile.map.image ?? {};
  const { cx, cy } = computeExtent(
    ctx,
    { cx: pxToEmu(natural.width), cy: pxToEmu(natural.height) },
    spec,
    ctx.textWidthTwip,
    imageWidthFromTitle(node.title),
  );
  const { relId, name } = ctx.pkg.addImageBuffer(buffer, ext);
  return drawingXml({
    relId,
    docPrId: ++ctx.docPrId,
    cx,
    cy,
    name,
    descr: node.alt || node.url,
  });
}

/** 从图片 title 里取显式宽度：`w=4.13in` / `width:12cm`。取不到返回 null。 */
export function imageWidthFromTitle(title) {
  if (!title) return null;
  const m = /(?:^|[\s;])w(?:idth)?\s*[=:]\s*([\d.]+\s*(?:in|cm|mm|pt|px)?)/i.exec(String(title));
  return m ? m[1].replace(/\s+/g, '') : null;
}

export function renderImageBlock(ctx, node, style) {
  const align = ctx.profile.map.image?.align ?? 'center';
  const inner = renderInlineImage(ctx, node, style.font ?? {});
  const captionNode = captionFromImage(ctx, node);
  const para = { ...(style.inheritStyle ? {} : style.para), align, firstLineChars: 0, firstLine: 0 };
  // 图片段落绝不能带「固定行距」：模板正文常是 line=22pt exact，Word 会把行内图片裁成一行高
  delete para.line;
  delete para.lineRule;
  const imgPara = paraXml(inner, para, style.font);
  if (!captionNode) return imgPara;
  const capStyle = styleOf(ctx, 'caption');
  const capPara = {
    ...(capStyle.inheritStyle ? {} : capStyle.para),
    pStyle: ctx.customStyles.has('mdwordCaption') ? 'mdwordCaption' : undefined,
    align: 'center',
  };
  return imgPara + paraXml(renderInline(ctx, [captionNode], capStyle.font), capPara, capStyle.font);
}

export function captionFromImage(ctx, node) {
  const spec = ctx.profile.map.image ?? {};
  if (spec.caption === false) return null;
  // 只有 md 里显式写了 title（![alt](src "题注")）才生成图题；
  // 用 alt 当题注会在图下重复一遍替代文本，且回读时 alt 会被错认成 title。
  // title 里可能同时带尺寸（`w=4.13in`），那是排版信息，不能当图注印出来。
  const text = String(node.title ?? '')
    .replace(/(?:^|[\s;])w(?:idth)?\s*[=:]\s*[\d.]+\s*(?:in|cm|mm|pt|px)?/i, '')
    .trim();
  if (!text) return null;
  return { type: 'text', value: text };
}
