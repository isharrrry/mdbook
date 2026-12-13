# CHANGELOG

## 0.3.1 — 2026-12-13

### 文档结构（同一事实只写一份）

- 六簇合并：文档从 40 个减到 18 个——`50-verify` 8→2（测试策略与用例、测试记录与报告）、`30-design` 15→5（设计文档包并入概要设计/书集合与输出/接口契约/ADR）、`60-deliver` 5→4（安装与部署、兼容与迁移、发布检查单、发布说明-0.3.0 归档件）、`70-operate` 3→1（排障手册）、`20-spec` 4→3（范围与边界并入能力矩阵）、`00-admin` 写作契约改名。
- 命名规则入契约：二级目录不带数字前缀、活文档不带版本号、归档件带版本号、目录文件 ≥5 才留 README。
- 新增 `50-verify/scripts/check-links.mjs` 全仓断链检查；修复 `40-build/README.md` 4 个 npm 包外失效链接。

### 代码分层（对照《项目结构规范》）

- `src/` 重构为 `application/` + `adapters/`：应用层零格式技术依赖，格式实现经端口注入（`createPipeline(ports)` 等工厂），`src/index.js` 为唯一组合根，公共 API 导出名不变。
- `bin/mdbook.js` 360→8 行；参数解析与分发移入 `src/adapters/inbound/cli/`。
- `docx/write.js` 1488 行按阈值拆成编排 + 7 分片（media/styles/blocks/table/inline/frontmatter/assemble）。
- `core/xml.js` 移入 docx 适配器；新增 `src/errors.js` 错误类型化（退出码 1/2/3）。
- `package.json` 增加 `exports` 收口与 `check:boundaries` 门禁；新增 `scripts/check-boundaries.mjs`（五条铁律零破例）与 `test/public-api.test.js`（锁死导出契约）。
- 测试 72 → 75 个；两本客户手册回归：手册 A 210 页/21 表/407 图、手册 B 74 页/7 表/118 图，数量不退化。

### 兼容

- CLI 命令、JS API 导出名、docx 产物、profile 语法全部不变。
- 内部路径（`src/docx/...` 等）不再承诺稳定：调用方只从包入口 `src/index.js` 取能力。

## 0.3.0 — 2026-12-10

### 变更

- 仓库改名 `mdbook`，CLI 改为 `mdbook`。
- 运行时代码移入 `40-build/`；仓库根只保留编号目录和顶层文件，对齐 SimLab 的生命周期结构。
- 新增 `00-admin`、`20-spec`、`30-design`、`50-verify`、`60-deliver`、`70-operate`、`80-derived` 文档体系。

### 兼容

- 内部 docx 标记样式仍保留 `mdword*` 与 `<!-- mdword:pagebreak -->`，以兼容已有文档；不要批量改成 `mdbook*`。
- 旧的 `MDWORD_HOME` 环境变量仍可作为 `MDBOOK_HOME` 的回退。

## 0.2.0 — 2026-12-10

### 新增

- `md2html`：单 Markdown → HTML。
- `book html`：Markdown 书集合（manifest）→ HTML 书。
- `book docx`：Markdown 书集合 → 合订 Word。
- `book import`：Word 书集合 → Markdown 书集合（含图片落地、封面/目录剥离）。
- `book check`：检查 manifest 文件齐全。
- JS API：`mdToHtml`、`bookToHtml`、`bookToDocx`、`wordToBook`、`loadManifest`、`buildBookModel`。
- 通用书壳：左侧篇/章/节目录、右侧本页目录、搜索、上下节、回到顶部、深浅色、打印样式。

### 修复

- 有序列表跨节连续编号：每个有序列表写 `startOverride`，不再从 77 这类数字续排。
- `attach` 相关资源路径问题保持原有行为；书集合方向改为预拼装并绝对化图片路径。

### 文档

- 新增能力矩阵、转换损失矩阵、测试矩阵、发布说明。
- README 增加多向转换与损失说明。

## 0.1.0

- 初始版本：配置档驱动的 Markdown ⇄ Word 双向转换。
