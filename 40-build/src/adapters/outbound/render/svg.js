/**
 * SVG → PNG（离线，用本机 Edge/Chrome 的 headless 截图）
 *
 * 为什么不直接嵌 SVG：Word 2016 之前（含本机 Word 2007、多数 WPS）不支持 SVG 图片，
 * 插进去只会显示空白。技术文档里的界面图/示意图常是 SVG，所以统一转成 2 倍位图。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as rp } from 'node:path';
import { findBrowser } from './mermaid.js';

/** 从 svg 标签的 width/height 或 viewBox 猜固有尺寸（拿不到就给个保守默认值） */
export function svgIntrinsicSize(svgText) {
  const tag = /<svg\b[^>]*>/i.exec(svgText)?.[0] ?? '';
  const num = (k) => {
    const m = new RegExp(`\\b${k}\\s*=\\s*"([^"]+)"`, 'i').exec(tag);
    if (!m || /%/.test(m[1])) return null;
    const v = parseFloat(m[1]);
    return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  };
  const w = num('width');
  const h = num('height');
  if (w && h) return { width: w, height: h };
  const vb = /viewBox\s*=\s*"([^"]+)"/i.exec(tag)?.[1];
  if (vb) {
    const p = vb.trim().split(/[\s,]+/).map(Number);
    if (p.length === 4 && p[2] > 0 && p[3] > 0) return { width: Math.round(p[2]), height: Math.round(p[3]) };
  }
  return w && h ? { width: w, height: h } : { width: 800, height: 600 };
}

/**
 * @returns {{path:string,width:number,height:number}|{error:string}}
 */
export function svgToPng({ svgPath, outPath, browser, scale = 2, timeoutMs = 60000 }) {
  const exe = findBrowser(browser);
  if (!exe) return { error: '没找到可用的 Edge/Chrome（可用 MDWORD_BROWSER 指定路径）' };
  if (!existsSync(svgPath)) return { error: `SVG 不存在: ${svgPath}` };
  const svg = readFileSync(svgPath, 'utf8');
  const size = svgIntrinsicSize(svg);
  const png = rp(outPath);
  if (!existsSync(dirname(png))) mkdirSync(dirname(png), { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'mdword-svg-'));
  try {
    // 用 data URI 内嵌，避免 file:// 下的跨目录引用问题
    const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}img{display:block}</style></head>
<body><img src="${dataUri}" width="${size.width}" height="${size.height}"></body></html>`;
    const htmlPath = join(work, 'svg.html');
    writeFileSync(htmlPath, html, 'utf8');
    const url = `file:///${htmlPath.replace(/\\/g, '/')}`;
    const res = spawnSync(
      exe,
      [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
        `--force-device-scale-factor=${scale}`, '--virtual-time-budget=8000',
        `--screenshot=${png}`, `--window-size=${size.width},${size.height}`, url,
      ],
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }
    );
    if (!existsSync(png)) {
      const err = String(res.stderr ?? '').split('\n').filter(Boolean).slice(-2).join(' ');
      return { error: `SVG 截图失败: ${err || '未生成文件'}` };
    }
    return { path: png, width: size.width, height: size.height };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
