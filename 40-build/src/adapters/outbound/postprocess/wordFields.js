/**
 * 用本机 Word/WPS 的 COM 接口把目录与页码"写成真值"。
 *
 * mdword 只负责排版，不实现排版引擎——目录里的页码是 Word 打开时才算出来的。
 * 想一拿到文件就有页码，只能把文件交给真正的排版引擎跑一遍。这里走 Word Automation：
 * 打开 → 更新域 → 重排 → 再来一遍 → 原地保存。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const PS1 = join(dirname(fileURLToPath(import.meta.url)), 'update-fields.ps1');

/**
 * WPS（常把自己注册成 Word.Application）保存文档时会写入 docProps/custom.xml，
 * 里面是 KSOProductBuildVer / ICV / 有时还有 KSOTemplateDocerSaveRecord（含 userId）。
 * 这是编辑器的痕迹而不是文档内容，生成后统一剔掉。
 */
export async function stripEditorProps(docxPath) {
  const target = resolve(String(docxPath));
  if (!existsSync(target)) return { removed: false, reason: '文件不存在' };
  const zip = await JSZip.loadAsync(readFileSync(target));
  let xml = zip.file('docProps/custom.xml');
  if (!xml) return { removed: false };
  const text = await xml.async('string');
  const props = [...text.matchAll(/<property\b[^>]*name="([^"]*)"[^>]*>[\s\S]*?<\/property>/g)];
  const leftover = props.filter((p) => !/^KSO|^ICV$/i.test(p[1]));
  if (leftover.length) {
    // 还有别人写的自定义属性：只删编辑器痕迹，零件留着
    let out = text;
    for (const p of props) if (/^KSO|^ICV$/i.test(p[1])) out = out.replace(p[0], '');
    zip.file('docProps/custom.xml', out);
  } else {
    zip.remove('docProps/custom.xml');
    const rels = zip.file('_rels/.rels');
    if (rels) zip.file('_rels/.rels', (await rels.async('string')).replace(/<Relationship\b[^>]*custom\.xml"[^>]*\/>/g, ''));
    const ct = zip.file('[Content_Types].xml');
    if (ct) zip.file('[Content_Types].xml', (await ct.async('string')).replace(/<Override\b[^>]*custom\.xml"[^>]*\/>/g, ''));
  }
  writeFileSync(target, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return { removed: leftover.length === 0, props: props.map((p) => p[1]) };
}

/** @returns {Promise<{ok:boolean, pages?:number, tocEntries?:number, reason?:string}>} */
export async function updateWordFields(docxPath, { timeoutMs = 180000 } = {}) {
  const result = runFields(docxPath, timeoutMs);
  // 编辑器（WPS/Word）保存后会重新塞进自己的属性，这里再清一次
  if (result.ok) await stripEditorProps(docxPath).catch(() => {});
  // finalize 返回成功也可能没真填目录（Word 被占用、弹窗未关都会静默失败），
  // 所以再回读一次确认每个目录条目都带了 PAGEREF 域
  if (result.ok) {
    const toc = await inspectToc(docxPath).catch((e) => ({ ok: false, reason: `读取目录失败：${e.message}` }));
    if (!toc.ok) return { ok: false, pages: result.pages, reason: toc.reason };
    return { ...result, tocEntries: toc.entries };
  }
  return result;
}

/**
 * 目录真实性检查：带 TOC 域的文档，每个目录条目都要有一个 PAGEREF 域（页码）。
 * entries === 0 且存在 TOC 域 → 目录只有占位句，finalize 没生效。
 * 没有 TOC 域（如已关闭 toc.enabled）视为正常，entries 记 0。
 */
export async function inspectToc(docxPath) {
  const zip = await JSZip.loadAsync(readFileSync(resolve(String(docxPath))));
  const f = zip.file('word/document.xml');
  if (!f) return { ok: false, entries: 0, reason: 'docx 内读不到 word/document.xml' };
  const xml = await f.async('string');
  if (!/TOC\s*\\o/.test(xml)) return { ok: true, entries: 0, hasTocField: false };
  const entries = (xml.match(/PAGEREF/g) ?? []).length;
  if (entries === 0) return { ok: false, entries, hasTocField: true, reason: '目录未更新，请确认已安装 Word/WPS 且未被占用' };
  return { ok: true, entries, hasTocField: true };
}

function runFields(docxPath, timeoutMs) {
  if (process.platform !== 'win32') {
    return { ok: false, reason: '仅 Windows 支持（需要 Word/WPS 的 COM 接口）' };
  }
  const target = resolve(String(docxPath));
  if (!existsSync(target)) return { ok: false, reason: `文件不存在: ${target}` };
  const tmp = mkdtempSync(join(process.env.TEMP ?? '.', 'mdword-fields-'));
  try {
    const res = spawnSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Path', target],
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }
    );
    const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
    if (/\bOK\b/.test(out)) {
      const pages = Number(/OK pages=(\d+)/.exec(out)?.[1] ?? 0);
      return { ok: true, pages: pages || undefined };
    }
    const err = /ERR (.+)/.exec(out)?.[1]?.trim();
    return { ok: false, reason: err || out.split('\n').filter(Boolean).slice(-1)[0] || `powershell 退出码 ${res.status}` };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
