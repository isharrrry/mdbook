import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve as resolvePath } from 'node:path';
import YAML from 'yaml';
import { toTwip, toHalfPt } from '../../../application/core/units.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PROFILE_PATH = resolvePath(HERE, '../../../../profiles/default.yaml');

export function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, over) {
  if (!isPlainObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (isPlainObject(v) && isPlainObject(base?.[k])) out[k] = deepMerge(base[k], v);
    else out[k] = v;
  }
  return out;
}

/** 展开 $theme.fonts.x / $theme.colors.x 引用 */
function resolveThemeRefs(node, theme) {
  if (typeof node === 'string') {
    const m = /^\$theme\.([\w.]+)$/.exec(node.trim());
    if (!m) return node;
    const val = m[1].split('.').reduce((o, k) => (o ? o[k] : undefined), theme);
    if (val === undefined) throw new Error(`主题引用不存在: ${node}`);
    return val;
  }
  if (Array.isArray(node)) return node.map((x) => resolveThemeRefs(x, theme));
  if (isPlainObject(node)) {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = resolveThemeRefs(v, theme);
    return out;
  }
  return node;
}

const color = (c) => (typeof c === 'string' ? c.replace(/^#/, '').toUpperCase() : c);

/** 单一样式归一化：所有长度转 twip、字号转 half-point */
export function normalizeStyle(role, raw, theme) {
  const s = resolveThemeRefs(raw ?? {}, theme);
  const font = s.font ?? {};
  const para = s.para ?? {};
  const nf = {};
  if (font.size !== undefined) nf.size = toHalfPt(font.size);
  if (font.ascii) nf.ascii = font.ascii;
  if (font.hAnsi ?? font.ascii) nf.hAnsi = font.hAnsi ?? font.ascii;
  if (font.eastAsia) nf.eastAsia = font.eastAsia;
  if (font.cs) nf.cs = font.cs;
  if (font.bold !== undefined) nf.bold = !!font.bold;
  if (font.italic !== undefined) nf.italic = !!font.italic;
  if (font.underline !== undefined) nf.underline = font.underline === true ? 'single' : font.underline;
  if (font.strike !== undefined) nf.strike = !!font.strike;
  if (font.color) nf.color = color(font.color);
  if (font.shading) nf.shading = color(font.shading);
  if (font.highlight) nf.highlight = font.highlight;
  if (font.vertAlign) nf.vertAlign = font.vertAlign;
  if (font.spacing !== undefined) nf.spacing = toTwip(font.spacing);
  if (font.kerning !== undefined) nf.kerning = toHalfPt(font.kerning);
  if (font.scale !== undefined) nf.scale = font.scale;
  if (font.hidden) nf.vanish = true;

  const np = {};
  if (para.align) np.align = para.align;
  if (para.line !== undefined) {
    if (typeof para.line === 'number') {
      np.line = Math.round(para.line * 240);
      np.lineRule = 'auto';
    } else {
      np.line = toTwip(para.line);
      np.lineRule = 'exact';
    }
  }
  if (para.lineRule) np.lineRule = para.lineRule;
  if (para.spaceBefore !== undefined) np.spaceBefore = toTwip(para.spaceBefore);
  if (para.spaceAfter !== undefined) np.spaceAfter = toTwip(para.spaceAfter);
  if (para.beforeLines !== undefined) np.beforeLines = Math.round(para.beforeLines * 100);
  if (para.afterLines !== undefined) np.afterLines = Math.round(para.afterLines * 100);
  if (para.firstLineChars !== undefined) np.firstLineChars = Math.round(para.firstLineChars);
  if (para.firstLine !== undefined) np.firstLine = toTwip(para.firstLine);
  if (para.hanging !== undefined) np.hanging = toTwip(para.hanging);
  if (para.hangingChars !== undefined) np.hangingChars = Math.round(para.hangingChars);
  if (para.leftChars !== undefined) np.leftChars = Math.round(para.leftChars * 100);
  if (para.left !== undefined) np.left = toTwip(para.left);
  if (para.right !== undefined) np.right = toTwip(para.right);
  if (para.keepNext) np.keepNext = true;
  if (para.keepLines) np.keepLines = true;
  if (para.pageBreakBefore) np.pageBreakBefore = true;
  if (para.widowControl !== undefined) np.widowControl = !!para.widowControl;
  if (para.snapToGrid === false) np.snapToGrid = false;
  if (para.contextualSpacing) np.contextualSpacing = true;
  if (para.outlineLvl !== undefined) np.outlineLvl = para.outlineLvl;
  if (para.shading) np.shading = color(para.shading);
  if (para.borders) np.borders = normalizeBorders(para.borders);
  if (para.tabs) np.tabs = para.tabs;

  return {
    styleId: s.styleId || null,
    inheritStyle: !!s.inheritStyle,
    font: nf,
    para: np,
    cellMargin: s.cellMargin !== undefined ? toTwip(s.cellMargin) : undefined,
    borders: s.borders ? normalizeBorders(s.borders) : undefined,
    shading: s.shading ? color(s.shading) : undefined,
    raw: s,
  };
}

const BORDER_SIDE_KEYS = ['top', 'left', 'bottom', 'right', 'between', 'bar', 'insideH', 'insideV'];
const TABLE_SIDE_KEYS = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];

function normalizeBorders(b) {
  const one = (v) => ({
    style: v.style ?? 'single',
    size: v.size ?? 4,
    color: color(v.color ?? 'auto'),
    space: v.space ?? 0,
  });
  // 统一简写 `borders: { style, size, color }`（四边同款）→ 展开成表格六边。
  // 以前把 style/size/color 当成边名，结果 top/left/... 全部缺失，
  // 序列化时被写成 w:val="nil"——表格就成了无边框。
  if (!Object.keys(b).some((k) => BORDER_SIDE_KEYS.includes(k) || k === 'all')) {
    const v = one(b);
    return Object.fromEntries(TABLE_SIDE_KEYS.map((s) => [s, v]));
  }
  const out = {};
  for (const [side, v] of Object.entries(b)) {
    if (v === false || v === null) continue;
    if (side === 'all') {
      for (const s of TABLE_SIDE_KEYS) out[s] = one(v);
      continue;
    }
    out[side] = one(v);
  }
  return out;
}

const KNOWN_TOP = new Set([
  'version', 'name', 'template', 'templateMode', 'keepTemplateMedia', 'extends', 'vars', 'review', 'page', 'theme',
  'styles', 'map', 'cover', 'toc', 'headerFooter', 'replace', 'attach', 'crop', 'fromWord', 'fidelity',
  'render', 'finalize',
]);

export class Profile {
  constructor(raw, opts = {}) {
    this.raw = raw;
    this.name = raw.name || 'unnamed';
    this.template = raw.template || null;
    this.templateMode = raw.templateMode === 'keep' ? 'keep' : 'replace';
    this.keepTemplateMedia = !!raw.keepTemplateMedia;
    this.baseDir = opts.baseDir || process.cwd();
    this.theme = raw.theme ?? {};
    this.warnings = [];

    for (const k of Object.keys(raw)) {
      if (!KNOWN_TOP.has(k)) this.warnings.push(`配置档存在未知顶层键: ${k}（已忽略）`);
    }
    if (raw.version !== 1) this.warnings.push(`配置档 version=${raw.version}，本实现按 version:1 解析`);

    this.styles = {};
    for (const [role, s] of Object.entries(raw.styles ?? {})) {
      this.styles[role] = normalizeStyle(role, s, this.theme);
    }
    this.map = raw.map ?? {};
    this.page = this._normalizePage(raw.page ?? {});
    this.cover = raw.cover ?? {};
    this.toc = raw.toc ?? {};
    this.headerFooter = raw.headerFooter ?? {};
    this.replace = raw.replace ?? {};
    this.attach = raw.attach ?? [];
    this.crop = raw.crop ?? {};
    this.fromWord = raw.fromWord ?? {};
    this.fidelity = raw.fidelity ?? {};

    this._validate();
    // 角色 → 反向使用（供 learn / docx-reader）
    this.roleByMdElement = {};
    for (const [mdEl, spec] of Object.entries(this.map)) {
      if (spec && spec.role) this.roleByMdElement[mdEl] = spec.role;
    }
  }

  _normalizePage(p) {
    const size = p.size ?? 'A4';
    const PA = { A4: [11906, 16838], A3: [16838, 23811], Letter: [12240, 15840] };
    let w;
    let h;
    if (typeof size === 'string' && PA[size]) {
      [w, h] = PA[size];
    } else if (isPlainObject(size)) {
      w = toTwip(size.w);
      h = toTwip(size.h);
    } else {
      [w, h] = PA.A4;
    }
    if (p.orientation === 'landscape') [w, h] = [h, w];
    const m = p.margins ?? {};
    return {
      w,
      h,
      margins: {
        top: toTwip(m.top ?? '2.54cm'),
        bottom: toTwip(m.bottom ?? '2.54cm'),
        left: toTwip(m.left ?? '3.17cm'),
        right: toTwip(m.right ?? '3.17cm'),
        header: toTwip(m.header ?? '1.5cm'),
        footer: toTwip(m.footer ?? '1.75cm'),
        gutter: toTwip(m.gutter ?? 0),
      },
      grid: p.grid ?? 'auto',
      paginate: p.paginate ?? { separateFront: true, bodyStart: 1, bodyFormat: 'decimal' },
    };
  }

  _validate() {
    for (const [mdEl, spec] of Object.entries(this.map)) {
      if (!spec) continue;
      if (spec.role && !this.styles[spec.role]) {
        this.warnings.push(`map.${mdEl} 引用不存在的角色 styles.${spec.role}`);
      }
      if (spec.headRole && !this.styles[spec.headRole]) {
        this.warnings.push(`map.${mdEl}.headRole 引用不存在的角色 styles.${spec.headRole}`);
      }
      if (spec.charStyle && !this.styles[spec.charStyle]) {
        this.warnings.push(`map.${mdEl}.charStyle 引用不存在的角色 styles.${spec.charStyle}`);
      }
    }
    const used = new Set(Object.values(this.roleByMdElementSafe()));
    for (const role of used) if (!this.styles[role]) this.warnings.push(`样式角色缺失: ${role}`);
  }

  roleByMdElementSafe() {
    const out = {};
    for (const [k, v] of Object.entries(this.map)) if (v?.role) out[k] = v.role;
    return out;
  }

  style(role) {
    const s = this.styles[role];
    if (!s) throw new Error(`未定义的样式角色: ${role}（可用: ${Object.keys(this.styles).join(', ')}）`);
    return s;
  }

  /** MD 元素名 → 归一化样式 */
  styleFor(mdElement) {
    const spec = this.map[mdElement];
    const role = spec?.role ?? 'body';
    return { spec: spec ?? {}, style: this.style(role), role };
  }

  textWidth() {
    return this.page.w - this.page.margins.left - this.page.margins.right;
  }

  resolvePath(p) {
    if (!p) return null;
    return resolvePath(this.baseDir, p);
  }
}

/** 加载配置档：user 路径或对象，深合并到内置默认档；支持 extends 继承另一份配置档 */
export function loadProfile(input, opts = {}) {
  const baseRaw = YAML.parse(readFileSync(DEFAULT_PROFILE_PATH, 'utf8'));
  let userRaw = {};
  let baseDir = opts.baseDir ?? process.cwd();
  if (input) {
    if (typeof input === 'string') {
      if (!existsSync(input)) throw new Error(`配置档不存在: ${input}`);
      userRaw = YAML.parse(readFileSync(input, 'utf8')) ?? {};
      baseDir = dirname(resolvePath(input));
    } else if (isPlainObject(input)) {
      userRaw = input;
    } else {
      throw new Error('loadProfile 需要文件路径或对象');
    }
  }

  // extends：以另一份配置档为基底，再叠加本档的键（用于「同一模板的多个变体」）
  let merged;
  if (userRaw.extends) {
    const basePath = resolvePath(baseDir, userRaw.extends);
    const seen = opts._seen ?? new Set();
    if (seen.has(basePath)) throw new Error(`配置档 extends 出现循环引用: ${basePath}`);
    seen.add(basePath);
    const parent = loadProfile(basePath, { ...opts, _seen: seen });
    const { extends: _drop, ...rest } = userRaw;
    merged = deepMerge({ ...baseRaw, ...parent.raw }, rest);
    baseDir = parent.baseDir;
  } else {
    merged = deepMerge(baseRaw, userRaw);
  }

  // 全量展开 $theme.* 引用（styles / headerFooter / cover 都能用主题）
  const resolved = resolveThemeRefs(merged, merged.theme ?? {});
  if (resolved.template && typeof resolved.template === 'string') {
    resolved.template = resolvePath(baseDir, resolved.template);
  }
  return new Profile(resolved, { ...opts, baseDir });
}
