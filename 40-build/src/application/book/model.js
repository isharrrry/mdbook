/**
 * 通用书模型（应用层）：把已解析的 manifest 展开成篇/章/节模型。
 *
 * manifest 最小形状：
 *   book: { title, docNo?, version?, classification?, company?, date? }
 *   parts:
 *     - title: 1 概述
 *       include: [content/01-*.md, content/02/**]
 *
 * 约定与书籍仓一致：目录名/文件名只负责顺序，标题取第一个 H1；
 * 不在每个文件里维护 chapter.yaml 或版本号。
 * manifest 的 yaml 解析在 adapters/outbound/manifest.js，本层零格式技术依赖。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

export function stripFrontMatter(md) {
  return String(md).replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
}

export function firstH1(md) {
  const body = stripFrontMatter(md);
  const m = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
  return m ? m[1].trim() : '';
}

export function cleanTitle(text) {
  return String(text)
    .replace(/^\d+(?:\.\d+)*[\s、.．-]+/, '')
    .replace(/^[A-Z][-_.、\s]+/, (m) => `${m[0]} `)
    .trim();
}

export function cleanDirTitle(name) {
  const m = /^([A-Z])[-_.、\s]+(.+)$/.exec(name);
  if (m) return `${m[1]} ${m[2]}`;
  return name.replace(/^\d+[-_.、\s]+/, '').trim();
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name.startsWith('.') || name === 'node_modules' || name === 'out') continue;
      walk(p, out);
    } else if (/\.md$/i.test(name)) out.push(p);
  }
  return out;
}

function globToRegex(glob) {
  const p = glob.replace(/\\/g, '/');
  if (p === '**') return /^.*$/;
  return new RegExp(
    `^${p
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\u0000')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0000/g, '.*')}$`,
  );
}

function expandOne(root, entry, all) {
  const raw = String(entry).replace(/\\/g, '/');
  if (!/[*?]/.test(raw)) {
    const p = resolve(root, raw);
    return existsSync(p) && /\.md$/i.test(p) ? [p] : [];
  }
  const re = globToRegex(raw);
  return all.filter((f) => re.test(relative(root, f).split(sep).join('/')));
}

export function expandIncludes(root, includes) {
  const all = walk(root);
  const list = Array.isArray(includes) ? includes : [includes];
  return [...new Set(list.flatMap((x) => expandOne(root, x, all)))];
}

/**
 * 把已解析的 manifest 展开成可渲染的篇/章/节模型。
 * 编号规则：篇 1..N；有子目录时章 1.1、节 1.1.1；没有子目录时节 1.1。
 * 组合根用 loadManifest(manifestPath) 先解析再传入本函数，保持公共 API 签名不变。
 */
export function buildBookModelFromManifest(manifest, opts = {}) {
  const parts = [];
  let seq = 0;

  manifest.parts.forEach((part, pi) => {
    const partNo = String(pi + 1);
    const files = expandIncludes(manifest.root, part.include ?? []);
    const groups = new Map();
    for (const file of files) {
      const parent = dirname(file);
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(file);
    }

    const makeSection = (file, number, chapterTitle, chapterNumber, partTitle) => {
      const md = stripFrontMatter(readFileSync(file, 'utf8'));
      const title = cleanTitle(firstH1(md) || basename(file, '.md'));
      seq += 1;
      return {
        id: `sec-${seq}`,
        file,
        sourceDir: dirname(file),
        md,
        title,
        number,
        chapterTitle,
        chapterNumber,
        partTitle,
        placeholder: /\[!WARNING\]\s*当前状态：占位/.test(md),
      };
    };

    if (groups.size <= 1) {
      const parent = [...groups.keys()][0] ?? '';
      const chapterTitle = cleanDirTitle(basename(parent));
      parts.push({
        title: part.title ?? `第 ${pi + 1} 部分`,
        number: partNo,
        chapters: null,
        sections: files.map((f, si) =>
          makeSection(f, `${partNo}.${si + 1}`, chapterTitle, null, part.title),
        ),
      });
      return;
    }

    const chapters = [...groups.entries()].map(([dir, groupFiles], ci) => {
      let chapterTitle = cleanDirTitle(basename(dir));
      if (chapterTitle === cleanTitle(part.title)) chapterTitle = '概述';
      const chapterNo = `${partNo}.${ci + 1}`;
      return {
        title: chapterTitle,
        number: chapterNo,
        sections: groupFiles.map((f, si) =>
          makeSection(f, `${chapterNo}.${si + 1}`, chapterTitle, chapterNo, part.title),
        ),
      };
    });
    parts.push({ title: part.title ?? `第 ${pi + 1} 部分`, number: partNo, chapters, sections: [] });
  });

  const sections = parts.flatMap((p) =>
    p.chapters ? p.chapters.flatMap((c) => c.sections) : p.sections,
  );
  return {
    ...manifest,
    ...manifest.book,
    book: manifest.book,
    parts,
    sections,
    placeholderCount: sections.filter((s) => s.placeholder).length,
  };
}
