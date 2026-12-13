/**
 * HTML 渲染适配器（出站）：marked 正文渲染 + 书壳模板装配。
 *
 * 技术（marked/Renderer/模板字符串）只允许出现在本层；
 * 书集合编排（读 manifest、拼模型、定输出路径）在 application/book/build-html.js。
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { marked, Renderer } from 'marked';
import { CSS, UI_JS, ICON } from './template.js';

const require = createRequire(import.meta.url);

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtml(s) {
  return String(s)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(text) {
  return (
    stripHtml(text)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'section'
  );
}

function sha1(buf) {
  return createHash('sha1').update(buf).digest('hex').slice(0, 10);
}

function rel(from, to) {
  return relative(from, to).split(sep).join('/');
}

/** 把一节 md 渲染成 HTML（图片落地 assets/media，标题加锚点） */
export function renderSection(section, outDir) {
  const headingIds = new Set();
  const renderer = new Renderer();

  renderer.heading = function ({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens);
    let id = `h-${section.id}-${slugify(inner)}`;
    if (headingIds.has(id)) id = `${id}-${headingIds.size + 1}`;
    headingIds.add(id);
    return `<h${depth} id="${id}">${inner}<a class="anchor" href="#${id}" aria-hidden="true">#</a></h${depth}>`;
  };

  renderer.blockquote = function ({ tokens }) {
    const body = this.parser.parse(tokens);
    if (/\[!WARNING\]/.test(body)) {
      const placeholder = /当前状态：占位/.test(body);
      const cleaned = body
        .replace(/<p>\[!WARNING\]\s*/, '<p>')
        .replace(/当前状态：占位（[^）]*）\s*/, '')
        .replace(/<p><\/p>\s*/g, '');
      return `<aside class="callout warning${placeholder ? ' placeholder' : ''}">
  <div class="callout-title">${placeholder ? '占位 · 当前状态未完成' : '警告'}</div>
  <div class="callout-body">${cleaned}</div>
</aside>`;
    }
    return `<blockquote>${body}</blockquote>`;
  };

  renderer.code = function ({ text, lang }) {
    const language = String(lang ?? '').split(/\s+/)[0];
    if (language === 'mermaid') return `<pre class="mermaid">${escapeHtml(text)}</pre>`;
    return `<pre class="code-block${language ? ` language-${escapeHtml(language)}` : ''}"><code>${escapeHtml(text)}</code></pre>`;
  };

  let html = marked.parse(section.md, { gfm: true, renderer });
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');

  html = html.replace(/<img\b([^>]*?)\bsrc="([^"]+)"([^>]*)>/g, (all, pre, src, post) => {
    if (/^(?:https?:|data:)/i.test(src)) return all;
    const abs = resolve(section.sourceDir, decodeURI(src.split('#')[0]));
    if (!existsSync(abs)) return `<img${pre}src="${escapeHtml(src)}"${post} class="missing-image" data-missing="true">`;
    const hash = sha1(readFileSync(abs));
    const ext = (abs.match(/\.[a-z0-9]+$/i)?.[0] ?? '.png').toLowerCase();
    const name = `${hash}-${basename(abs, ext).replace(/[^\p{L}\p{N}_-]+/gu, '-')}${ext}`;
    const dest = join(outDir, 'assets', 'media', name);
    mkdirSync(dirname(dest), { recursive: true });
    if (!existsSync(dest)) copyFileSync(abs, dest);
    return `<img${pre}src="${rel(outDir, dest)}"${post}>`;
  });

  html = html.replace(/<a href="(https?:\/\/[^"]+)"/g, '<a href="$1" target="_blank" rel="noreferrer"');

  const headings = [];
  for (const m of html.matchAll(/<h([23])\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g)) {
    headings.push({ depth: Number(m[1]), id: m[2], text: stripHtml(m[3]) });
  }
  section.headings = headings;
  section.html = html;
  section.text = stripHtml(html).slice(0, 5000);
  return section;
}

function navLink(s) {
  return `<a class="nav-link" href="#${s.id}" data-text="${escapeHtml(`${s.number} ${s.title} ${s.chapterTitle}`)}">
  <span class="no">${escapeHtml(s.number)}</span>
  <span>${escapeHtml(s.title)}</span>
  ${s.placeholder ? '<span class="badge badge-warn">占位</span>' : ''}
</a>`;
}

function navHtml(book) {
  const cover = `<div class="nav-part"><div class="nav-part-title">开始</div><a class="nav-link" href="#cover" data-section="cover"><span class="no">—</span><span>封面</span></a></div>`;
  return (
    cover +
    book.parts
      .map((part) => {
        const body = part.chapters
          ? part.chapters
              .map(
                (ch) => `<div class="nav-chapter"><div class="nav-chapter-title">${escapeHtml(ch.number)} ${escapeHtml(ch.title)}</div>${ch.sections.map(navLink).join('')}</div>`,
              )
              .join('')
          : part.sections.map(navLink).join('');
        return `<div class="nav-part"><div class="nav-part-title">${escapeHtml(part.title)}</div>${body}</div>`;
      })
      .join('')
  );
}

function coverHtml(book) {
  return `<header class="cover" id="cover">
  <div class="cover-kicker">${escapeHtml(book.kicker ?? 'Markdown Book')}</div>
  <h1>${escapeHtml(book.title)}</h1>
  <p class="cover-sub">同一份内容源，按 manifest 组装成 HTML 书；左侧按篇/章/节浏览，右侧跟随当前节。</p>
  <div class="cover-meta">
    ${book.docNo ? `<span>文档编号 ${escapeHtml(book.docNo)}</span>` : ''}
    <span>版本 ${escapeHtml(book.version || '工作稿')}</span>
    <span>密级 ${escapeHtml(book.classification || '内部')}</span>
    ${book.company ? `<span>${escapeHtml(book.company)}</span>` : ''}
    <span>${escapeHtml(book.date || new Date().toISOString().slice(0, 10))}</span>
  </div>
  <div class="cover-stats">
    <div><b>${book.parts.length}</b><small>篇/部分</small></div>
    <div><b>${book.sections.length}</b><small>节</small></div>
    <div><b>${book.placeholderCount}</b><small>占位节</small></div>
  </div>
</header>`;
}

function sectionsHtml(book) {
  return book.sections
    .map(
      (s) => `<section class="doc-section" id="${s.id}"${s.placeholder ? ' data-placeholder="true"' : ''} hidden>
  ${s.html}
</section>`,
    )
    .join('\n');
}

function copyMermaid(outDir) {
  try {
    const entry = require.resolve('mermaid');
    const bundle = join(dirname(entry), 'mermaid.min.js');
    if (existsSync(bundle)) {
      mkdirSync(join(outDir, 'assets'), { recursive: true });
      copyFileSync(bundle, join(outDir, 'assets', 'mermaid.min.js'));
      return true;
    }
  } catch {}
  return false;
}

/** 渲染整本书并写出 index.html；返回产物摘要 */
export function renderBook(book, outFile, kicker) {
  const outDir = dirname(outFile);
  mkdirSync(outDir, { recursive: true });
  for (const section of book.sections) renderSection(section, outDir);
  const hasMermaid = copyMermaid(outDir);

  const headings = {};
  const sectionMeta = {};
  const searchIndex = [];
  for (const s of book.sections) {
    headings[s.id] = s.headings ?? [];
    sectionMeta[s.id] = {
      part: s.partTitle,
      chapter: s.chapterTitle,
      chapterNumber: s.chapterNumber,
      number: s.number,
      title: s.title,
      placeholder: s.placeholder,
    };
    searchIndex.push({ id: s.id, title: s.title, number: s.number, chapter: s.chapterTitle, text: s.text });
  }

  const page = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="mdbook book html">
<title>${escapeHtml(book.title)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="topbar">
  <button class="icon-btn menu-btn" id="menu-btn" aria-label="打开目录">${ICON.menu}</button>
  <div class="brand"><span class="brand-mark">${ICON.logo}</span><span>${escapeHtml(book.title)}</span></div>
  <div class="breadcrumb" id="breadcrumb"></div>
  <div class="spacer"></div>
  <button class="icon-btn" id="print-btn" title="打印/导出 PDF" aria-label="打印">${ICON.print}</button>
  <button class="icon-btn" id="theme-toggle" title="切换深浅色" aria-label="切换深浅色">${ICON.moon}</button>
</header>
<div class="sidebar-mask"></div>
<div class="layout">
  <aside class="sidebar">
    <div class="sidebar-search"><span class="search-icon">${ICON.search}</span><input id="nav-search" type="search" placeholder="筛选章节 / 搜正文…" autocomplete="off"><div class="search-results" id="search-results"></div></div>
    ${navHtml(book)}
  </aside>
  <main class="main"><div class="content">${coverHtml({ ...book, kicker })}${sectionsHtml(book)}</div></main>
  <aside class="page-toc"><div class="page-toc-title">本页目录</div><nav id="page-toc"></nav></aside>
</div>
<div class="float-actions">
  <button class="float-btn" id="prev-section" title="上一节" aria-label="上一节">${ICON.prev}</button>
  <button class="float-btn" id="next-section" title="下一节" aria-label="下一节">${ICON.next}</button>
  <button class="float-btn" id="backtop" title="回到顶部" aria-label="回到顶部">${ICON.top}</button>
</div>
${hasMermaid ? '<script>try{document.documentElement.dataset.theme=new URLSearchParams(location.search).get(\'theme\')||localStorage.getItem(\'asw-manual-theme\')||\'light\'}catch(e){}</script><script src="assets/mermaid.min.js"></script><script>if(window.mermaid){mermaid.initialize({startOnLoad:false,theme:\'neutral\',securityLevel:\'loose\'});}</script>' : ''}
<script>window.__HEADINGS__=${JSON.stringify(headings).replace(/</g, '\\u003c')};</script>
<script>window.__SEARCH__=${JSON.stringify(searchIndex).replace(/</g, '\\u003c')};</script>
<script>window.__SECTIONS__=${JSON.stringify(sectionMeta).replace(/</g, '\\u003c')};</script>
<script>window.__ICONS__={moon:${JSON.stringify(ICON.moon).replace(/</g, '\\u003c')},sun:${JSON.stringify(ICON.sun).replace(/</g, '\\u003c')}};</script>
<script>${UI_JS}</script>
</body>
</html>`;
  writeFileSync(outFile, page, 'utf8');
  return { outFile, outDir, sections: book.sections.length, placeholders: book.placeholderCount };
}
