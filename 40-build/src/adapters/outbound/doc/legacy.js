/**
 * Word 97-2003（.doc）支持：只能取纯文本。
 *
 * 为什么不做结构还原：.doc 是 OLE2 复合文档（WordDocument 流 + FIB + 片段表 + SPRM 二进制属性），
 * 想拿到"标题样式/表格结构"必须完整实现 MS-DOC 的属性解析。目前只有 Java 的 Apache POI HWPF
 * （以及 LibreOffice）做到这个深度，纯 JS 生态里没有对等实现。
 * 所以我们只做能保证正确的那部分：正文文本（含段落与制表符），并明确告知丢失了什么。
 */
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

/** 是否是 OLE2 复合文档（.doc / .xls / .ppt 的容器） */
export function isLegacyDoc(buffer) {
  if (!buffer || buffer.length < 8) return false;
  return OLE_MAGIC.every((b, i) => buffer[i] === b);
}

/**
 * 抽出 .doc 的正文文本，转成 IR（只有段落，没有样式）。
 * word-extractor 是可选依赖，没装时给出明确安装提示而不是崩掉。
 */
export async function legacyDocToIr(buffer) {
  if (!isLegacyDoc(buffer)) throw new Error('这不是 OLE2 复合文档（.doc 头不是 D0CF11E0）');
  let WordExtractor;
  try {
    ({ default: WordExtractor } = await import('word-extractor'));
  } catch {
    throw new Error('读取 .doc 需要可选依赖 word-extractor：请执行 npm i word-extractor；或先用 Word/WPS 另存为 .docx');
  }

  const extractor = new WordExtractor();
  let doc;
  try {
    doc = await extractor.extract(buffer);
  } catch (e) {
    throw new Error(`.doc 解析失败（文件可能加密或损坏）：${e.message}`);
  }
  const body = String(doc.getBody() ?? '').replace(/\r\n/g, '\n');
  const warnings = [
    '旧版 .doc 仅提取纯文本：标题层级、表格结构、图片、页眉页脚样式、字体字号全部丢失',
    '如果需要保留结构或把它当模板用，请先用 Word/WPS「另存为 .docx」，再走 learn / docx2md',
  ];
  const header = String(doc.getHeaders?.() ?? '').trim();
  if (header) warnings.push(`.doc 页眉内容已忽略：${header.slice(0, 40)}`);

  const paragraphs = body
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));

  const children = paragraphs.map((line) =>
    line === ''
      ? { type: 'paragraph', children: [] }
      : { type: 'paragraph', children: [{ type: 'text', value: line }] }
  );

  return {
    ir: {
      type: 'root',
      children,
      frontMatter: {},
      meta: { title: '', headings: [], vars: {}, source: 'doc' },
    },
    warnings,
  };
}
