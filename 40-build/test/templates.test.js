import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import JSZip from 'jszip';
import { md2docx } from '../src/index.js';
import { loadProfile } from '../src/adapters/outbound/profile/load.js';
import { inspectDocx } from '../src/adapters/outbound/docx/inspect.js';
import { validateDocx } from '../src/adapters/outbound/docx/validate.js';
import { tmpDir, cleanup, writeTemp } from '../testkit/helpers.js';

test('extends：变体档继承基底档，只覆盖声明的键', () => {
  const dir = tmpDir('ext');
  try {
    writeTemp(dir, 'base.yaml', 'styles:\n  body: { font: { size: "12pt" } }\n  h1: { font: { size: "18pt" }, para: { outlineLvl: 0 } }\n');
    const child = writeTemp(dir, 'child.yaml', 'extends: base.yaml\nstyles:\n  body: { font: { size: "10.5pt" } }\n');
    const p = loadProfile(child);
    assert.equal(p.styles.body.font.size, 21, '子档覆盖生效（10.5pt→21）');
    assert.equal(p.styles.h1.font.size, 36, '基底档的其它键保留');
    assert.equal(p.styles.h1.para.outlineLvl, 0);
  } finally {
    cleanup(dir);
  }
});

test('extends：循环引用要报错而不是死循环', () => {
  const dir = tmpDir('ext2');
  try {
    writeTemp(dir, 'a.yaml', 'extends: b.yaml\n');
    const b = writeTemp(dir, 'b.yaml', 'extends: a.yaml\n');
    assert.throws(() => loadProfile(b), /循环引用/);
  } finally {
    cleanup(dir);
  }
});

test('模板媒体裁剪：模板里没用到的图片不会带进产物', async () => {
  const dir = tmpDir('media');
  try {
    // 造一个带图片的「模板」
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'pic.png'), png);
    const tplRes = await md2docx({
      mdText: '# 模板内容\n\n![模板里的图](pic.png)\n',
      mdDir: dir,
      profile: { cover: { enabled: false }, toc: { enabled: false } },
    });
    const tplPath = join(dir, 'tpl.docx');
    writeFileSync(tplPath, tplRes.buffer);

    // 用这个模板转一份没有图片的文档
    const out = await md2docx({
      mdText: '# 新文档\n\n没有图片。\n',
      profile: { template: tplPath, cover: { enabled: false }, toc: { enabled: false } },
    });
    const zip = await JSZip.loadAsync(out.buffer);
    const media = Object.keys(zip.files).filter((n) => n.startsWith('word/media/') && !n.endsWith('/'));
    assert.equal(media.length, 0, `未引用的媒体应被剔除，实际还有 ${media.join(',')}`);
    assert.ok(out.report.droppedMedia.length >= 1, '报告里要说明剔除了几个');
    const v = await validateDocx(out.buffer);
    assert.equal(v.ok, true, v.errors.join('; '));

    // 显式要求保留时可以关掉裁剪
    const kept = await md2docx({
      mdText: '# 新文档\n',
      profile: { template: tplPath, keepTemplateMedia: true, cover: { enabled: false }, toc: { enabled: false } },
    });
    const zip2 = await JSZip.loadAsync(kept.buffer);
    assert.equal(Object.keys(zip2.files).filter((n) => n.startsWith('word/media/') && !n.endsWith('/')).length, 1);
  } finally {
    cleanup(dir);
  }
});

test('配置档顶层 vars：覆盖封面/页眉变量（无 front matter 的 md 也能填）', async () => {
  const zipOf = async (buf) => (await import('jszip')).default.loadAsync(buf);
  const plain = await md2docx({ mdText: '# 章标题\n\n正文\n' });
  const z1 = await zipOf(plain.buffer);
  const d1 = await z1.file('word/document.xml').async('string');
  assert.match(d1, /章标题/, '默认用首个一级标题当文档标题');

  const overridden = await md2docx({
    mdText: '# 章标题\n\n正文\n',
    profile: { vars: { title: '另起的文档名', docNo: 'DOC-7' } },
  });
  const z2 = await zipOf(overridden.buffer);
  const d2 = await z2.file('word/document.xml').async('string');
  assert.match(d2, /另起的文档名/);
  assert.match(d2, /DOC-7/);
  assert.ok(!overridden.warnings.some((w) => w.includes('vars')), 'vars 不应触发未知键告警');
  const v = await validateDocx(overridden.buffer);
  assert.equal(v.ok, true, v.errors.join('; '));
});

test('inspect 报告关键指标（标题样式/正文字号/页面方向/目录域）', async () => {
  const { buffer } = await md2docx({ mdText: '# 一级\n\n正文\n\n## 二级\n\n正文\n' });
  const r = await inspectDocx(buffer);
  assert.equal(r.paragraphs > 3, true);
  assert.equal(r.page.orientation, 'portrait');
  assert.match(`${r.page.wCm}`, /^21/);
  assert.equal(r.bodySizePt, 10.5);
  assert.ok(r.headingStyles.length >= 2);
  assert.equal(r.hasTocField, true);
});
