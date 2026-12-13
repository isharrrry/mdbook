/**
 * 公共 API 契约测试（对应规范验收项 V4）：
 * 只允许 import 包出口 src/index.js，跑通六个转换方向的冒烟路径。
 * 作用：把对外 12 个导出名锁死——内部再怎么分层重构，这个文件必须保持全绿。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 唯一允许的入口：包出口（组合根）
import * as api from '../src/index.js';

/** 一份覆盖标题/列表/表格/代码块的合成 Markdown */
const SAMPLE = [
  '# 标题一',
  '',
  '正文段落。',
  '',
  '- 项目一',
  '- 项目二',
  '',
  '| a | b |',
  '| :-- | :-- |',
  '| 1 | 2 |',
  '',
  '```js',
  'const x = 1;',
  '```',
  '',
].join('\n');

test('公共 API：约定的导出名一个不缺', () => {
  const names = [
    'md2docx', 'docx2md', 'verifyRoundTrip',
    'mdToHtml', 'bookToHtml', 'bookToDocx', 'wordToBook',
    'loadManifest', 'buildBookModel',
    'learnProfile', 'loadProfile',
    'parseMarkdown', 'irToMarkdown', 'applyTransforms',
    'markdownToDocx', 'docxToMarkdown',
  ];
  for (const n of names) {
    assert.equal(typeof api[n], 'function', `导出 ${n} 缺失或不是函数`);
  }
});

test('公共 API：md → docx → md 走通（图片外的核心结构保留）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdbook-api-'));
  const md = join(dir, 'a.md');
  writeFileSync(md, SAMPLE, 'utf8');
  const docx = join(dir, 'a.docx');
  await api.md2docx({ input: md, output: docx, log: () => {} });
  assert.ok(existsSync(docx), '应生成 docx');
  const back = join(dir, 'b.md');
  await api.docx2md({ input: docx, output: back, log: () => {} });
  const t = readFileSync(back, 'utf8');
  assert.match(t, /标题一/, '标题应回读');
  assert.match(t, /^\| a\s+\| b\s+\|$/m, '表格应回读（列宽回读带填充空格）');
  assert.match(t, /const x = 1/, '代码块应回读');
});

test('公共 API：md → html 与书集合两条路走通', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdbook-api2-'));
  const md = join(dir, 'a.md');
  writeFileSync(md, SAMPLE, 'utf8');
  api.mdToHtml({ input: md, output: join(dir, 'a.html') });
  assert.ok(existsSync(join(dir, 'a.html')), '应生成单文件 HTML');

  // 书集合：用包内自带合成示例（manifest 与 content 都在 examples/book/）
  const bookYaml = join(import.meta.dirname, '..', 'examples', 'book', 'book.yaml');
  api.bookToHtml({ manifestPath: bookYaml, output: join(dir, 'index.html') });
  assert.ok(existsSync(join(dir, 'index.html')), '应生成书首页');
  await api.bookToDocx({ manifestPath: bookYaml, output: join(dir, 'book.docx'), log: () => {} });
  assert.ok(existsSync(join(dir, 'book.docx')), '应生成合订 docx');
});
