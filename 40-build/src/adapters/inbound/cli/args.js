/** CLI 参数解析（入站适配器）：纯函数，不依赖业务层 */

/** 由输入文件扩展名判断方向：.md → md2docx；.docx/.doc → docx2md */
export function inferCommand(file) {
  if (!file) return null;
  const ext = String(file).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === 'md' || ext === 'markdown') return 'md2docx';
  if (ext === 'docx' || ext === 'doc') return 'docx2md';
  return null;
}

/** 同名换扩展名（放在输入文件所在目录） */
export function defaultOutput(input, ext) {
  return String(input).replace(/\.[a-z0-9]+$/i, `.${ext}`);
}

/**
 * 宽松参数解析：--key value / --key（布尔）/ -k value / 位置参数入 _
 * 注意 -p 与 --profile 等价、-t 与 --template 等价，这里统一按单字符键收集。
 */
export function parseArgs(list) {
  const out = { _: [] };
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = list[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else if (a.startsWith('-') && a.length === 2) {
      const key = a[1];
      const next = list[i + 1];
      if (next === undefined) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}
