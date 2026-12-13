/** mdast 小工具 */

export function textContent(node) {
  if (!node) return '';
  if (typeof node.value === 'string') return node.value;
  if (Array.isArray(node.children)) return node.children.map(textContent).join('');
  return '';
}

export function walk(node, fn, parent = null) {
  fn(node, parent);
  if (Array.isArray(node.children)) for (const c of node.children) walk(c, fn, node);
}

export function nodeText(node) {
  return textContent(node).replace(/\s+/g, ' ').trim();
}

/** 标题确定性锚点：github 风格 slug + 序号去重 */
export function makeSlug(text, seen = new Map()) {
  let base = String(text)
    .toLowerCase()
    .replace(/[\s]+/g, '-')
    .replace(/[^\p{L}\p{N}\-_]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section';
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n === 0 ? base : `${base}-${n}`;
}
