/**
 * docx 渲染分片：media（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeScratchDir, mermaidAvailable, renderMermaidPng } from '../render/mermaid.js';
import { svgToPng } from '../render/svg.js';
import { pxToEmu } from '../../../application/core/units.js';
import { drawingXml, paraXml } from './ooxml.js';
import { resolveImagePath } from './inline.js';
import { planLandscapeForImage, pxWidthOf, parsePercent } from './table.js';

// ---------------------------------------------------------------- mermaid 预渲染
/**
 * renderBlock 是同步的，而渲染 mermaid 要起浏览器，所以先进 IR 把 mermaid 代码块
 * 批量渲染成 PNG 缓存起来，正文拼装时直接查表。
 */
export async function prerenderMermaid(ctx) {
  const cfg = ctx.profile.raw?.render?.mermaid ?? {};
  if (cfg.enabled === false) return;
  const nodes = [];
  const walk = (list) => {
    for (const n of list ?? []) {
      if (n.type === 'code' && String(n.lang ?? '').toLowerCase() === 'mermaid') nodes.push(n);
      if (n.children) walk(n.children);
    }
  };
  walk(ctx.ir.children);
  if (!nodes.length) return;
  if (!mermaidAvailable(cfg.browser)) {
    ctx.warn(`发现 ${nodes.length} 个 mermaid 图，但缺少 Edge/Chrome 或 mermaid 包，已原样输出为代码块`);
    return;
  }
  const dir = makeScratchDir();
  ctx.mermaidImages = new Map();
  let n = 0;
  for (const node of nodes) {
    const res = renderMermaidPng({
      code: String(node.value ?? ''),
      outPath: join(dir, `mermaid-${++n}.png`),
      browser: cfg.browser,
      theme: cfg.theme ?? 'default',
      scale: cfg.scale ?? 2,
    });
    if (res.error) {
      ctx.warn(`mermaid 图渲染失败，已保留为代码块: ${res.error}`);
      continue;
    }
    ctx.mermaidImages.set(node, res);
  }
  ctx.mermaidScratch = dir;
  if (ctx.mermaidImages.size) {
    ctx.warn(`已把 ${ctx.mermaidImages.size} 个 mermaid 图渲染成 PNG 内嵌（回读时会变成图片引用，源码不再保留）`);
    // 图比正文宽太多就只能缩小显示，字会偏小——一条汇总告警，不逐图刷屏
    const target = pxWidthOf(ctx.textWidthTwip) * parsePercent(ctx.profile.map.image?.maxWidth, 0.9);
    const wide = [...ctx.mermaidImages.values()].filter((g) => g.width > target * 1.3).length;
    if (wide) {
      ctx.warn(
        `${wide} 张 mermaid 图比正文宽 1.3 倍以上，会缩小到正文宽度显示（字偏小）。` +
          `可拆成两张图，或在配置里打开 render.mermaid.landscapeWhenWider 让宽图独占横向页`
      );
    }
  }
}

// ---------------------------------------------------------------- SVG 预渲染
/**
 * 技术文档里的界面图多为 SVG，而 Word 2016 以前的版本不认 SVG（本机 Word 2007 就会显示空白）。
 * 这里在拼装正文前把它们统一转成 2 倍 PNG，按原固有尺寸插入。
 */
export function prerenderSvg(ctx) {
  const cfg = ctx.profile.raw?.render?.svg ?? {};
  const nodes = [];
  const walk = (list) => {
    for (const n of list ?? []) {
      if (n.type === 'image' && /\.svg$/i.test(String(n.url ?? ''))) nodes.push(n);
      if (n.children) walk(n.children);
    }
  };
  walk(ctx.ir.children);
  if (!nodes.length) return;
  // 默认转 PNG；render.svg.convert: false（或 CLI --no-svg-convert）保留 SVG 原图
  if (cfg.convert === false) {
    ctx.warn(`保留 ${nodes.length} 个 SVG 原图未转换：Word 2016 以前（含本机 Word 2007）与多数 WPS 会显示空白`);
    return;
  }
  const dir = makeScratchDir();
  ctx.svgImages = new Map();
  let n = 0;
  let failed = 0;
  for (const node of nodes) {
    const resolved = resolveImagePath(ctx, node.url);
    if (!resolved?.path) {
      ctx.warn(`SVG 图片找不到，已跳过: ${node.url}`);
      failed++;
      continue;
    }
    const res = svgToPng({ svgPath: resolved.path, outPath: join(dir, `svg-${++n}.png`) });
    if (res.error) {
      ctx.warn(`SVG 转 PNG 失败（该图会缺失）: ${node.url} — ${res.error}`);
      failed++;
      continue;
    }
    ctx.svgImages.set(node, res);
  }
  ctx.svgScratch = dir;
  if (ctx.svgImages.size) ctx.warn(`已把 ${ctx.svgImages.size} 个 SVG 图转成 PNG 内嵌（Word 2007 不支持 SVG）`);
  if (failed) ctx.warn(`${failed} 个 SVG 图未能内嵌`);
}

export function renderMermaidImage(ctx, graph) {
  const align = ctx.profile.map.image?.align ?? 'center';
  const { relId, name } = ctx.pkg.addImageBuffer(readFileSync(graph.path), 'png');
  const spec = ctx.profile.map.image ?? {};
  const wrap = planLandscapeForImage(ctx, graph.width);
  const textWidth = wrap ? wrap.textWidth : ctx.textWidthTwip;
  // 尺寸按图的实际渲染大小决定，不写死百分比：
  //   比版心窄很多（< 45%）→ 适度放大到 45%（最多 1.6 倍），避免小图孤零零一小块
  //   比版心宽 → 缩到版心；特别宽的图（缩完有效字号 < 6pt）就占满整行，不再留 10% 边距
  //   其余情况 1:1 按浏览器渲染出来的尺寸输出（最清晰）
  const textPx = pxWidthOf(textWidth);
  const basePercent = parsePercent(spec.maxWidth, 0.9) || 0.9;
  let targetPx = graph.width;
  if (targetPx < textPx * 0.45) {
    targetPx = Math.min(textPx * 0.45, graph.width * 1.6);
  } else if (targetPx > textPx * basePercent) {
    targetPx = textPx * (graph.width > textPx * 1.8 ? 1 : basePercent);
  }
  const k = targetPx / Math.max(graph.width, 1);
  const cx = pxToEmu(Math.max(1, Math.round(graph.width * k)));
  const cy = pxToEmu(Math.max(1, Math.round(graph.height * k)));
  const drawing = drawingXml({ relId, docPrId: ++ctx.docPrId, cx, cy, name, descr: 'mermaid 图' });
  const para = paraXml(drawing, { align, firstLineChars: 0, firstLine: 0, spaceBefore: 60, spaceAfter: 60 }, {});
  return wrap ? wrap.before + para + wrap.after : para;
}
