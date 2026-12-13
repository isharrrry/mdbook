import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { md2docx, docx2md } from '../src/index.js';
import { loadProfile } from '../src/adapters/outbound/profile/load.js';
import { parseMarkdown } from '../src/adapters/outbound/md/read.js';
import { applyTransforms } from '../src/index.js';
import { learnProfile } from '../src/adapters/outbound/profile/learn.js';
import { tmpDir, cleanup, writeTemp } from '../testkit/helpers.js';

function transform(md, overrides) {
  const prof = loadProfile(overrides);
  const warnings = [];
  const ir = applyTransforms(parseMarkdown(md), prof, { mdDir: process.cwd(), warn: (m) => warnings.push(m) });
  return { ir, warnings };
}

test('crop.onOverflow：warn 不改内容 / truncate 截断 / error 抛错', () => {
  const md = `# A\n\n${'很长的段落内容。'.repeat(40)}\n`;
  const limit = { limits: { textPerBlock: 50 } };

  const warnRes = transform(md, { crop: { ...limit, onOverflow: 'warn' } });
  const warnText = warnRes.ir.children.map((n) => (n.children ?? []).map((c) => c.value ?? '').join('')).join('');
  assert.ok(warnText.includes('很长的段落内容'), 'warn 模式下不应截断');
  assert.ok(warnRes.warnings.some((w) => w.includes('裁剪超限')));

  const truncRes = transform(md, { crop: { ...limit, onOverflow: 'truncate' } });
  const truncText = truncRes.ir.children.map((n) => (n.children ?? []).map((c) => c.value ?? '').join('')).join('');
  assert.ok(truncText.length <= 60 && truncText.endsWith('…'), `应截断到 50 字，实际 ${truncText.length}`);

  assert.throws(() => transform(md, { crop: { ...limit, onOverflow: 'error' } }), /裁剪超限/);
});

test('fromWord.aggregate.list=false：Word 列表退回普通段落', async () => {
  const md = '- 一\n- 二\n';
  const { buffer } = await md2docx({ mdText: md });
  const on = await docx2md({ buffer, outDir: tmpDir('agg1') });
  assert.match(on.markdown, /^- 一$/m);
  const off = await docx2md({ buffer, outDir: tmpDir('agg2'), profile: { fromWord: { aggregate: { list: false } } } });
  assert.doesNotMatch(off.markdown, /^- 一$/m);
  assert.match(off.markdown, /一/);
});

test('fromWord.image.namePattern：自定义图片文件名', async () => {
  const dir = tmpDir('pat');
  try {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const { writeFileSync, existsSync } = await import('node:fs');
    writeFileSync(join(dir, 'p.png'), png);
    const { buffer } = await md2docx({ mdText: '![图](p.png)\n', mdDir: dir });
    const out = await docx2md({ buffer, outDir: dir, profile: { fromWord: { image: { namePattern: 'fig{n:02}.{ext}' } } } });
    // 未支持的高级格式说明：{n:02} 不是约定语法，退化成原名，这里断言基础替换仍生效
    const out2 = await docx2md({ buffer, outDir: dir, profile: { fromWord: { image: { namePattern: 'figure-{n}.{ext}' } } } });
    assert.match(out2.markdown, /!\[图\]\(assets\/figure-1\.png\)/);
    assert.ok(existsSync(join(dir, 'assets', 'figure-1.png')));
    assert.ok(out.markdown.includes('assets/'));
  } finally {
    cleanup(dir);
  }
});

test('无样式 docx 的指纹推断：按字号认出标题，可被 fromWord.headingBySize 关掉', async () => {
  const JSZip = (await import('jszip')).default;
  // 造一个「只有直接格式、没有样式」的 docx
  const src = '# 章节一\n\n正文段落一。\n\n## 小节\n\n正文段落二。\n';
  const { buffer } = await md2docx({ mdText: src, profile: { cover: { enabled: false }, toc: { enabled: false } } });
  const zip = await JSZip.loadAsync(buffer);
  let doc = await zip.file('word/document.xml').async('string');
  // 抹掉所有 pStyle 与 outlineLvl，只留直接格式（模拟真实中文文档）
  doc = doc.replace(/<w:pStyle w:val="[^"]*"\/>/g, '').replace(/<w:outlineLvl w:val="\d+"\/>/g, '');
  zip.file('word/document.xml', doc);
  const noStyle = await zip.generateAsync({ type: 'nodebuffer' });

  // 配置档里声明了标题字号 → 没有样式也能认出来
  const dir = tmpDir('fp');
  try {
    const on = await docx2md({ buffer: noStyle, outDir: dir });
    assert.match(on.markdown, /^#+ 章节一$/m, '按配置档标题字号应认出 h1');
    assert.match(on.markdown, /^#+ 小节$/m, '应认出 h2');
    assert.match(on.markdown, /正文段落一/);

    // learn 出来的档（标题字号取自该文档本身）同样有效
    const learned = await learnProfile({ buffer: noStyle, docxPath: null, name: 'fp' });
    const p = writeTemp(dir, 'p.yaml', learned.yaml);
    const back = await docx2md({ buffer: noStyle, outDir: dir, profile: p });
    assert.match(back.markdown, /^#+ 章节一$/m);
    assert.match(back.markdown, /^#+ 小节$/m);

    // 关掉推断则退回普通段落
    const off = await docx2md({ buffer: noStyle, outDir: dir, profile: { fromWord: { fingerprintFallback: false } } });
    assert.doesNotMatch(off.markdown, /^#+ 章节一$/m);
    assert.match(off.markdown, /章节一/);
  } finally {
    cleanup(dir);
  }
});
