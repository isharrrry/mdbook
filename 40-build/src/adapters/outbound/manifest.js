/**
 * manifest 适配器（出站）：读取并解析 book.yaml。
 * yaml 解析是格式技术，只允许出现在本层；应用层 book/model.js 只消费解析结果。
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import YAML from 'yaml';
import { InputError } from '../../errors.js';

export function loadManifest(manifestPath, { bookId } = {}) {
  const abs = resolve(manifestPath);
  const root = dirname(abs);
  const raw = YAML.parse(readFileSync(abs, 'utf8')) ?? {};
  // 兼容单书 {book, parts} 与书籍仓的多书 {books:{id:{...}}} 两种写法
  let book;
  let parts;
  if (raw.books && typeof raw.books === 'object') {
    const id = bookId ?? Object.keys(raw.books)[0];
    const cfg = raw.books[id];
    if (!cfg) throw new InputError(`manifest 里没有书：${id}`);
    book = { id, ...cfg };
    parts = cfg.parts ?? cfg.chapters ?? [];
  } else {
    book = { id: raw.book?.id ?? basename(root), ...raw.book };
    parts = raw.parts ?? raw.chapters ?? [];
    if (raw.title && !book.title) book.title = raw.title;
  }
  book.title = book.title ?? basename(root);
  book.docNo = book.docNo ?? '';
  book.version = book.version ?? '';
  book.classification = book.classification ?? '内部';
  book.company = book.company ?? '';
  book.date = book.date ?? new Date().toISOString().slice(0, 10);
  if (!Array.isArray(parts) || !parts.length) throw new InputError('manifest 缺少 parts');
  return { manifestPath: abs, root, book, parts, raw };
}
