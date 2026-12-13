/**
 * IR(mdast) → docx 编排层（自原 1488 行单文件按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 只做：模板加载 → 上下文装配 → 块级分发 → 组装；
 * 各渲染分片：media/styles/blocks/table/inline/frontmatter/assemble.js。
 * 采用「模板注入」：复用模板的 styles.xml / numbering.xml / theme / 页眉页脚 / 页面设置，
 * 只重写 document.xml 的 body。样式尽量以 pStyle/直接格式表达，Word 里可继续编辑。
 */
import { readFileSync, existsSync, rmSync } from 'node:fs';
import imageSize from 'image-size';
import { esc } from './xml.js';
import { nodeText } from '../../../application/core/mdast.js';
import { pxToEmu, toEmu } from '../../../application/core/units.js';
import { brXml, pPrXml, paraXml, textRunXml } from './ooxml.js';
import { createSkeletonPackage, DocxPackage, parseStyles } from './package.js';
import { resolveHeadingStyleId, prepareCustomStyles, createNumbering, ensureCodeStyle } from './styles.js';
import { prerenderMermaid, prerenderSvg, renderMermaidImage } from './media.js';
import { renderCover, renderToc } from './frontmatter.js';
import { styleOf, inheritFont, pageBreakXml, frontPageBreakXml, renderCaption, renderList, renderQuote, renderCallout } from './blocks.js';
import { renderTable, textWidthFromSectPr } from './table.js';
import { renderInline, resolveImagePath, renderImageBlock } from './inline.js';
import { assembleDocument, patchSettings, renderHeaderFooter, buildReport } from './assemble.js';

export async function markdownToDocx({ ir, profile, mdDir = process.cwd(), log = () => {} }) {
  const warnings = [];
  const warn = (msg) => {
    warnings.push(msg);
    log(`[warn] ${msg}`);
  };

  const pkg = await loadTemplatePackage(profile, warn);
  patchTemplateFonts(pkg, profile);
  const styleMap = parseStyles(pkg.stylesXml);
  const ctx = {
    profile,
    pkg,
    styleMap,
    warn,
    mdDir,
    docPrId: 1,
    warnings,
    bookmarkId: 0,
    ir,
    textWidthTwip: textWidthFromSectPr(pkg, profile),
  };

  ctx.headingStyleId = (depth) => resolveHeadingStyleId(ctx, depth);
  ctx.numbering = createNumbering(pkg, warn);
  ctx.customStyles = prepareCustomStyles(ctx);
  await prerenderMermaid(ctx);
  prerenderSvg(ctx);

  const front = [];
  if (profile.cover.enabled !== false && profile.cover.mode !== 'none') {
    const xml = renderCover(ctx);
    if (xml) front.push(xml);
  }
  const tocXml = profile.toc.enabled === false ? '' : renderToc(ctx);
  if (tocXml) front.push(tocXml);

  const bodyXml = renderBlocks(ctx, ir.children, { level: 0 });
  ctx.numbering.flush();

  const { body, finalSectPr } = assembleDocument(ctx, { front, bodyXml });
  pkg.bodyXml = body;
  patchSettings(ctx);
  await renderHeaderFooter(ctx);
  const droppedMedia = profile.keepTemplateMedia ? [] : await pkg.pruneUnusedMedia();
  if (droppedMedia.length) log(`[info] 剔除了模板中未被引用的媒体 ${droppedMedia.length} 个`);
  if (ctx.mermaidScratch) rmSync(ctx.mermaidScratch, { recursive: true, force: true });
  if (ctx.svgScratch) rmSync(ctx.svgScratch, { recursive: true, force: true });
  if (ctx.landscapeTables?.length) {
    const top = ctx.landscapeTables
      .sort((a, b) => b.pages - a.pages)
      .slice(0, 3)
      .map((t) => `${t.nCols}列${t.rows}行≈${t.pages.toFixed(1)}页`)
      .join('、');
    warn(`已把 ${ctx.landscapeTables.length} 张长表转到横向页（竖排放不下）：${top}`);
  }

  return { buffer: await pkg.toBuffer(), warnings, report: { ...buildReport(ctx), droppedMedia } };
}

// ---------------------------------------------------------------- 模板与骨架
/**
 * 纠正模板里"Office 默认字体 / 日文字体"的残留。
 *
 * 真实模板（尤其 WPS 产出的）大量样式写死了 `Calibri / Cambria / MS Gothic / MS Mincho`：
 *   heading 1..9 → Calibri + MS Gothic（日文字形）
 *   toc 4..9     → Cambria + MS Mincho（目录条目、备注都受影响）
 *   docDefaults  → Cambria + MS Mincho
 * Word 保存时会把继承链"固化"进每个样式，所以只要 docDefaults / 样式里还是日文字体，
 * 目录、题注、引用这些没显式写字体地方就全是日文字形。
 * 这里按配置档声明的主题字体（默认 宋体 + Times New Roman）统一替换，只动白名单里的字体名。
 */
const OFFICE_DEFAULT_FONT_RE = /^(Calibri|Cambria|MS Mincho|MS Gothic|ＭＳ 明朝|ＭＳ ゴシック|Yu Mincho|Yu Gothic|游明朝|游ゴシック)$/i;

function patchTemplateFonts(pkg, profile) {
  const ascii = profile.theme?.fonts?.ascii;
  const eastAsia = profile.theme?.fonts?.eastAsia;
  if (!ascii && !eastAsia) return;
  const xml = pkg.stylesXml;
  if (!xml) return;
  const swap = (attrs, key, target) => {
    if (!target) return attrs;
    const re = new RegExp(`w:${key}="([^"]*)"`);
    return attrs.replace(re, (whole, v) => (OFFICE_DEFAULT_FONT_RE.test(v) ? `w:${key}="${target}"` : whole));
  };
  let patched = 0;
  const out = xml.replace(/<w:rFonts\b([^>]*)\/>/g, (whole, attrs) => {
    let a = attrs;
    a = swap(a, 'ascii', ascii);
    a = swap(a, 'hAnsi', ascii);
    a = swap(a, 'cs', ascii);
    a = swap(a, 'eastAsia', eastAsia);
    if (a !== attrs) patched++;
    return `<w:rFonts${a}/>`;
  });
  if (!patched) return;
  pkg.stylesXml = out;
  pkg.setPart('word/styles.xml', out);
}

async function loadTemplatePackage(profile, warn) {
  const tplPath = profile.template;
  if (tplPath && existsSync(tplPath)) {
    const pkg = await DocxPackage.fromBuffer(readFileSync(tplPath));
    return pkg;
  }
  if (tplPath) warn(`模板不存在，改用内置骨架: ${tplPath}`);
  return createSkeletonPackage(profile);
}


// ---------------------------------------------------------------- 块级渲染
export function renderBlocks(ctx, nodes, state = { level: 0 }) {
  const out = [];
  let pendingCaption = null; // 图/表题注
  for (const node of nodes ?? []) {
    const xml = renderBlock(ctx, node, state);
    if (!xml) continue;
    if (node.type === 'caption') {
      pendingCaption = xml;
      continue;
    }
    out.push(xml);
    if (pendingCaption) {
      out.push(pendingCaption);
      pendingCaption = null;
    }
  }
  if (pendingCaption) out.push(pendingCaption);
  return out.join('');
}

export function renderBlock(ctx, node, state) {
  const { profile } = ctx;
  switch (node.type) {
    case 'heading': {
      const role = `h${Math.min(node.depth, 6)}`;
      const style = profile.styles[role] ?? profile.styles.body;
      const styleId = ctx.headingStyleId(node.depth);
      const para = style.inheritStyle ? {} : { ...style.para };
      if (styleId) para.pStyle = styleId;
      const font = inheritFont(style);
      const bookmark = ctx.profile.fidelity.anchors
        ? `<w:bookmarkStart w:id="${++ctx.bookmarkId}" w:name="${esc(node.anchor || `_md_h_${ctx.bookmarkId}`)}"/>` +
          `<w:bookmarkEnd w:id="${ctx.bookmarkId}"/>`
        : '';
      const inner = bookmark + renderInline(ctx, node.children, font);
      return paraXml(inner, para, font);
    }
    case 'paragraph': {
      const only = node.children?.length === 1 ? node.children[0] : null;
      if (only?.type === 'image') return renderImageBlock(ctx, only, styleOf(ctx, 'paragraph'));
      // 一段里全是图片（多图并排）：统一宽度，避免每张各按自己的像素宽、参差不齐
      const imgs = node.children?.filter((n) => n.type === 'image') ?? [];
      const other = (node.children ?? []).filter(
        (n) => n.type !== 'image' && n.type !== 'break' && !(n.type === 'text' && !String(n.value ?? '').trim()),
      );
      if (imgs.length > 1 && !other.length) {
        const maxPx = Math.max(
          ...imgs.map((n) => {
            const r = resolveImagePath(ctx, n.url);
            if (!r?.path) return 0;
            try {
              const d = imageSize(readFileSync(r.path));
              return d.width || 0;
            } catch {
              return 0;
            }
          }),
        );
        const perTwip = Math.floor(ctx.textWidthTwip / imgs.length);
        const target = Math.min(maxPx ? pxToEmu(maxPx) : 0, toEmu(perTwip));
        if (target > 0) ctx.forcedImageWidth = Math.round(target * 0.95);
        const style = styleOf(ctx, 'paragraph');
        const para = style.inheritStyle ? { align: 'center' } : { ...style.para, align: 'center' };
        const xml = paraXml(renderInline(ctx, node.children, inheritFont(style)), para, inheritFont(style));
        ctx.forcedImageWidth = null;
        return xml;
      }
      // 图注/表注（整段以“图 3-12 …”“表 2-1 …”开头）统一用 caption 样式并居中，
      // 避免在原文档里是独立小字、重新生成后变回正文左对齐。
      const plain = nodeText(node).trim();
      // 末尾允许没有说明文字（原文有“图4-4”这种纯编号图注）
      if (/^(图|表)\s+\d+(?:-\d+)?(?:\s|$)/.test(plain)) {
        const capStyle = styleOf(ctx, 'caption');
        const font = capStyle.font ?? {};
        const capPara = { ...(capStyle.inheritStyle ? {} : capStyle.para), align: 'center' };
        return paraXml(renderInline(ctx, node.children, font), capPara, font);
      }
      const style = styleOf(ctx, 'paragraph');
      const para = style.inheritStyle ? {} : { ...style.para };
      if (style.styleId) para.pStyle = style.styleId;
      return paraXml(renderInline(ctx, node.children, inheritFont(style)), para, inheritFont(style));
    }
    case 'list':
      return renderList(ctx, node, state);
    case 'blockquote':
      return renderQuote(ctx, node, state);
    case 'callout':
      return renderCallout(ctx, node, state);
    case 'code': {
      const graph = ctx.mermaidImages?.get(node);
      if (graph) return renderMermaidImage(ctx, graph);
      const style = styleOf(ctx, 'codeBlock');
      const inQuote = (state.quoteDepth ?? 0) > 0;
      const styleId = ensureCodeStyle(ctx, node.lang, inQuote);
      const font = style.inheritStyle ? {} : style.font;
      const lines = String(node.value ?? '').split('\n');
      const inner = lines
        .map((line, i) => (i === 0 ? textRunXml(line === '' ? ' ' : line, font) : brXml(font) + (line === '' ? '' : textRunXml(line, font))))
        .join('');
      return `<w:p>${pPrXml({ ...(style.inheritStyle ? {} : style.para), pStyle: styleId }, {})}${inner}</w:p>`;
    }
    case 'table':
      return renderTable(ctx, node);
    case 'thematicBreak': {
      if (profile.map.hr?.as === 'pageBreak') return pageBreakXml();
      const hrPara = { ...(profile.styles.hrStyle?.para ?? { align: 'left' }) };
      hrPara.pStyle = ctx.customStyles.has('mdwordHr') ? 'mdwordHr' : undefined;
      hrPara.borders = { bottom: { style: 'single', size: 6, color: 'A0A0A0', space: 1 } };
      return `<w:p>${pPrXml(hrPara, {})}</w:p>`;
    }
    case 'pageBreak':
      return pageBreakXml();
    case 'html': {
      const raw = String(node.value ?? '');
      if (/^\s*$/.test(raw)) return '';
      // 纯 HTML 注释（如 <!-- HMI-SPEC:BEGIN -->）只是 md 里的分节标记，不是内容
      if (/^(?:<!--[\s\S]*?-->\s*)+$/.test(raw)) return '';
      ctx.warn(`忽略内嵌 HTML 节点: ${raw.slice(0, 60)}`);
      return '';
    }
    case 'footnoteDefinition':
      ctx.warn('脚注暂不支持，已作为正文段落输出');
      return renderBlocks(ctx, node.children, state);
    case 'caption':
      return renderCaption(ctx, node);
    case 'image':
      return renderImageBlock(ctx, node, styleOf(ctx, 'paragraph'));
    default:
      ctx.warn(`未处理的节点类型: ${node.type}`);
      return '';
  }
}

