/** 极简 XML 工具：转义 + 元素拼装 + 良构性自检 */

export function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escAttr(s) {
  return esc(s).replace(/"/g, '&quot;').replace(/\r?\n/g, ' ');
}

/** el('w:sz', { 'w:val': 21 }) → '<w:sz w:val="21"/>' */
export function el(name, attrs, children) {
  const joined = attrs
    ? Object.entries(attrs)
        .filter(([, v]) => v !== undefined && v !== null && v !== false)
        .map(([k, v]) => (v === true ? `${k}="true"` : `${k}="${escAttr(v)}"`))
        .join(' ')
    : '';
  const a = joined ? ` ${joined}` : '';
  if (children === undefined || children === null || children === '') {
    return `<${name}${a}/>`;
  }
  const body = Array.isArray(children) ? children.join('') : String(children);
  return `<${name}${a}>${body}</${name}>`;
}

/**
 * 按固定字段顺序输出容器元素（OOXML 子元素顺序受 XSD 约束，顺序错 Word 拒开）
 * orderedEl('w:pPr', ORDER, obj)
 */
export function orderedEl(name, order, obj) {
  const parts = [];
  for (const key of order) {
    const v = obj[key];
    if (v === undefined || v === null || v === false || v === '') continue;
    if (typeof v === 'function') {
      const out = v();
      if (out) parts.push(out);
      continue;
    }
    parts.push(v);
  }
  if (!parts.length) return '';
  return `<${name}>${parts.join('')}</${name}>`;
}

/**
 * 良构性自检（不引入 DOM 依赖）：标签成对、属性引号成对、实体合法。
 * 返回错误数组，空数组表示通过。
 */
export function checkWellFormed(xml) {
  const errors = [];
  const stack = [];
  const re = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|<!--([\s\S]*?)-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>/g;
  let m;
  let last = 0;
  let textBuf = '';
  while ((m = re.exec(xml))) {
    textBuf += xml.slice(last, m.index);
    last = re.lastIndex;
    const raw = m[0];
    if (raw.startsWith('<!--') || raw.startsWith('<?') || raw.startsWith('<![CDATA[')) {
      // 声明/注释/CDATA 不计入
    } else {
      const [, close, tag, , selfClose] = m;
      if (close) {
        const top = stack.pop();
        if (top !== tag) errors.push(`闭合不匹配: </${tag}> vs <${top ?? 'none'}> @${m.index}`);
      } else if (!selfClose) {
        stack.push(tag);
      }
    }
    // 文本里裸 '&' 检查
    const textPart = textBuf;
    const badAmp = /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.exec(textPart);
    if (badAmp) errors.push(`裸 & 未转义 @${m.index}`);
    textBuf = '';
  }
  if (stack.length) errors.push(`未闭合标签: ${stack.join(',')}`);
  if (errors.length > 20) errors.length = 20;
  return errors;
}
