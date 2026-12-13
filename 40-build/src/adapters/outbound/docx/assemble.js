/**
 * docx 渲染分片：assemble（自 write.js 按阈值拆分，见 30-design/ADR.md ADR-009）。
 * 本文件只做自己的一块；跨分片调用经 ESM 导出（函数声明为活绑定，循环引用安全）。
 */
import { fieldXml, paraXml, pPrXml, pgNumTypeXml, rPrXml, textRunXml } from './ooxml.js';
import { renderToc, resolveTokens } from './frontmatter.js';
import { inheritFont } from './blocks.js';

// ---------------------------------------------------------------- 组装 body / 分节
export function assembleDocument(ctx, { front, bodyXml }) {
  const { profile } = ctx;
  const pkg = ctx.pkg;
  const rawBody = pkg.bodyXml;
  const sectPrMatch = [...rawBody.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].pop();
  const templateSectPr = sectPrMatch ? sectPrMatch[0] : defaultSectPr(profile);
  const bodyContent = sectPrMatch ? rawBody.slice(0, sectPrMatch.index) : rawBody;

  const paginate = profile.page.paginate ?? {};
  let finalSectPr = templateSectPr;
  // 横向表已经在前面的竖排节里起过页码，末节不能再重置
  if (!ctx.landscapeApplied && (paginate.bodyStart !== undefined || paginate.bodyFormat)) {
    finalSectPr = insertIntoSection(finalSectPr, pgNumTypeXml({ start: paginate.bodyStart, format: paginate.bodyFormat }));
  }

  const blocks = splitBodyBlocks(bodyContent);
  const hasAnchor = blocks.some((b) => anchorOf(b));

  let content = '';
  if (hasAnchor) {
    content = blocks
      .map((b) => {
        const anchor = anchorOf(b);
        if (anchor === 'cover') return front.filter((_, i) => i === 0).join('') || '';
        if (anchor === 'toc') return profile.toc.enabled === false ? '' : renderToc(ctx);
        if (anchor === 'content') return bodyXml;
        return b;
      })
      .join('');
  } else if (profile.templateMode === 'keep') {
    // 封面/目录 → 模板原有正文 → 新正文
    content = front.join('') + bodyContent + bodyXml;
  } else {
    content = front.join('') + bodyXml;
  }

  const needFrontSection =
    paginate.separateFront && front.length > 0 && !hasAnchor;
  if (needFrontSection) {
    const frontBlocks = front.join('');
    const frontSectPr = stripSectionRefs(templateSectPr, ['footerReference']);
    content = frontBlocks + `<w:p>${pPrXml({ sectPr: frontSectPr }, {})}</w:p>` + bodyXml;
  }

  return { body: content + finalSectPr, finalSectPr };
}

export function splitBodyBlocks(xml) {
  const out = [];
  const re = /<(w:p|w:tbl)[\s>]/g;
  let i = 0;
  while (i < xml.length) {
    re.lastIndex = i;
    const m = re.exec(xml);
    if (!m) break;
    const tag = m[1];
    const start = m.index;
    let depth = 0;
    const tagRe = new RegExp(`<${tag}(?=[\\s>])|</${tag}>`, 'g');
    tagRe.lastIndex = start;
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
    out.push(xml.slice(start, end));
    i = end;
  }
  return out;
}

export function anchorOf(blockXml) {
  if (!/^<w:p[\s>]/.test(blockXml)) return null;
  const text = [...blockXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('').trim();
  const m = /^\{\{\s*(cover|toc|content)\s*\}\}$/.exec(text);
  return m ? m[1] : null;
}

export function stripSectionRefs(sectPr, tags) {
  let out = sectPr;
  for (const tag of tags) out = out.replace(new RegExp(`<w:${tag}\\b[^>]*/>`, 'g'), '');
  out = out.replace(/<w:pgNumType\b[^>]*\/>/g, '');
  return out;
}

export function insertIntoSection(sectPr, fragment) {
  if (!fragment) return sectPr;
  // pgNumType 在 CT_SectPr 里只能出现一次：先删旧的再插
  const cleaned = sectPr.replace(/<w:pgNumType\b[^>]*\/>/g, '');
  // 顺序：... pgMar → pgBorders → lnNumType → pgNumType → cols → ... → docGrid
  const anchors = ['<w:cols', '<w:formProt', '<w:vAlign', '<w:titlePg', '<w:textDirection', '<w:bidi', '<w:rtlGutter', '<w:docGrid', '</w:sectPr>'];
  for (const a of anchors) {
    const idx = cleaned.indexOf(a);
    if (idx > 0) return cleaned.slice(0, idx) + fragment + cleaned.slice(idx);
  }
  return cleaned;
}

export function defaultSectPr(profile) {
  const m = profile.page.margins;
  return `<w:sectPr><w:pgSz w:w="${profile.page.w}" w:h="${profile.page.h}"/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="${m.header}" w:footer="${m.footer}" w:gutter="${m.gutter}"/><w:cols w:space="425" w:num="1"/></w:sectPr>`;
}

// ---------------------------------------------------------------- 页眉页脚 / settings
export async function renderHeaderFooter(ctx) {
  const hf = ctx.profile.headerFooter ?? {};
  const report = {};
  const refs = [];
  if (hf.header && (hf.header.left || hf.header.center || hf.header.right)) {
    const { partName, relId } = await ctx.pkg.ensureHeaderFooter('header');
    const style = ctx.profile.styles[hf.header.style] ?? ctx.profile.styles.header ?? ctx.profile.styles.body;
    const inner = buildHfParagraph(ctx, hf.header, style, ctx.textWidthTwip);
    ctx.pkg.setPart(partName, wrapHf('header', inner));
    ctx.pkg.notePartXml(partName, inner);
    report.header = partName;
    refs.push(`<w:headerReference w:type="default" r:id="${relId}"/>`);
  }
  if (hf.footer && (hf.footer.left || hf.footer.center || hf.footer.right)) {
    const { partName, relId } = await ctx.pkg.ensureHeaderFooter('footer');
    const style = ctx.profile.styles[hf.footer.style] ?? ctx.profile.styles.footer ?? ctx.profile.styles.body;
    const inner = buildHfParagraph(ctx, hf.footer, style, ctx.textWidthTwip);
    ctx.pkg.setPart(partName, wrapHf('footer', inner));
    ctx.pkg.notePartXml(partName, inner);
    report.footer = partName;
    refs.push(`<w:footerReference w:type="default" r:id="${relId}"/>`);
  }
  if (refs.length) addSectionRefs(ctx, refs);
  ctx.hfReport = report;
}

/** 把 header/footer 引用一次性插入最后一个 sectPr（重复调用不会重复插入） */
export function addSectionRefs(ctx, refs) {
  const body = ctx.pkg.bodyXml;
  const closeIdx = body.lastIndexOf('</w:sectPr>');
  if (closeIdx < 0) return;
  const openIdx = body.lastIndexOf('<w:sectPr', closeIdx);
  if (openIdx < 0) return;
  const openEnd = body.indexOf('>', openIdx) + 1;
  const sect = body.slice(openIdx, closeIdx);
  const missing = refs.filter((r) => {
    const kind = /<(w:\w+Reference)/.exec(r)?.[1];
    return !(kind && new RegExp(`<${kind}\\b[^>]*w:type="default"`).test(sect));
  });
  if (!missing.length) return;
  ctx.pkg.bodyXml = body.slice(0, openEnd) + missing.join('') + body.slice(openEnd);
}

export function wrapHf(kind, innerXml) {
  const tag = kind === 'header' ? 'w:hdr' : 'w:ftr';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<${tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${innerXml}</${tag}>`;
}

export function buildHfParagraph(ctx, spec, style, textWidth) {
  const runs = [];
  const font = inheritFont(style);
  const para = { ...(style.inheritStyle ? {} : style.para) };
  if (spec.borderBottom) {
    para.borders = { bottom: { style: 'single', size: spec.borderBottom.size ?? 4, color: spec.borderBottom.color ?? 'BFBFBF', space: spec.borderBottom.space ?? 1 } };
  }
  const seg = (text) => hfTextRuns(String(text), font, ctx);
  if (spec.left && spec.right) {
    para.align = 'left';
    para.tabs = [{ val: 'right', pos: textWidth }];
    runs.push(seg(spec.left), `<w:r>${rPrXml(font)}<w:tab/></w:r>`, seg(spec.right));
  } else if (spec.left) {
    runs.push(seg(spec.left));
  } else if (spec.right) {
    para.align = 'right';
    runs.push(seg(spec.right));
  } else if (spec.center) {
    para.align = 'center';
    runs.push(seg(spec.center));
  }
  return paraXml(runs.join(''), para, {});
}

/** {page} → PAGE 域，{pages} → NUMPAGES 域，{title} 等 → 文本 */
export function hfTextRuns(text, font, ctx) {
  const out = [];
  const re = /\{(page|pages|title|docNo|version|date|author|company)\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(textRunXml(text.slice(last, m.index), font));
    const key = m[1];
    if (key === 'page') out.push(fieldXml(' PAGE ', font, '1'));
    else if (key === 'pages') out.push(fieldXml(' NUMPAGES ', font, '1'));
    else out.push(textRunXml(resolveTokens(`{{ ${key} }}`, ctx), font));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(textRunXml(text.slice(last), font));
  return out.join('');
}

export function patchSettings(ctx) {
  const pkg = ctx.pkg;
  let xml = pkg.settingsXml;
  if (!xml) return;
  if (ctx.profile.toc.updateFieldsOnOpen !== false && ctx.profile.toc.enabled !== false) {
    if (!/<w:updateFields/.test(xml)) {
      const frag = '<w:updateFields w:val="true"/>';
      const anchors = ['<w:compat', '<w:rsids', '<w:mathPr', '<w:themeFontLang', '<w:shapeDefaults', '</w:settings>'];
      let done = false;
      for (const a of anchors) {
        const idx = xml.indexOf(a);
        if (idx > 0) {
          xml = xml.slice(0, idx) + frag + xml.slice(idx);
          done = true;
          break;
        }
      }
      if (done) pkg.setPart('word/settings.xml', xml);
    }
  }
  if (ctx.profile.page.grid === 'none') {
    // 关闭文档网格：避免代码块/表格行高被网格撑开
    if (!/<w:docGrid/.test(xml)) return;
  }
}

export function buildReport(ctx) {
  return {
    warnings: ctx.warnings,
    images: ctx.pkg.rels.filter((r) => r.type.endsWith('/image')).length,
    headerFooter: ctx.hfReport ?? {},
    numbering: /<w:abstractNum /.test(ctx.pkg.numberingXml ?? '') ? 'ok' : 'none',
  };
}
