/**
 * CLI book 子命令 handler（入站适配器）：manifest 命令的协议转换。
 * 能力经 createBookCommands(api) 注入，本层不直接 import 出站适配器。
 */
import { existsSync } from 'node:fs';
import { parseArgs } from './args.js';
import { BOOK_USAGE } from './usage.js';

export function createBookCommands(api) {
  const { wordToBook, buildBookModel, bookToHtml, bookToDocx, updateWordFields, fail } = api;

  const log = (m) => console.log(m);

  async function runBook(rest) {
    const sub = rest[0];
    const args = parseArgs(rest.slice(1));
    const manifest = args._[0] ?? args.m ?? args.manifest;
    const bookId = args.book;
    const profile = args.p ?? args.profile ?? args._[2];

    if (!sub || sub === 'help' || args.help || args.h) {
      console.log(BOOK_USAGE);
      return;
    }

    if (sub === 'import') {
      const input = args._[0] ?? args.i ?? args.input;
      if (!input) return fail('book import 缺少输入目录或 .docx');
      const outDir = args.o ?? args.out ?? args.output ?? 'book';
      const res = await wordToBook({ input, outDir, title: args.title, profile, log });
      log(`✔ 导入 ${res.chapters.length} 份 Word → ${res.manifest}`);
      for (const c of res.chapters) log(`  · ${c.file}（图片 ${c.assets.length} 张）`);
      return;
    }

    if (!manifest) return fail(`book ${sub} 缺少 book.yaml`);

    if (sub === 'check') {
      const book = buildBookModel(manifest, { bookId });
      const missing = book.sections.filter((s) => !existsSync(s.file));
      log(`ℹ ${book.title}: ${book.parts.length} 篇 / ${book.sections.length} 节 / ${book.placeholderCount} 个占位`);
      if (missing.length) {
        for (const s of missing) console.log(`✘ 缺少 ${s.file}`);
        process.exitCode = 1;
      } else {
        log('✔ 文件齐全');
      }
      return;
    }

    if (sub === 'html') {
      const res = bookToHtml({
        manifestPath: manifest,
        output: args.o ?? args.output,
        bookId,
      });
      log(`✔ 生成 ${res.outFile} （${res.sections} 节${res.placeholders ? `，${res.placeholders} 个占位` : ''}）`);
      return;
    }

    if (sub === 'docx') {
      const res = await bookToDocx({
        manifestPath: manifest,
        output: args.o ?? args.output,
        bookId,
        profile,
        version: args.version ?? '工作稿',
      });
      log(`✔ 生成 ${res.output} （${(res.buffer.length / 1024).toFixed(1)} KB）`);
      if (args['no-finalize'] !== true) {
        const r = await updateWordFields(res.output);
        log(
          r.ok
            ? `✔ 目录页码已更新（${r.pages ?? '?'} 页${r.tocEntries ? `，目录 ${r.tocEntries} 条` : ''}）`
            : `ℹ 未更新目录页码：${r.reason}`,
        );
      }
      return;
    }

    return fail(`未知 book 子命令：${sub}`);
  }

  return { runBook };
}
