import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bookToHtml, mdToHtml } from '../src/index.js';
import { bookToDocx, buildBookMarkdown } from '../src/index.js';
import { wordToBook } from '../src/index.js';
import { buildBookModel } from '../src/index.js';
import { validateDocx } from '../src/adapters/outbound/docx/validate.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'mdbook-book-'));
  mkdirSync(join(root, 'content', '02-sub'), { recursive: true });
  writeFileSync(
    join(root, 'content', '01-first.md'),
    `# 第一章\n\n第一章正文。\n\n## 1.1 小节\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n`,
    'utf8',
  );
  writeFileSync(join(root, 'content', '02-sub', '03-third.md'), `# 第二章\n\n第二章正文。\n`, 'utf8');
  writeFileSync(
    join(root, 'book.yaml'),
    `book:\n  id: demo\n  title: 演示书\n  version: V0.1\n  classification: 内部\nparts:\n  - title: 1 开始\n    include: [content/**]\n`,
    'utf8',
  );
  return root;
}

test('book model expands glob and numbers chapters', () => {
  const root = fixture();
  try {
    const book = buildBookModel(join(root, 'book.yaml'));
    assert.equal(book.sections.length, 2);
    assert.equal(book.sections[0].number, '1.1.1');
    assert.equal(book.sections[1].number, '1.2.1');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bookToHtml keeps mermaid source and writes assets', () => {
  const root = fixture();
  try {
    const out = join(root, 'dist', 'index.html');
    const res = bookToHtml({ manifestPath: join(root, 'book.yaml'), output: out, kicker: 'Test' });
    assert.equal(res.sections, 2);
    const html = readFileSync(out, 'utf8');
    assert.match(html, /<pre class="mermaid">/);
    assert.match(html, /mermaid\.min\.js/);
    assert.match(html, /第二章/);
    assert.ok(existsSync(join(root, 'dist', 'assets', 'mermaid.min.js')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('mdToHtml single file', () => {
  const root = fixture();
  try {
    const out = join(root, 'single.html');
    mdToHtml({ input: join(root, 'content', '01-first.md'), output: out, title: '单篇' });
    const html = readFileSync(out, 'utf8');
    assert.match(html, /第一章/);
    assert.match(html, /<pre class="mermaid">/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bookToDocx produces a valid docx and merged md', async () => {
  const root = fixture();
  try {
    const book = buildBookModel(join(root, 'book.yaml'));
    const md = buildBookMarkdown(book, '工作稿');
    assert.match(md, /^# 1 开始/m);
    assert.match(md, /^## 1\.1 content/m);
    const out = join(root, 'book.docx');
    const res = await bookToDocx({ manifestPath: join(root, 'book.yaml'), output: out });
    assert.ok(existsSync(out));
    const check = await validateDocx(res.buffer);
    assert.equal(check.ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('wordToBook imports docx into a md book collection', async () => {
  const root = fixture();
  try {
    const docx = join(root, 'one.docx');
    await bookToDocx({ manifestPath: join(root, 'book.yaml'), output: docx });
    const out = join(root, 'imported');
    const res = await wordToBook({ input: docx, outDir: out, title: '导入书' });
    assert.ok(existsSync(res.manifest));
    const mdFiles = [join(out, 'content', '01-one.md')];
    assert.ok(mdFiles.some((p) => existsSync(p)));
    const text = readFileSync(mdFiles[0], 'utf8');
    assert.match(text, /第一章|1 开始/);
    assert.doesNotMatch(text, /目\s*录/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
