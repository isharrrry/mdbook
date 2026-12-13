/**
 * docx 包（zip）读写与零件管理：
 *  rels / media / contentTypes / numbering / header-footer 的增删都收敛在这里。
 * 写出的所有 XML 都必须能通过 checkWellFormed()。
 */
import JSZip from 'jszip';
import path from 'node:path';
import { esc, escAttr } from './xml.js';

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
};

/** 关系目标 → 包内零件路径（Target 可能是 "media/x.png"、"../customXml/x.xml" 或 "/word/x.xml"） */
export function resolveRelTarget(target) {
  const posix = target.replace(/\\/g, '/');
  if (posix.startsWith('/')) return posix.slice(1);
  return path.posix.normalize(path.posix.join('word', posix));
}

/** 早期校验：把"不是 docx"讲清楚，而不是抛 JSZip 的底层错误 */
export function assertDocxBuffer(buf) {
  if (!buf || !buf.length) throw new Error('docx 内容为空');
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    if (buf[0] === 0xd0 && buf[1] === 0xcf) {
      throw new Error(
        '这是 Word 97-2003 的 .doc 二进制格式：docx2md 可以提取纯文本，' +
          '但解析样式/表格需要先「另存为 .docx」（或用 LibreOffice 批量转换）'
      );
    }
    throw new Error('输入不是有效的 docx（zip）文件');
  }
}

export const REL_TYPE = {
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  numbering: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
  settings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
  header: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
};

export const CT = {
  doc: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
  numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  settings: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  header: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
  footer: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
  bmp: 'image/bmp',
};

export class DocxPackage {
  constructor(zip) {
    this.zip = zip;
    this.parts = new Map();
    this.rels = []; // {id, type, target, mode}
    this.changedRels = false;
  }

  static async fromBuffer(buf) {
    assertDocxBuffer(buf);
    const zip = await JSZip.loadAsync(buf);
    const pkg = new DocxPackage(zip);
    await pkg.load();
    return pkg;
  }

  static async fromZip(zip) {
    const pkg = new DocxPackage(zip);
    await pkg.load();
    return pkg;
  }

  async load() {
    this.docXml = await this.text('word/document.xml');
    this.stylesXml = (await this.text('word/styles.xml')) ?? '';
    this.numberingXml = (await this.text('word/numbering.xml')) ?? null;
    this.settingsXml = (await this.text('word/settings.xml')) ?? '';
    this.contentTypes = (await this.text('[Content_Types].xml')) ?? '';
    const relsXml = (await this.text('word/_rels/document.xml.rels')) ?? '';
    this.rels = parseRels(relsXml);
    this.docRelsXml = relsXml;
  }

  async text(name) {
    const f = this.zip.file(name);
    if (!f) return null;
    return f.async('string');
  }

  async buf(name) {
    const f = this.zip.file(name);
    if (!f) return null;
    return f.async('nodebuffer');
  }

  exists(name) {
    return !!this.zip.file(name);
  }

  setPart(name, content) {
    this.zip.file(name, content);
    this.changedRels = true;
  }

  // ---------------------------------------------------------------- rels
  maxRelNum() {
    let max = 0;
    for (const r of this.rels) {
      const m = /^rId(\d+)$/.exec(r.id);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return max;
  }

  nextRelId() {
    this._relCounter = (this._relCounter ?? this.maxRelNum()) + 1;
    return `rId${this._relCounter}`;
  }

  addRel(type, target, mode) {
    const id = this.nextRelId();
    this.rels.push({ id, type, target, mode });
    this.changedRels = true;
    return id;
  }

  findRelByTarget(substr) {
    return this.rels.find((r) => r.target.includes(substr));
  }

  relById(id) {
    return this.rels.find((r) => r.id === id);
  }

  saveRels() {
    const body = this.rels
      .map(
        (r) =>
          `<Relationship Id="${r.id}" Type="${r.type}" Target="${escAttr(r.target)}"${
            r.mode ? ` TargetMode="${r.mode}"` : ''
          }/>`
      )
      .join('');
    this.setPart(
      'word/_rels/document.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`
    );
  }

  // ---------------------------------------------------------------- media
  addImageBuffer(buffer, ext) {
    const mediaExt = ext.replace(/^\./, '').toLowerCase();
    let n = 1;
    while (this.exists(`word/media/image${n}.${mediaExt}`)) n++;
    const name = `image${n}.${mediaExt}`;
    this.setPart(`word/media/${name}`, buffer);
    const relId = this.addRel(REL_TYPE.image, `media/${name}`);
    this.ensureContentTypeOverride(`/word/media/${name}`, CT[mediaExt] ?? CT.png);
    return { relId, name, path: `word/media/${name}` };
  }

  addHyperlinkRel(url) {
    const existing = this.rels.find((r) => r.type === REL_TYPE.hyperlink && r.target === url);
    if (existing) return existing.id;
    return this.addRel(REL_TYPE.hyperlink, url, 'External');
  }

  // ---------------------------------------------------------------- content types
  ensureContentTypeOverride(partName, contentType) {
    if (!this.contentTypes) return;
    if (this.contentTypes.includes(`PartName="${partName}"`)) return;
    const piece = `<Override PartName="${escAttr(partName)}" ContentType="${contentType}"/>`;
    this.contentTypes = this.contentTypes.replace('</Types>', `${piece}</Types>`);
    this.setPart('[Content_Types].xml', this.contentTypes);
  }

  // ---------------------------------------------------------------- 零件创建
  ensureNumberingPart() {
    if (this.numberingXml != null) return;
    this.numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="${NS.w}"></w:numbering>`;
    this.setPart('word/numbering.xml', this.numberingXml);
    this.addRel(REL_TYPE.numbering, 'numbering.xml');
    this.ensureContentTypeOverride('/word/numbering.xml', CT.numbering);
  }

  async ensureHeaderFooter(kind) {
    // 返回 { relId, partName }
    const isHeader = kind === 'header';
    const tag = isHeader ? 'headerReference' : 'footerReference';
    // 属性顺序不固定（WPS 生成的文档常把 r:id 写在 w:type 之前），两种顺序都要认，
    // 否则会误判「模板没有页眉页脚」而新建一个没人引用的孤儿零件。
    const m =
      new RegExp(`<w:${tag} w:type="default" r:id="([^"]+)"`).exec(this.docXml) ??
      new RegExp(`<w:${tag} r:id="([^"]+)" w:type="default"`).exec(this.docXml);
    if (m) {
      const rel = this.relById(m[1]);
      if (rel) return { relId: m[1], partName: `word/${rel.target.replace(/^\/?word\//, '')}` };
    }
    let n = 1;
    while (this.exists(`word/${kind}${n}.xml`)) n++;
    const partName = `word/${kind}${n}.xml`;
    this.setPart(partName, this.emptyHeaderFooterXml(kind));
    const relId = this.addRel(isHeader ? REL_TYPE.header : REL_TYPE.footer, `${kind}${n}.xml`);
    this.ensureContentTypeOverride(`/${partName}`, isHeader ? CT.header : CT.footer);
    return { relId, partName };
  }

  emptyHeaderFooterXml(kind) {
    const tag = kind === 'header' ? 'w:hdr' : 'w:ftr';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<${tag} xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:p/></${tag}>`;
  }

  async toBuffer() {
    this.saveRels();
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }

  /**
   * 模板复用时，把「借来但用不到」的图片剔掉：
   * 只保留 document.xml 与各 header/footer 实际引用的 image 关系及其媒体文件。
   * 这样用一份 8MB 的真实文档当模板，产出不会凭空胖 8MB。
   */
  async pruneUnusedMedia() {
    const hfParts = Object.keys(this.zip.files).filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n));
    const referenced = new Set();
    const collect = (xml) => {
      for (const m of xml.matchAll(/r:(?:id|embed|link)="([^"]+)"/g)) referenced.add(m[1]);
    };
    collect(this.docXml);
    for (const part of hfParts) {
      const xml = this._cachedText?.[part] ?? (await this.text(part));
      if (xml) collect(xml);
    }
    const dropped = [];
    const keep = [];
    for (const r of this.rels) {
      if (!r.type.endsWith('/image') || referenced.has(r.id)) {
        keep.push(r);
        continue;
      }
      const part = resolveRelTarget(r.target);
      if (this.zip.file(part)) {
        this.zip.remove(part);
        dropped.push(part);
      }
    }
    this.rels = keep;
    return dropped;
  }

  /** 把 header/footer 内容登记到缓存，供 pruneUnusedMedia 判断引用 */
  notePartXml(name, xml) {
    this._cachedText = this._cachedText ?? {};
    this._cachedText[name] = xml;
  }

  get bodyXml() {
    const m = /<w:body>([\s\S]*)<\/w:body>/.exec(this.docXml);
    return m ? m[1] : '';
  }

  set bodyXml(xml) {
    this.docXml = this.docXml.replace(/(<w:body>)[\s\S]*(<\/w:body>)/, `$1${xml}$2`);
    this.setPart('word/document.xml', this.docXml);
  }
}

export function parseRels(xml) {
  const out = [];
  const re = /<Relationship\s+([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const id = /Id="([^"]+)"/.exec(attrs)?.[1];
    const type = /Type="([^"]+)"/.exec(attrs)?.[1];
    const target = /Target="([^"]+)"/.exec(attrs)?.[1];
    const mode = /TargetMode="([^"]+)"/.exec(attrs)?.[1];
    if (id) out.push({ id, type, target, mode });
  }
  return out;
}

/** 内置空骨架 docx（无模板时使用）：只含必需零件 */
export async function createSkeletonPackage(profile) {
  const zip = new JSZip();
  const m = profile.page.margins;
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="${CT.doc}"/><Override PartName="/word/styles.xml" ContentType="${CT.styles}"/><Override PartName="/word/settings.xml" ContentType="${CT.settings}"/></Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_TYPE.officeDocument}" Target="word/document.xml"/></Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_TYPE.styles}" Target="styles.xml"/><Relationship Id="rId2" Type="${REL_TYPE.settings}" Target="settings.xml"/></Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}"><w:body><w:sectPr><w:pgSz w:w="${profile.page.w}" w:h="${profile.page.h}"/><w:pgMar w:top="${m.top}" w:right="${m.right}" w:bottom="${m.bottom}" w:left="${m.left}" w:header="${m.header}" w:footer="${m.footer}" w:gutter="${m.gutter}"/><w:cols w:space="425" w:num="1"/>${profile.page.grid === 'none' ? '' : '<w:docGrid w:type="lines" w:linePitch="312"/>'}</w:sectPr></w:body></w:document>`
  );
  zip.file('word/styles.xml', skeletonStyles(profile));
  zip.file(
    'word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${NS.w}"><w:defaultTabStop w:val="420"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`
  );
  const pkg = await DocxPackage.fromZip(zip);
  return pkg;
}

function skeletonStyles(profile) {
  const f = profile.styles.body?.font ?? {};
  const headingStyles = [1, 2, 3, 4, 5, 6]
    .map((d) => {
      const s = profile.styles[`h${d}`];
      const font = s?.font ?? {};
      const para = s?.para ?? {};
      return `<w:style w:type="paragraph" w:styleId="Heading${d}"><w:name w:val="heading ${d}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${para.spaceBefore ?? 240}" w:after="${para.spaceAfter ?? 120}"/><w:outlineLvl w:val="${d - 1}"/></w:pPr><w:rPr>${
        font.bold ? '<w:b/>' : ''
      }<w:sz w:val="${font.size ?? 21}"/></w:rPr></w:style>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${NS.w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${escAttr(
    f.ascii ?? 'Times New Roman'
  )}" w:hAnsi="${escAttr(f.ascii ?? 'Times New Roman')}" w:eastAsia="${escAttr(
    f.eastAsia ?? '宋体'
  )}" w:cs="Times New Roman"/><w:sz w:val="${f.size ?? 21}"/><w:szCs w:val="${f.size ?? 21}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headingStyles}</w:styles>`;
}

/**
 * 在 styles.xml 里追加自定义段落/字符样式（不覆盖已有同 id 样式）。
 * styles: [{ styleId, name, type='paragraph', basedOn, pPr, rPr }]
 * 返回真正被写入的 styleId 集合。
 */
export function appendStyles(pkg, styles) {
  let xml = pkg.stylesXml;
  if (!xml) return new Set();
  const added = new Set();
  for (const s of styles) {
    if (new RegExp(`w:styleId="${s.styleId}"`).test(xml)) {
      added.add(s.styleId);
      continue;
    }
    const body =
      `<w:style w:type="${s.type ?? 'paragraph'}" w:styleId="${s.styleId}">` +
      `<w:name w:val="${escAttr(s.name ?? s.styleId)}"/>` +
      (s.basedOn ? `<w:basedOn w:val="${s.basedOn}"/>` : '') +
      (s.type === 'character' || !s.type ? '' : '<w:qFormat/>') +
      (s.pPr ?? '') +
      (s.rPr ?? '') +
      `</w:style>`;
    xml = xml.replace('</w:styles>', `${body}</w:styles>`);
    added.add(s.styleId);
  }
  pkg.stylesXml = xml;
  pkg.setPart('word/styles.xml', xml);
  return added;
}

/** 读 styles.xml：styleId → { name, basedOn, type, outlineLvl, sz, bold } */
export function parseStyles(xml) {
  const map = new Map();
  if (!xml) return map;
  const re = /<w:style\s([^>]*)>([\s\S]*?)<\/w:style>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const body = m[2];
    const styleId = /w:styleId="([^"]+)"/.exec(attrs)?.[1];
    if (!styleId) continue;
    map.set(styleId, {
      styleId,
      type: /w:type="([^"]+)"/.exec(attrs)?.[1] ?? 'paragraph',
      name: decodeXml(/<w:name w:val="([^"]*)"/.exec(body)?.[1] ?? styleId),
      basedOn: /<w:basedOn w:val="([^"]+)"/.exec(body)?.[1],
      outlineLvl: num(/<w:outlineLvl w:val="(-?\d+)"/.exec(body)?.[1]),
      size: num(/<w:sz w:val="(\d+)"/.exec(body)?.[1]),
      bold: /<w:b\/>|<w:b w:val="(1|true|on)"/.test(body),
      italic: /<w:i\/>|<w:i w:val="(1|true|on)"/.test(body),
      color: /<w:color w:val="([0-9A-Fa-f]{6})"/.exec(body)?.[1],
      pPrXml: /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(body)?.[1] ?? '',
      rPrXml: /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(body)?.[1] ?? '',
    });
  }
  return map;
}

const num = (v) => (v === undefined ? undefined : parseInt(v, 10));
export function decodeXml(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}
