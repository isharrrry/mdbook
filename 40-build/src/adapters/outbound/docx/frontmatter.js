/**
 * docx 渲染分片：frontmatter（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import imageSize from 'image-size';
import { pxToEmu, toEmu } from '../../../application/core/units.js';
import { drawingXml, fieldXml, paraXml, pPrXml, textRunXml } from './ooxml.js';
import { ensureMarkerStyle, sanitizeStyleId } from './styles.js';
import { frontPageBreakXml } from './blocks.js';
import { resolveImagePath } from './inline.js';

// ---------------------------------------------------------------- 封面 / 目录
/**
 * 封面标签撑宽：把 2~3 字标签用全角空格**内嵌**摊到 width 个汉字宽，
 * 使「版　　本：」「密　　级：」「文档标识：」的全角冒号落在同一列。
 * 空格摊在字与字之间（分散对齐，同常规封面样式），余数从左往右各加 1。
 */
export function padCoverLabel(label, width = 4) {
  const chars = [...label];
  const pad = Math.max(0, width - chars.length);
  if (!pad || chars.length < 2) return label + '\u3000'.repeat(pad);
  const gaps = chars.length - 1;
  const base = Math.floor(pad / gaps);
  const extra = pad % gaps;
  let out = chars[0];
  for (let i = 1; i < chars.length; i++) out += '\u3000'.repeat(base + (i <= extra ? 1 : 0)) + chars[i];
  return out;
}

export function renderCover(ctx) {
  const { profile } = ctx;
  const layout = profile.cover.layout ?? [];
  if (!layout.length) return '';
  const parts = [];
  for (const item of layout) {
    if (item.if !== undefined && !resolveTokens(item.if, ctx, true)) continue;
    if (item.type === 'spacer') {
      const h = item.height ? toEmu(item.height) / 635 : 0;
      parts.push(`<w:p>${pPrXml({ spacing: 0, spaceBefore: h, line: 240, lineRule: 'auto' }, {})}</w:p>`);
      continue;
    }
    if (item.type === 'text' || item.type === 'image') {
      const style = profile.styles[item.style] ?? profile.styles.body;
      const para = { ...(style.inheritStyle ? {} : style.para) };
      if (item.align) para.align = item.align;
      // 封面块左缩进：配合 align:left 用，让多行「标签：值」右对齐成一块（居中排版时各行宽度不同会左边缘参差）
      if (item.left !== undefined) para.left = toEmu(item.left) / 635;
      para.pStyle = ensureMarkerStyle(ctx, `mdwordCover_${sanitizeStyleId(item.style ?? 'body')}`, item.style ?? 'body');
      if (item.type === 'text') {
        let value = resolveTokens(String(item.value ?? ''), ctx, true);
        if (!value) continue;
        // label/labelWidth：把标签用全角空格撑到指定汉字宽，再接全角冒号拼成「版　　本：V1.0」。
        // 这是排版能力（标签列对齐），不该让调用方在 vars 里预先拼好字符串。
        if (item.label) value = `${padCoverLabel(String(item.label), item.labelWidth ?? 4)}：${value}`;
        parts.push(paraXml(textRunXml(value, style.font), para, style.font));
      } else if (item.type === 'image') {
        const resolved = resolveImagePath(ctx, item.src);
        if (!resolved?.path) {
          ctx.warn(`封面图片缺失: ${item.src}`);
          continue;
        }
        const buffer = readFileSync(resolved.path);
        const ext = (extname(resolved.path).slice(1) || 'png').toLowerCase();
        let natural = { width: 300, height: 200 };
        try {
          const dim = imageSize(buffer);
          if (dim.width && dim.height) natural = { width: dim.width, height: dim.height };
        } catch { /* 用默认尺寸 */ }
        const target = item.width ? toEmu(item.width) : null;
        let cx = pxToEmu(natural.width);
        let cy = pxToEmu(natural.height);
        if (target) {
          cy = Math.round((cy * target) / cx);
          cx = Math.round(target);
        }
        const { relId, name } = ctx.pkg.addImageBuffer(buffer, ext);
        parts.push(paraXml(drawingXml({ relId, docPrId: ++ctx.docPrId, cx, cy, name, descr: item.alt ?? '' }), para, {}));
      }
    }
  }
  // 封面之后必须另起一页放目录（此前只在「没有目录」时才补分页，导致封面和目录挤在同一页）
  if (profile.cover.pageBreakAfter) parts.push(frontPageBreakXml(ctx));
  return parts.join('');
}

export function resolveTokens(str, ctx, strict = false) {
  const meta = ctx.ir?.meta ?? {};
  const vars = { ...(meta.vars ?? {}), ...(ctx.profile.raw.vars ?? {}) };
  const table = {
    title: meta.title ?? '',
    subtitle: meta.subtitle ?? '',
    docNo: meta.docNo ?? '',
    version: meta.version ?? '',
    author: meta.author ?? '',
    company: meta.company ?? vars.company ?? '',
    date: meta.date ?? new Date().toISOString().slice(0, 10),
    page: '',
    ...vars,
  };
  const out = String(str).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, key) => {
    const v = table[key];
    if (v === undefined || v === '') {
      if (!strict) return whole;
      return '';
    }
    return String(v);
  });
  return out.trim();
}

export function renderToc(ctx) {
  const { profile } = ctx;
  const toc = profile.toc;
  const titleStyle = profile.styles[toc.style] ?? profile.styles.tocTitle ?? profile.styles.body;
  const parts = [];
  if (toc.title) {
    const titlePara = { ...(titleStyle.inheritStyle ? {} : titleStyle.para) };
    titlePara.pStyle = ensureMarkerStyle(ctx, 'mdwordToc_title', toc.style ?? 'tocTitle');
    parts.push(paraXml(textRunXml(resolveTokens(toc.title, ctx), titleStyle.font), titlePara, titleStyle.font));
  }
  const instr = ` TOC \\o "1-${toc.depth ?? 3}" \\h \\z \\u `;
  const entryStyle = profile.styles.tocEntry ?? profile.styles.body;
  const fieldPara = { ...(entryStyle.inheritStyle ? {} : entryStyle.para) };
  fieldPara.pStyle = ensureMarkerStyle(ctx, 'mdwordToc_entry', 'tocEntry');
  parts.push(`<w:p>${pPrXml(fieldPara, {})}${fieldXml(instr, entryStyle.font, '打开文档后按 Ctrl+A 再按 F9 更新目录')}</w:p>`);
  // 目录与正文之间：默认由「封面/目录单独一节」的分节符分页，再补一个分页符会白多出一页
  if (toc.pageBreakAfter && !profile.page.paginate?.separateFront) parts.push(frontPageBreakXml(ctx));
  return parts.join('');
}
