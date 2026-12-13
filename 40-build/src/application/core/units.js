/**
 * 单位换算：Word 内部单位
 *   twip  = 1/1440 英寸（dxa），用于间距/缩进/页边距
 *   halfPt= 1/2 磅，用于字号 w:sz
 *   EMU   = 1/914400 英寸，用于图片尺寸
 */
const TWIP_PER = {
  twip: 1,
  pt: 20,
  cm: 566.9291338582677,
  mm: 56.69291338582677,
  in: 1440,
  px: 15, // 按 96dpi 计
};

/** "10.5pt" | "2.54cm" | 20 → twip 整数 */
export function toTwip(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return Math.round(v);
  const m = String(v).trim().match(/^(-?[\d.]+)\s*(twip|pt|cm|mm|in|px)?$/i);
  if (!m) throw new Error(`无法解析长度: ${v}`);
  const n = parseFloat(m[1]);
  const unit = (m[2] || 'twip').toLowerCase();
  return Math.round(n * TWIP_PER[unit]);
}

/** "10.5pt" → 21 (half-point) */
export function toHalfPt(v) {
  if (v == null) return undefined;
  const twip = toTwip(v);
  return Math.round(twip / 10); // 1pt = 20twip = 2 halfPt → twip/10
}

/** "6cm" | 300 → EMU */
export function toEmu(v) {
  if (v == null) return 0;
  return Math.round(toTwip(v) * 635);
}

/** px(96dpi) → EMU */
export const pxToEmu = (px) => Math.round(px * 9525);

/** 行距倍数 → w:spacing 的 line 值（lineRule=auto 时为 240 的倍数） */
export function lineToTwips(line) {
  return Math.round(line * 240);
}
