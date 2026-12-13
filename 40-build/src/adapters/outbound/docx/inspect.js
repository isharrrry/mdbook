/** docx 结构勘察报告：用来判断"这套模板适不适合当模板" */
import JSZip from 'jszip';
import { parseStyles } from './package.js';

export async function inspectDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const read = async (n) => (zip.file(n) ? zip.file(n).async('string') : null);
  const doc = (await read('word/document.xml')) ?? '';
  const stylesXml = (await read('word/styles.xml')) ?? '';
  const numberingXml = (await read('word/numbering.xml')) ?? '';
  const styleMap = parseStyles(stylesXml);
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? doc;

  const paras = [...body.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map((m) => m[0]);
  const styled = paras.filter((p) => /<w:pStyle w:val="/.test(p));
  const styleUse = new Map();
  for (const p of paras) {
    const m = /<w:pStyle w:val="([^"]+)"\/>/.exec(p);
    if (m) styleUse.set(m[1], (styleUse.get(m[1]) ?? 0) + 1);
  }

  // 字号直方图（用于判定"正文号"）
  const sizeHist = new Map();
  for (const m of doc.matchAll(/<w:sz w:val="(\d+)"/g)) sizeHist.set(+m[1], (sizeHist.get(+m[1]) ?? 0) + 1);
  const bodySize = [...sizeHist.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  // 字体
  const fontHist = new Map();
  for (const m of doc.matchAll(/<w:rFonts[^>]*w:eastAsia="([^"]+)"/g)) {
    fontHist.set(m[1], (fontHist.get(m[1]) ?? 0) + 1);
  }
  const eastAsia = [...fontHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, n]) => `${f}×${n}`);

  // 页面
  const sect = [...doc.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].pop()?.[0] ?? '';
  const pgSz = /<w:pgSz[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"/.exec(sect);
  let page = null;
  if (pgSz) {
    const w = +pgSz[1];
    const h = +pgSz[2];
    page = {
      wCm: +(w / 566.929).toFixed(1),
      hCm: +(h / 566.929).toFixed(1),
      orientation: w > h ? 'landscape' : 'portrait',
      marginsCm: (/<w:pgMar[^>]*w:top="(\d+)"[^>]*w:right="(\d+)"[^>]*w:bottom="(\d+)"[^>]*w:left="(\d+)"/.exec(sect) ?? [])
        .slice(1, 5)
        .map((v) => +((+v) / 566.929).toFixed(1)),
    };
  }

  const headingStyles = [...styleMap.values()]
    .filter((s) => s.type === 'paragraph' && (s.outlineLvl !== undefined || /^(heading|标题)\s*\d/i.test(s.name)))
    .map((s) => ({ styleId: s.styleId, name: s.name, outlineLvl: s.outlineLvl, size: s.size, used: styleUse.get(s.styleId) ?? 0 }))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0));

  const headerFooter = Object.keys(zip.files).filter((n) => /word\/(header|footer)\d*\.xml$/.test(n));
  const media = Object.keys(zip.files).filter((n) => /^word\/media\//.test(n));

  return {
    parts: Object.keys(zip.files).filter((n) => !n.endsWith('/')).length,
    paragraphs: paras.length,
    styledParagraphs: styled.length,
    styleCoverage: paras.length ? Math.round((styled.length / paras.length) * 100) : 0,
    tables: (body.match(/<w:tbl>/g) ?? []).length,
    images: (doc.match(/<a:blip /g) ?? []).length,
    mediaFiles: media.length,
    sections: (doc.match(/<w:secPr|<w:sectPr/g) ?? []).length,
    page,
    styleCount: styleMap.size,
    paragraphStyleCount: [...styleMap.values()].filter((s) => s.type === 'paragraph').length,
    headingStyles,
    bodySizePt: bodySize ? bodySize / 2 : null,
    topSizes: [...sizeHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s, n]) => `${s / 2}pt×${n}`),
    eastAsiaFonts: eastAsia,
    numbering: {
      abstractNums: (numberingXml.match(/<w:abstractNum /g) ?? []).length,
      nums: (numberingXml.match(/<w:num /g) ?? []).length,
    },
    hasTocField: /TOC \\o|TOC \\/.test(doc),
    headerFooterParts: headerFooter.length,
    topStyles: [...styleUse.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => `${styleMap.get(id)?.name ?? id}×${n}`),
  };
}

export function formatInspect(r, file) {
  const L = [];
  L.push(`文档: ${file}`);
  L.push(`  规模: ${r.paragraphs} 段 · ${r.tables} 表 · ${r.images} 图（media ${r.mediaFiles}） · ${r.sections} 节 · ${r.parts} 个零件`);
  L.push(`  样式: 定义 ${r.styleCount} 个（段落样式 ${r.paragraphStyleCount}）· pStyle 覆盖率 ${r.styleCoverage}%`);
  if (r.topStyles.length) L.push(`  用得最多的样式: ${r.topStyles.join(', ')}`);
  L.push(`  标题样式: ${r.headingStyles.length ? r.headingStyles.map((h) => `${h.name}[#${h.styleId}](${h.size ? h.size / 2 + 'pt' : '?'}/outline${h.outlineLvl ?? '-'}/${h.used}次)`).join(', ') : '（无）'}`);
  L.push(`  正文字号: ${r.bodySizePt ? r.bodySizePt + 'pt' : '未显式声明'} · 字号分布 ${r.topSizes.join(', ')}`);
  L.push(`  中文字体: ${r.eastAsiaFonts.join(', ') || '（未声明）'}`);
  if (r.page) {
    L.push(`  页面: ${r.page.wCm}×${r.page.hCm}cm ${r.page.orientation === 'landscape' ? '横向' : '纵向'} · 页边距(上右下左) ${r.page.marginsCm.join('/')}cm`);
  }
  L.push(`  编号定义: abstractNum ${r.numbering.abstractNums} / num ${r.numbering.nums} · 目录域: ${r.hasTocField ? '有' : '无'} · 页眉页脚零件: ${r.headerFooterParts}`);
  return L.join('\n');
}
