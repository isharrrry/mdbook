/**
 * 书集合 / 单 Markdown → Word（应用层用例）。
 *
 * 做法与书籍仓一致：先合成一份合订 Markdown（篇 H1、章 H2、节 H3），
 * 再交给注入的 md2docx 渲染。这样封面、目录、表格、mermaid 仍走同一套 profile。
 * 依赖（buildBookModel、md2docx）由组合根注入，本层不 import 适配器。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { stripFrontMatter, firstH1 } from './model.js';

function shiftHeadings(md, delta) {
  return md.replace(/^(#{1,6})[ \t]+/gm, (_m, hashes) => {
    const n = Math.min(6, Math.max(1, hashes.length + delta));
    return `${'#'.repeat(n)} `;
  });
}

function removeFirstH1(md) {
  return md.replace(/^#[ \t]+.*(?:\r?\n|$)/m, '');
}

function absolutizeImages(md, sourceDir) {
  return md
    .replace(/(!\[[^\]]*\]\()([^)]+)(\))/g, (all, pre, url, post) => {
      if (/^(?:https?:|data:)/i.test(url)) return all;
      const [p, hash] = url.split('#');
      const abs = resolve(sourceDir, decodeURI(p));
      return `${pre}${abs.replace(/\\/g, '/')}${hash ? `#${hash}` : ''}${post}`;
    })
    .replace(/<img\b([^>]*?)\bsrc="([^"]+)"([^>]*)>/g, (all, pre, url, post) => {
      if (/^(?:https?:|data:)/i.test(url)) return all;
      const abs = resolve(sourceDir, decodeURI(url));
      return `<img${pre}src="${abs.replace(/\\/g, '/')}"${post}>`;
    });
}

export function buildBookMarkdown(book, versionLabel = '工作稿') {
  const lines = [
    '---',
    `title: ${JSON.stringify(book.title)}`,
    `docNo: ${JSON.stringify(book.docNo || '')}`,
    `version: ${JSON.stringify(versionLabel)}`,
    `classification: ${JSON.stringify(book.classification || '内部')}`,
    `company: ${JSON.stringify(book.company || '')}`,
    `date: ${JSON.stringify(book.date || new Date().toISOString().slice(0, 10))}`,
    '---',
    '',
  ];

  for (const part of book.parts) {
    lines.push('<!-- mdword:pagebreak -->', `# ${part.title}`, '');
    if (part.chapters) {
      for (const ch of part.chapters) {
        lines.push(`## ${ch.number} ${ch.title}`, '');
        for (const s of ch.sections) {
          lines.push(`### ${s.number} ${s.title}`, '');
          lines.push(absolutizeImages(shiftHeadings(removeFirstH1(s.md), 2), s.sourceDir).trim(), '');
        }
      }
    } else {
      for (const s of part.sections) {
        lines.push(`## ${s.number} ${s.title}`, '');
        lines.push(absolutizeImages(shiftHeadings(removeFirstH1(s.md), 1), s.sourceDir).trim(), '');
      }
    }
  }
  return lines.join('\n');
}

export function createBookToDocx(ports) {
  const { buildBookModel, md2docx } = ports;

  async function bookToDocx({ manifestPath, output, profile, bookId, version = '工作稿', log }) {
    const book = buildBookModel(manifestPath, { bookId });
    const md = buildBookMarkdown(book, version);
    const out = resolve(output ?? book.manifestPath.replace(/\.ya?ml$/i, '.docx'));
    const res = await md2docx({ mdText: md, output: out, profile, mdDir: book.root, log });
    return { ...res, output: out, markdown: md, book };
  }

  async function mdToDocxText({ input, output, profile, log }) {
    const abs = resolve(input);
    const md = stripFrontMatter(readFileSync(abs, 'utf8'));
    const title = firstH1(md) || abs;
    const res = await md2docx({
      mdText: `---\ntitle: ${JSON.stringify(title)}\n---\n\n${md}`,
      output: output ?? abs.replace(/\.md$/i, '.docx'),
      profile,
      mdDir: dirname(abs),
      log,
    });
    return res;
  }

  return { bookToDocx, buildBookMarkdown, mdToDocxText };
}
