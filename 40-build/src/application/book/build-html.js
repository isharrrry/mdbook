/**
 * 书集合 / 单 Markdown → HTML（应用层用例）。
 *
 * 编排职责：读输入、建书模型、定输出路径；
 * marked 渲染与书壳装配在 adapters/outbound/html/render.js（经端口注入）。
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { stripFrontMatter, firstH1, cleanTitle } from './model.js';

export function createBookToHtml(ports) {
  const { buildBookModel, renderBook } = ports;

  function bookToHtml({ manifestPath, output, bookId, kicker = 'Markdown Book' }) {
    const book = buildBookModel(manifestPath, { bookId });
    const outFile = output
      ? (output.toLowerCase().endsWith('.html') ? resolve(output) : join(resolve(output), 'index.html'))
      : join(book.root, 'book.html');
    return renderBook(book, outFile, kicker);
  }

  function mdToHtml({ input, output, title, kicker = 'Markdown' }) {
    const abs = resolve(input);
    const md = stripFrontMatter(readFileSync(abs, 'utf8'));
    const h1 = cleanTitle(firstH1(md) || basename(abs, '.md'));
    const section = {
      id: 'sec-1',
      file: abs,
      sourceDir: dirname(abs),
      md,
      title: h1,
      number: '1',
      chapterTitle: '',
      chapterNumber: null,
      partTitle: '',
      placeholder: /\[!WARNING\]\s*当前状态：占位/.test(md),
    };
    const book = {
      root: dirname(abs),
      book: { title: title || h1, version: '工作稿', classification: '内部', date: new Date().toISOString().slice(0, 10) },
      title: title || h1,
      version: '工作稿',
      classification: '内部',
      date: new Date().toISOString().slice(0, 10),
      parts: [{ title: '', number: '1', chapters: null, sections: [section] }],
      sections: [section],
      placeholderCount: section.placeholder ? 1 : 0,
    };
    const outFile = output ? resolve(output) : abs.replace(/\.md$/i, '.html');
    return renderBook(book, outFile, kicker);
  }

  return { bookToHtml, mdToHtml };
}
