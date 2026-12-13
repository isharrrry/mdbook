/** docx 自检：零件齐全性、XML 良构性、关系引用可解析、必备结构存在 */
import JSZip from 'jszip';
import { checkWellFormed } from './xml.js';
import { resolveRelTarget } from './package.js';

const REQUIRED_PARTS = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'];

export async function validateDocx(buffer) {
  const errors = [];
  const warnings = [];
  // 损坏/非 zip 的输入也要走「校验失败」契约（exit 3），而不是抛裸 JSZip 异常（exit 1）
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (e) {
    return {
      ok: false,
      errors: [`无法解包 docx（不是有效的 zip 文件）: ${e?.message ?? e}`],
      warnings,
      stats: { parts: 0, xmlParts: 0, paragraphs: 0, tables: 0, images: 0, sections: 0, rels: 0 },
    };
  }

  for (const p of REQUIRED_PARTS) if (!zip.file(p)) errors.push(`缺少必需零件 ${p}`);

  const xmlParts = Object.keys(zip.files).filter((n) => /\.(xml|rels)$/.test(n));
  for (const p of xmlParts) {
    const content = await zip.file(p).async('string');
    for (const err of checkWellFormed(content)) errors.push(`${p}: ${err}`);
  }

  const doc = (await zip.file('word/document.xml')?.async('string')) ?? '';
  const relsXml = (await zip.file('word/_rels/document.xml.rels')?.async('string')) ?? '';
  const relIds = new Set([...relsXml.matchAll(/Id="([^"]+)"/g)].map((m) => m[1]));

  const referenced = new Set([...doc.matchAll(/r:(?:id|embed)="([^"]+)"/g)].map((m) => m[1]));
  for (const r of referenced) if (!relIds.has(r)) errors.push(`document.xml 引用了不存在的 rel: ${r}`);

  // rels 指向的零件必须存在（TargetMode=External 的外部链接不在此列）
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const attrs = m[1];
    const target = /Target="([^"]+)"/.exec(attrs)?.[1];
    if (!target) continue;
    if (/TargetMode="External"/.test(attrs)) continue;
    const part = resolveRelTarget(target);
    if (!zip.file(part)) errors.push(`rels 指向缺失零件: ${part}`);
  }

  // 编号引用必须有对应定义
  const numbering = (await zip.file('word/numbering.xml')?.async('string')) ?? '';
  const numIds = new Set([...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => m[1]));
  const usedNums = new Set([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]));
  for (const n of usedNums) if (n !== '0' && !numIds.has(n)) errors.push(`段落引用了未定义的编号 numId=${n}`);

  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? '';
  if (!body.trim()) errors.push('document.xml 的 body 为空');
  else if (!/<w:sectPr[\s\S]*?<\/w:sectPr>\s*$/.test(body.trim())) warnings.push('body 末尾没有 sectPr（页面设置将使用默认值）');
  if (/<w:p\b[^>]*>\s*<\/w:p>/.test(doc) === false && !doc.includes('<w:p')) errors.push('document.xml 中没有任何段落');

  // 节属性里的单例元素只能出现一次（重复会让 Word 认为文件损坏）
  for (const sect of doc.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)) {
    for (const tag of ['pgSz', 'pgMar', 'pgNumType', 'cols', 'docGrid', 'headerReference', 'footerReference']) {
      const n = (sect[0].match(new RegExp(`<w:${tag}\\b`, 'g')) ?? []).length;
      if (tag.endsWith('Reference') ? n > 3 : n > 1) errors.push(`sectPr 中 <w:${tag}> 出现 ${n} 次`);
    }
  }

  const tblDepth = checkTableNesting(doc);
  if (tblDepth) warnings.push('存在嵌套表格，回读时会被拍平');

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      parts: Object.keys(zip.files).filter((n) => !n.endsWith('/')).length,
      xmlParts: xmlParts.length,
      paragraphs: (doc.match(/<w:p[ >]/g) ?? []).length,
      tables: (doc.match(/<w:tbl>/g) ?? []).length,
      images: (doc.match(/<a:blip /g) ?? []).length,
      sections: (doc.match(/<w:sectPr/g) ?? []).length,
      rels: relIds.size,
    },
  };
}

function checkTableNesting(doc) {
  const tbls = [...doc.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)];
  return tbls.some((m) => /<w:tbl>/.test(m[0].replace(/^<w:tbl>/, '')));
}
