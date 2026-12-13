/**
 * Word 书集合 → Markdown 书集合（应用层用例）。
 *
 * 输入：一个目录或若干 .docx；输出：
 *   <out>/book.yaml
 *   <out>/content/01-xxx.md
 *   <out>/assets/01-xxx/*.png
 *
 * 每份 Word 先按注入的 docx2md 转成 Markdown（含图片落地），再生成通用 manifest。
 * manifest 用字符串模板写出（结构固定），避免应用层依赖 yaml 库。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { InputError } from '../../errors.js';

function collectDocx(input) {
  const abs = resolve(input);
  if (existsSync(abs) && statSync(abs).isFile()) return /\.docx$/i.test(abs) ? [abs] : [];
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs).sort()) {
    const p = join(abs, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...collectDocx(p));
    else if (/\.docx$/i.test(name)) out.push(p);
  }
  return out;
}

function safeName(name) {
  return name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'chapter';
}

export function createWordToBook(ports) {
  const { docx2md } = ports;

  async function wordToBook({ input, outDir, title, profile, log = () => {} }) {
    const files = collectDocx(input);
    if (!files.length) throw new InputError(`没有找到 .docx：${input}`);
    const out = resolve(outDir);
    const contentDir = join(out, 'content');
    mkdirSync(contentDir, { recursive: true });

    const chapters = [];
    for (const [i, file] of files.entries()) {
      const no = String(i + 1).padStart(2, '0');
      const stem = safeName(basename(file, extname(file)));
      const mdPath = join(contentDir, `${no}-${stem}.md`);
      // 图片写到 out/assets/<no-stem>，Markdown 里用 ../assets/... 引用
      const res = await docx2md({
        input: file,
        output: mdPath,
        outDir: contentDir,
        assetDir: `../assets/${no}-${stem}`,
        profile,
        log,
      });
      // 生成书自带的封面/目录/分页标记不是正文；导入时去掉，避免“word→md→word”套娃。
      // 只在第一个一级标题之前确实出现“目录/版本/pagebreak”时才截，避免误删没有 H1 的普通正文。
      let md = readFileSync(mdPath, 'utf8');
      const h1 = md.search(/^#\s+/m);
      if (h1 > 0) {
        const head = md.slice(0, h1);
        if (/目\s*录|版\s*本|mdword:pagebreak/.test(head)) md = md.slice(h1);
      }
      md = md.replace(/<!--\s*mdword:pagebreak\s*-->\s*/g, '');
      writeFileSync(mdPath, md, 'utf8');
      chapters.push({ file: mdPath, source: file, warnings: res.warnings, assets: res.assets });
    }

    const book = {
      book: {
        id: safeName(title || basename(out)),
        title: title || basename(out),
        version: 'V0.1',
        classification: '内部',
        date: new Date().toISOString().slice(0, 10),
      },
      parts: [{ title: '正文', include: ['content/**'] }],
    };
    const manifest = join(out, 'book.yaml');
    // 固定形状的 manifest，用模板串写出（值经 JSON.stringify 转义），不引 yaml 库
    const manifestText = `book:\n  id: ${JSON.stringify(book.book.id)}\n  title: ${JSON.stringify(book.book.title)}\n  version: V0.1\n  classification: 内部\n  date: ${JSON.stringify(book.book.date)}\nparts:\n  - title: 正文\n    include: [content/**]\n`;
    writeFileSync(manifest, manifestText, 'utf8');
    return { manifest, outDir: out, chapters };
  }

  return { wordToBook };
}
