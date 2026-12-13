import test from 'node:test';
import assert from 'node:assert/strict';
import { md2docx, docx2md, verifyRoundTrip } from '../src/index.js';
import { validateDocx } from '../src/adapters/outbound/docx/validate.js';
import { parseMarkdown } from '../src/adapters/outbound/md/read.js';
import { DEMO_MD, tmpDir, cleanup, writeTemp } from '../testkit/helpers.js';

test('md → docx：产出结构合法（零件齐全 / XML 良构 / 关系可解析 / 编号已定义）', async () => {
  const { buffer } = await md2docx({ mdText: DEMO_MD });
  const v = await validateDocx(buffer);
  assert.equal(v.ok, true, v.errors.join('\n'));
  assert.ok(v.stats.paragraphs > 10);
  assert.equal(v.stats.tables, 1);
  assert.equal(v.stats.sections, 2); // 封面节 + 正文节
});

test('封面 / 目录 / 页眉页脚确实写进了 docx', async () => {
  const JSZip = (await import('jszip')).default;
  const { buffer } = await md2docx({
    mdText: `---\ntitle: 测试文档\nversion: V1.0\ndocNo: T-001\n---\n\n# 一级\n\n正文。\n`,
  });
  const zip = await JSZip.loadAsync(buffer);
  const doc = await zip.file('word/document.xml').async('string');
  assert.match(doc, /mdwordCover_coverTitle/);
  assert.match(doc, /mdwordToc_title/);
  assert.match(doc, /TOC \\o/);
  const footer = await zip.file('word/footer1.xml').async('string');
  assert.match(footer, /PAGE/);
  assert.match(footer, /NUMPAGES/);
  const header = await zip.file('word/header1.xml').async('string');
  assert.match(header, /测试文档/);
  const settings = await zip.file('word/settings.xml').async('string');
  assert.match(settings, /updateFields/);
});

test('docx → md：语义还原（标题/列表/表格/代码/引用/分隔线/警示块）', async () => {
  const { buffer } = await md2docx({ mdText: DEMO_MD });
  const { markdown } = await docx2md({ buffer, outDir: tmpDir('x') });
  assert.match(markdown, /^# 标题一$/m);
  assert.match(markdown, /^## 标题二$/m);
  assert.match(markdown, /^- 列表一$/m);
  assert.match(markdown, /^  - 嵌套一$/m);
  assert.match(markdown, /^1\. 有序一$/m);
  assert.match(markdown, /^> 引用一行$/m);
  assert.match(markdown, /^> \[!WARNING\]$/m);
  assert.match(markdown, /^\| 列 A \|/m);
  assert.match(markdown, /^```js$/m);
  assert.match(markdown, /^---$/m);
  assert.match(markdown, /~~删除~~/);
  assert.match(markdown, /\[链接\]\(https:\/\/example\.com\)/);
});

test('往返幂等：demo.md', async () => {
  const dir = tmpDir('rt');
  try {
    const f = writeTemp(dir, 'demo.md', DEMO_MD);
    const res = await verifyRoundTrip({ input: f });
    assert.equal(res.same, true, res.diff);
  } finally {
    cleanup(dir);
  }
});

test('往返幂等：真实长文档（标题/表格/代码/引用/嵌套列表全覆盖）', async () => {
  const dir = tmpDir('rt-long');
  try {
    // 以前这里读的是 join('..', '软件概要设计.md')——`..` 是仓库外部，只有作者本机上有那个文件，
    // 换台机器必然 ENOENT。夹具改成现场生成的合成长文档，规模相当（约 2100 行 / 90 表 / 90 代码块）。
    const f = writeTemp(dir, 'long.md', buildLongDoc());
    const { same, diff } = await verifyRoundTrip({ input: f });
    assert.equal(same, true, diff);
  } finally {
    cleanup(dir);
  }
});

/** 合成一份"真实规模"的长文档：多级标题、表格、代码块、引用、嵌套列表全覆盖 */
function buildLongDoc(sections = 45) {
  const out = ['---', 'title: 长文档幂等夹具', 'version: V1', '---', ''];
  for (let i = 1; i <= sections; i++) {
    out.push(`# 第 ${i} 章　标题 ${i}`, '');
    for (let j = 1; j <= 2; j++) {
      out.push(`## ${i}.${j}　小节 ${i}-${j}`, '');
      out.push(`正文段落 ${i}-${j}，含 **加粗**、*斜体*、~~删除~~、\`行内代码\` 与 [链接](https://example.com/${i}/${j})。`, '');
      out.push('```js', `function f${i}_${j}(x) {`, `  return x + ${i * j};`, '}', '```', '');
      out.push('> 引用第一行。', '> 引用第二行。', '');
      out.push('- 无序项一', '- 无序项二', '  - 嵌套项 A', '  - 嵌套项 B', '', '1. 有序项一', '2. 有序项二', '');
      out.push('| 编号 | 项目 | 说明 | 数量 |', '| :--- | :--- | :--- | ---: |', `| 1 | A${i} | 说明 ${j} | ${i} |`, `| 2 | B${i} | 说明 ${j} | ${j} |`, '');
    }
  }
  return out.join('\n');
}

test('模板注入：学到配置后生成的 docx 复用模板零件且仍可往返', async () => {
  const { learnProfile } = await import('../src/adapters/outbound/profile/learn.js');
  const dir = tmpDir('tpl');
  try {
    const base = await md2docx({ mdText: DEMO_MD });
    const learned = await learnProfile({ buffer: base.buffer, docxPath: null, name: 'self' });
    const profilePath = writeTemp(dir, 'p.yaml', learned.yaml);
    const out = await md2docx({ mdText: DEMO_MD, profile: profilePath });
    const v = await validateDocx(out.buffer);
    assert.equal(v.ok, true, v.errors.join('\n'));
    assert.ok(learned.review.length > 0);
    assert.ok(learned.review.every((r) => typeof r.confidence === 'number'));
  } finally {
    cleanup(dir);
  }
});

test('畸形输入不崩溃：空 md / 只有空行 / 未闭合强调', async () => {
  for (const md of ['', '\n\n\n', '**未闭合 强调', '# \n\n> \n']) {
    const { buffer } = await md2docx({ mdText: md });
    const v = await validateDocx(buffer);
    assert.equal(v.ok, true, `输入 ${JSON.stringify(md)} → ${v.errors.join('; ')}`);
  }
});

test('parseMarkdown：front matter 与封面变量', () => {
  const ir = parseMarkdown('---\ntitle: T\nversion: V2\ndocNo: D9\n---\n\n# H\n');
  assert.equal(ir.meta.title, 'T');
  assert.equal(ir.meta.version, 'V2');
  assert.equal(ir.meta.docNo, 'D9');
  assert.equal(ir.children[0].depth, 1);
});
