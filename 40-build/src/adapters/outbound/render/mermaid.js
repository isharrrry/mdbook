/**
 * mermaid → PNG（离线渲染，不把文档内容发到任何外部服务）
 *
 * 为什么要借浏览器：mermaid 依赖真实 DOM/SVG 度量（getBBox、foreignObject 里的 HTML），
 * 纯 Node 里渲染出来的尺寸与排版都不可信。本机装了 Edge/Chrome 就直接用它的 headless 模式，
 * 不需要下载 puppeteer 那一整套 Chromium。
 *
 * 为什么是 PNG 而不是 SVG：Word 直到 2016 才支持 SVG（且要 svgBlip 扩展 + PNG 兜底），
 * Word 2007/2010/2013 与多数 WPS 版本只认位图。这里用 2 倍设备像素截图，插进文档按 CSS
 * 尺寸摆放——清晰度够，兼容性最好。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as rp } from 'node:path';
import { createRequire } from 'node:module';

const BROWSER_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];

export function findBrowser(explicit) {
  for (const p of [explicit, process.env.MDWORD_BROWSER].filter(Boolean)) {
    if (existsSync(p)) return p;
  }
  return BROWSER_CANDIDATES.find((p) => existsSync(p)) ?? null;
}

/** mermaid 的 IIFE 单文件（内联进 HTML，避免 file:// 下的模块加载限制） */
function mermaidBundlePath() {
  const req = createRequire(import.meta.url);
  let entry;
  try {
    entry = req.resolve('mermaid');
  } catch {
    return null;
  }
  // entry 通常是 .../mermaid/dist/mermaid.core.mjs，同一目录下找 IIFE 包
  const dist = dirname(entry);
  for (const name of ['mermaid.min.js', 'mermaid.js']) {
    const p = join(dist, name);
    if (existsSync(p)) return p;
  }
  return null;
}

export function mermaidAvailable(explicitBrowser) {
  return Boolean(findBrowser(explicitBrowser) && mermaidBundlePath());
}

function buildHtml({ code, theme, bundleSource }) {
  return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:#fff}
#box{display:inline-block;padding:8px;background:#fff}
svg{display:block}</style>
</head><body><div id="box"></div>
<script>${bundleSource}</script>
<script>
const CODE = ${JSON.stringify(code)};
(async () => {
  try {
    mermaid.initialize({
      startOnLoad: false,
      theme: ${JSON.stringify(theme)},
      // 关掉 useMaxWidth：否则 svg 用 width:100% 撑容器，量出来的尺寸是容器的而不是图的
      flowchart: { useMaxWidth: false }, sequence: { useMaxWidth: false },
      class: { useMaxWidth: false }, state: { useMaxWidth: false },
      er: { useMaxWidth: false }, gantt: { useMaxWidth: false },
      journey: { useMaxWidth: false }, gitGraph: { useMaxWidth: false },
      mindmap: { useMaxWidth: false }, timeline: { useMaxWidth: false },
      quadrantChart: { useMaxWidth: false }, xyChart: { useMaxWidth: false },
      // packet／architecture 不加这两项时，mermaid 输出 width="100%"，
      // 量出来的尺寸会塌成 300×32（mermaid 的缺省占位），截图后是纯白图。
      packet: { useMaxWidth: false }, architecture: { useMaxWidth: false },
    });
    const { svg } = await mermaid.render('mdword-graph', CODE);
    const box = document.getElementById('box');
    box.innerHTML = svg;
    const el = box.querySelector('svg');
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, Math.ceil(rect.width));
    const h = Math.max(1, Math.ceil(rect.height));
    el.setAttribute('width', w);
    el.setAttribute('height', h);
    await new Promise((r) => setTimeout(r, 30));
    document.body.setAttribute('data-w', String(w));
    document.body.setAttribute('data-h', String(h));
    // 窗口尺寸必须按 #box 的外框算，不能按 svg 算：box 有 padding，
    // 按 svg 尺寸开窗会把右/下各 8px 内边距裁掉，图的下缘（最后一行）被切。
    const br = box.getBoundingClientRect();
    document.body.setAttribute('data-bw', String(Math.ceil(br.width)));
    document.body.setAttribute('data-bh', String(Math.ceil(br.height)));
    document.body.setAttribute('data-state', 'ok');
  } catch (e) {
    document.body.setAttribute('data-state', 'error');
    document.body.setAttribute('data-msg', String(e && e.message ? e.message : e).slice(0, 300));
  }
})();
</script></body></html>`;
}

/**
 * 渲染一段 mermaid 源码成 PNG。
 * @returns {{path:string,width:number,height:number}|{error:string}}
 */
export function renderMermaidPng({ code, outPath, browser, theme = 'default', scale = 2, timeoutMs = 60000 }) {
  const exe = findBrowser(browser);
  if (!exe) return { error: '没找到可用的 Edge/Chrome（可用 MDWORD_BROWSER 指定路径）' };
  const bundle = mermaidBundlePath();
  if (!bundle) return { error: '缺少 mermaid 包（npm install mermaid）' };

  const work = mkdtempSync(join(tmpdir(), 'mdword-mermaid-'));
  // headless 的 --screenshot 只认绝对路径，且要求目录已存在
  const png = rp(outPath);
  if (!existsSync(dirname(png))) mkdirSync(dirname(png), { recursive: true });
  try {
    const htmlPath = join(work, 'graph.html');
    writeFileSync(htmlPath, buildHtml({ code, theme, bundleSource: readFileSync(bundle, 'utf8') }), 'utf8');
    const url = `file:///${htmlPath.replace(/\\/g, '/')}`;
    const common = ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--virtual-time-budget=15000'];

    const dom = spawnSync(exe, [...common, '--dump-dom', url], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
    const out = String(dom.stdout ?? '');
    if (/data-state="error"/.test(out)) {
      const msg = /data-msg="([^"]*)"/.exec(out)?.[1] ?? '渲染失败';
      return { error: `mermaid 语法或渲染错误: ${msg.replace(/&quot;/g, '"').replace(/&amp;/g, '&')}` };
    }
    const w = Number(/data-w="(\d+)"/.exec(out)?.[1] ?? 0);
    const h = Number(/data-h="(\d+)"/.exec(out)?.[1] ?? 0);
    const bw = Number(/data-bw="(\d+)"/.exec(out)?.[1] ?? 0) || w;
    const bh = Number(/data-bh="(\d+)"/.exec(out)?.[1] ?? 0) || h;
    if (!w || !h) return { error: '浏览器没有返回图尺寸（headless 输出异常）' };

    // 预留 2 像素防裁边，再按 scale 放大截图 → 高清位图
    const shot = spawnSync(
      exe,
      [...common.slice(0, 4), `--force-device-scale-factor=${scale}`, ...common.slice(5), `--screenshot=${png}`, `--window-size=${bw + 2},${bh + 2}`, url],
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }
    );
    if (!existsSync(png)) {
      const err = String(shot.stderr ?? '').split('\n').filter(Boolean).slice(-2).join(' ');
      return { error: `截图失败: ${err || '未生成文件'}` };
    }
    // 返回的尺寸必须与 PNG 的实际画布一致（含 #box 的 8px 内边距），
    // 否则 Word 里按 svg 的 w:h 设宽高，图片会被纵向压扁约 2%。
    return { path: png, width: bw + 2, height: bh + 2 };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** 供批量预渲染用：同一个临时目录产出多张图 */
export function makeScratchDir() {
  return mkdtempSync(join(tmpdir(), 'mdword-media-'));
}
