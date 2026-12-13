/** CLI 帮助文案（入站适配器）：与 30-design/接口与数据契约.md 的 CLI 段保持一致 */

export const USAGE = `mdbook —— 受配置档驱动的 Markdown ⇄ Word / HTML 多向转换

最简用法（方向按扩展名判断，输出默认落在输入同级同名文件）:
  mdbook 文档.md               → 文档.docx
  mdbook md2html 文档.md        → 文档.html
  mdbook 文档.docx             → 文档.md
  mdbook 旧文档.doc            → 旧文档.md（旧版 .doc 只取纯文本）
  mdbook 文档.md -p 我的配置.yaml
  mdbook 文档.md 出件.docx      # 也可以显式给输出
  mdbook 文档.docx -o out/回读.md

显式子命令:
  mdbook learn   <模板.docx> [out.yaml]     # 反解模板 → 一个 yaml（review 已并入该文件）
  mdbook verify  <in.md> [-p profile]       # md→docx→md 幂等性，差异退出码 2
  mdbook inspect <in.docx>                  # 样式/编号/分节勘察
  mdbook check   <in.docx>                  # 零件齐全 + XML 良构 + 关系可解析，失败退出码 3

书集合（manifest）:
  mdbook book html   <book.yaml> [-o out/index.html] [--book id]
  mdbook book docx   <book.yaml> [-o out/book.docx] [--book id] [--no-finalize]
  mdbook book import <目录或docx> -o <book目录> [--title 书名]
  mdbook book check  <book.yaml> [--book id]

选项:
  -o, --output    输出路径（缺省=输入同级同名换扩展名）
  -t, --template  直接指定 Word 模板.docx（不写 -p 也行，样式以模板为准）
  -p, --profile   配置档；缺省用内置 profiles/default.yaml（无模板的通用样式）
  --assets        docx2md 图片输出目录（默认 assets）
  --report        额外写出转换报告 .report.json
  --no-finalize   md2docx 后不调用 Word/WPS 更新目录与页码（默认会调）
  --no-svg-convert 内嵌 SVG 图不转 PNG（默认转：Word 2016 以前与多数 WPS 不认 SVG）
  --review        learn 时额外另存一份独立 review.json（默认不写）`;

export const BOOK_USAGE = `mdbook book —— 书集合多向转换

  mdbook book html   <book.yaml> [-o out/index.html] [--book id]
  mdbook book docx   <book.yaml> [-o out/book.docx] [--book id] [--no-finalize]
  mdbook book import <目录或docx> -o <book目录> [--title 书名]
  mdbook book check  <book.yaml> [--book id]
`;
