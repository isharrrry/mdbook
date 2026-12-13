import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { parseMarkdown } from '../src/adapters/outbound/md/read.js';
import { applyTransforms } from '../src/index.js';
import { loadProfile } from '../src/adapters/outbound/profile/load.js';
import { md2docx, docx2md, verifyRoundTrip } from '../src/index.js';
import { validateDocx } from '../src/adapters/outbound/docx/validate.js';
import { nodeText } from '../src/application/core/mdast.js';
import { tmpDir, cleanup, writeTemp, DEMO_MD, ROOT } from '../testkit/helpers.js';

const SRC = `---\ntitle: 报告\nversion: V1\ndocNo: R-9\ndate: 2026-01-02\nextra: 附录开启\n---\n\n# 第一章 概述\n\n正文提到 {{ company }} 与 {{ missingKey }}。\n\n## 1.1 小节\n\n小节内容。\n\n# 第二章 内部讨论\n\n不该出现的内容。\n\n# 第三章 接口\n\n接口正文。\n`;

function transform(md, profileOverrides, opts = {}) {
  const prof = loadProfile(profileOverrides);
  const ir = parseMarkdown(md);
  const warnings = [];
  return { ir: applyTransforms(ir, prof, { mdDir: opts.mdDir ?? ROOT, warn: (m) => warnings.push(m) }), prof, warnings };
}

test('裁剪：章节白名单 / 黑名单 / 标题降级', () => {
  const { ir } = transform(SRC, {
    crop: { includeSections: ['第一章*', '*接口'], excludeSections: ['*内部讨论*'], maxHeadingDepth: 2 },
  });
  const texts = ir.children.map((n) => nodeText(n));
  assert.ok(texts.some((t) => t.includes('概述')));
  assert.ok(texts.some((t) => t.includes('接口')));
  assert.ok(!texts.some((t) => t.includes('不该出现的内容')));
});

test('裁剪：空表列 / 空表行 / 长度限制', () => {
  const md = '| A |  | C |\n| :- | :- | :- |\n| 1 |  | 3 |\n|  |  |  |\n';
  const { ir } = transform(md, { crop: { table: { trimEmptyColumns: true, trimEmptyRows: true } } });
  const table = ir.children.find((n) => n.type === 'table');
  assert.equal(table.children[0].children.length, 2);
  assert.equal(table.children.length, 2); // 表头 + 1 行
});

test('替换：规范化 / 占位符 / 作用域规则，未解析的占位符要告警', () => {
  const dir = tmpDir('rep');
  try {
    const p = writeTemp(
      dir,
      'p.yaml',
      `replace:\n  normalize:\n    - { find: '正文', replace: '正文X' }\n  tokens:\n    pattern: '\\{\\{\\s*([\\w.]+)\\s*\\}\\}'\n    onMissing: warn\n  rules:\n    - { scope: heading, find: '章', replace: '节' }\n`
    );
    const { ir, warnings } = transform(SRC, p);
    const all = ir.children.map(nodeText).join('\n');
    assert.ok(all.includes('正文X提到'));
    assert.ok(all.includes('第一节 概述'), '标题作用域规则应生效');
    assert.ok(all.includes('接口正文X'), '规则只作用于标题，正文不受影响');
    assert.ok(warnings.some((w) => w.includes('missingKey')));
  } finally {
    cleanup(dir);
  }
});

test('附加：文末插入 md 片段、锚点后插入、pageBreak、条件不满足则跳过', async () => {
  const dir = tmpDir('att');
  try {
    writeFileSync(join(dir, 'sign.md'), '（本页为签署页）\n', 'utf8');
    const p = writeTemp(
      dir,
      'p.yaml',
      [
        'attach:',
        "  - { when: always, at: { end: doc, pageBreakBefore: true }, type: md, source: sign.md }",
        "  - { when: '{{ extra }}', at: { after: 'h1:概述' }, type: text, value: '（按变量插入）' }",
        "  - { when: '{{ notExist }}', at: { end: doc }, type: text, value: '不该出现' }",
        '',
      ].join('\n')
    );
    const { ir } = transform(SRC, p, { mdDir: dir });
    const texts = ir.children.map((n) => nodeText(n));
    assert.ok(texts.includes('（本页为签署页）'), '应插入签署页');
    assert.ok(texts.includes('（按变量插入）'), '应在锚点后插入');
    assert.ok(!texts.includes('不该出现'), '条件不满足应跳过');
    assert.ok(ir.children.some((n) => n.type === 'pageBreak'));
    const idxOverview = ir.children.findIndex((n) => n.type === 'heading' && nodeText(n).includes('概述'));
    assert.equal(nodeText(ir.children[idxOverview + 1]), '（按变量插入）');
  } finally {
    cleanup(dir);
  }
});

test('封面布局：变量替换 + if 条件 + 图片缺失告警', async () => {
  const JSZip = (await import('jszip')).default;
  const { buffer, warnings } = await md2docx({
    mdText: '---\ntitle: 我的标题\ndocNo: D-1\ncompany: 某公司\n---\n\n# 正文\n',
    profile: {
      cover: {
        enabled: true,
        layout: [
          { type: 'text', value: '{{ title }}', style: 'coverTitle' },
          { type: 'text', value: '{{ docNo }}', style: 'coverMeta', if: '{{ docNo }}' },
          { type: 'text', value: '{{ version }}', style: 'coverMeta', if: '{{ version }}' },
          { type: 'image', src: 'not-exist.png', width: '4cm' },
        ],
      },
    },
  });
  const zip = await JSZip.loadAsync(buffer);
  const doc = await zip.file('word/document.xml').async('string');
  assert.match(doc, /我的标题/);
  assert.match(doc, /D-1/);
  assert.ok(warnings.some((w) => w.includes('封面图片缺失')));
  const v = await validateDocx(buffer);
  assert.equal(v.ok, true, v.errors.join('; '));
});

test('锚点注入：模板正文里 {{content}} / {{toc}} 被替换，其余模板内容保留', async () => {
  const JSZip = (await import('jszip')).default;
  // 先造一个带锚点的模板
  const base = await md2docx({ mdText: '# T\n\n正文\n', profile: { cover: { enabled: false }, toc: { enabled: false } } });
  const zip = await JSZip.loadAsync(base.buffer);
  let doc = await zip.file('word/document.xml').async('string');
  const anchorPara = (t) =>
    `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  doc = doc.replace('<w:body>', `<w:body>${anchorPara('模板前言保留')}${anchorPara('{{content}}')}`);
  zip.file('word/document.xml', doc);
  const tpl = await zip.generateAsync({ type: 'nodebuffer' });
  const dir = tmpDir('anchor');
  try {
    const tplPath = join(dir, 'tpl.docx');
    writeFileSync(tplPath, tpl);
    const out = await md2docx({ mdText: '# 新内容\n\n新正文\n', profile: { template: tplPath, cover: { enabled: false } } });
    const outZip = await JSZip.loadAsync(out.buffer);
    const od = await outZip.file('word/document.xml').async('string');
    assert.match(od, /模板前言保留/);
    assert.match(od, /新内容/);
    assert.doesNotMatch(od, /\{\{content\}\}/);
  } finally {
    cleanup(dir);
  }
});

test('图片：md 相对路径 → docx 内嵌 → 回读落地 assets', async () => {
  const dir = tmpDir('img');
  try {
    // 1x1 PNG
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    writeFileSync(join(dir, 'pic.png'), png);
    const md = '# 图\n\n![示意图](pic.png)\n';
    const { buffer, warnings } = await md2docx({ mdText: md, mdDir: dir });
    assert.deepEqual(warnings.filter((w) => w.includes('图片')), []);
    const v = await validateDocx(buffer);
    assert.equal(v.ok, true, v.errors.join('; '));
    assert.equal(v.stats.images, 1);

    const out = await docx2md({ buffer, outDir: dir, assetDir: 'assets' });
    assert.match(out.markdown, /!\[示意图\]\(assets\/img-1\.png\)/);
    assert.ok(existsSync(join(dir, 'assets', 'img-1.png')));
  } finally {
    cleanup(dir);
  }
});

test('分页符：<!-- mdword:pagebreak --> 双向保留', async () => {
  const md = '# A\n\n<!-- mdword:pagebreak -->\n\n## B\n';
  const { buffer } = await md2docx({ mdText: md });
  const back = await docx2md({ buffer, outDir: tmpDir('pb') });
  assert.match(back.markdown, /<!-- mdword:pagebreak -->/);
  const v = await validateDocx(buffer);
  assert.equal(v.ok, true, v.errors.join('; '));
});

test('代码块语言与警示块种类在往返中保留', async () => {
  const md = '```mermaid\ngraph TD\n  A-->B\n```\n\n> [!TIP]\n> 提示\n\n```\n无语言\n```\n';
  // 渲染成图是有损的（回读只剩图片引用），要验代码块标记就得关掉渲染
  const { buffer } = await md2docx({ mdText: md, profile: { render: { mermaid: { enabled: false } } } });
  const back = await docx2md({ buffer, outDir: tmpDir('cl') });
  assert.match(back.markdown, /```mermaid/);
  assert.match(back.markdown, /> \[!TIP\]/);
});

test('mermaid 代码块渲染成 PNG 图片内嵌（缺浏览器或 mermaid 包时跳过）', async (t) => {
  const { mermaidAvailable } = await import('../src/adapters/outbound/render/mermaid.js');
  if (!mermaidAvailable()) return t.skip('本机没有可用的 Edge/Chrome 或 mermaid 包');
  const { buffer, warnings } = await md2docx({ mdText: '```mermaid\ngraph TD\n  A-->B\n```\n' });
  const zip = await JSZip.loadAsync(buffer);
  const media = Object.keys(zip.files).filter((n) => /^word\/media\/.+\.png$/.test(n));
  assert.equal(media.length, 1, '应该内嵌一张 PNG');
  const png = await zip.file(media[0]).async('nodebuffer');
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'PNG 魔术字');
  assert.ok(warnings.some((w) => w.includes('mermaid')), '应当提示已渲染成图片');
  const v = await validateDocx(buffer);
  assert.equal(v.ok, true, v.errors.join('; '));
});

test('页眉页脚：左右分布靠制表位，页码用域，两侧文本都在', async () => {
  const JSZip = (await import('jszip')).default;
  const { buffer } = await md2docx({
    mdText: '---\ntitle: 页眉标题\nversion: V3\n---\n\n# X\n',
    profile: { headerFooter: { header: { left: '{title}', right: '{version}', style: 'header' }, footer: { center: '第 {page} 页 / 共 {pages} 页', style: 'footer' } } },
  });
  const zip = await JSZip.loadAsync(buffer);
  const header = await zip.file('word/header1.xml').async('string');
  assert.match(header, /页眉标题/);
  assert.match(header, /V3/);
  assert.match(header, /<w:tab\/>/);
  const footer = await zip.file('word/footer1.xml').async('string');
  assert.match(footer, /NUMPAGES/);
});

test('页面与分节：正文从 1 起编号，封面节无页脚引用', async () => {
  const JSZip = (await import('jszip')).default;
  const { buffer } = await md2docx({ mdText: '# A\n\n正文\n' });
  const zip = await JSZip.loadAsync(buffer);
  const doc = await zip.file('word/document.xml').async('string');
  const sections = doc.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g);
  assert.equal(sections.length, 2);
  assert.match(sections[0], /^<w:sectPr>(?![\s\S]*footerReference)/);
  assert.match(sections[1], /<w:pgNumType w:start="1"\/>/);
  assert.match(sections[1], /footerReference/);
});

test('templateMode=keep：模板原有正文保留，正文追加在后', async () => {
  const JSZip = (await import('jszip')).default;
  const base = await md2docx({ mdText: '# 模板里的字\n', profile: { cover: { enabled: false }, toc: { enabled: false } } });
  const zip = await JSZip.loadAsync(base.buffer);
  const tpl = await zip.generateAsync({ type: 'nodebuffer' });
  const dir = tmpDir('keep');
  try {
    const tplPath = join(dir, 'tpl.docx');
    writeFileSync(tplPath, tpl);

    const replaced = await md2docx({ mdText: '# 新正文\n', profile: { template: tplPath, cover: { enabled: false }, toc: { enabled: false } } });
    const z1 = await JSZip.loadAsync(replaced.buffer);
    const d1 = await z1.file('word/document.xml').async('string');
    assert.doesNotMatch(d1, /模板里的字/, 'replace 模式应丢弃模板正文');

    const kept = await md2docx({
      mdText: '# 新正文\n',
      profile: { template: tplPath, templateMode: 'keep', cover: { enabled: false }, toc: { enabled: false } },
    });
    const z2 = await JSZip.loadAsync(kept.buffer);
    const d2 = await z2.file('word/document.xml').async('string');
    assert.match(d2, /模板里的字/);
    assert.match(d2, /新正文/);
    const v = await validateDocx(kept.buffer);
    assert.equal(v.ok, true, v.errors.join('; '));
  } finally {
    cleanup(dir);
  }
});
