# AGENTS.md · mdbook

> 接手本仓的 AI 或人，开工先读本文件。本文件只写：结构、命令、约定、坑、验证口径。
> 最后核实：2026-12-13，版本 `0.3.1`。

## 0. 一分钟现状

| 项 | 值 | 怎么核 |
| :-- | :-- | :-- |
| 版本 | `0.3.1` | `40-build/package.json` |
| 运行环境 | Node ≥ 18（验证于 Node 24） | `node -v` |
| 单文件方向 | md→docx、docx→md、md→html | `node bin/mdbook.js --help` |
| 书集合方向 | md 书→html、md 书→docx、Word 书→md 书 | `mdbook book ...` |
| 测试 | `npm test`，75 个用例 | 最后一次全绿 2026-12-13 |
| 静态门禁 | `check-boundaries`（分层）、`check-links`（文档链接） | 见 §2 |
| 远端 | 无 | `git remote -v` |

## 1. 结构

运行时包在 `40-build/`；仓库根只留编号目录和顶层文件，结构参考 SimLab：

| 位置 | 放什么 |
| :-- | :-- |
| `40-build/bin/` | CLI 入口（≤40 行，只 import 组合根） |
| `40-build/src/index.js` | **组合根**：唯一允许 import 全部 adapters 并装配端口的地方 |
| `40-build/src/application/` | 应用层：pipeline、transform、book、core；**零适配器依赖**（格式实现经端口注入） |
| `40-build/src/adapters/` | 适配器：`inbound/cli`（CLI）、`outbound/{md,docx,html,manifest,profile,render,postprocess,doc}` |
| `40-build/src/errors.js` | 错误类型与退出码（1 参数/2 往返/3 校验） |
| `40-build/scripts/check-boundaries.mjs` | 分层依赖门禁（五条铁律零破例） |
| `40-build/profiles/` | 样式配置档；`default.yaml` 是基底 |
| `40-build/examples/` | 合成示例，可安全提交 |
| `40-build/test/` `40-build/testkit/` | 用例与夹具；新增行为必须配套用例 |
| `00-admin/` | 文档写作契约 |
| `20-spec/` | 能力矩阵、需求与验收判据、术语表 |
| `30-design/` | 概要设计、书集合与输出、接口契约、转换损失矩阵、ADR |
| `50-verify/` | 测试策略与用例、测试记录与报告、`scripts/check-links.mjs` |
| `60-deliver/` | 安装与部署、兼容与迁移、发布检查单、发布说明归档件 |
| `70-operate/` | 排障手册 |

## 2. 命令

```bash
cd 40-build
npm install
npm test                       # node --test，75 个用例
npm run check:boundaries       # 分层依赖方向门禁（五条铁律）
node bin/mdbook.js --help

# 单文件
node bin/mdbook.js 文档.md
node bin/mdbook.js 文档.docx
node bin/mdbook.js md2html 文档.md -o 文档.html

# 书集合
node bin/mdbook.js book html book.yaml -o out/index.html
node bin/mdbook.js book docx book.yaml -o out/book.docx
node bin/mdbook.js book import 目录或docx -o book目录 --title 书名
node bin/mdbook.js book check book.yaml

# 文档链接检查（仓库根执行）
node 50-verify/scripts/check-links.mjs
```

## 3. 硬约定

- 转换方向与损失边界以 [`30-design/转换损失矩阵.md`](30-design/转换损失矩阵.md) 为准；新增方向必须同时更新该表和测试。
- **分层铁律**（由 `check-boundaries` 机械检查，零破例）：`application/**` 不得 import `adapters/**` 与格式技术包（marked/jszip/yaml/micromark/mdast-util/mermaid/image-size）；`adapters/inbound` 不得 import `adapters/outbound` 实现；只有 `src/index.js` 允许同时依赖两层；`child_process` 只在 `render/`、`postprocess/`。新增适配器时去组合根装配，不要直接 import。
- 应用层用例是**工厂形态**（`createPipeline(ports)` 等），由组合根注入格式实现；公共 API 导出名由 `test/public-api.test.js` 锁死，不得改。
- md↔docx 的样式来自 profile；不要为了 HTML 方向把 Word 样式硬编码进 `src/adapters/outbound/html/render.js`。
- 书集合 manifest 只负责“收录什么、怎么排序”；不要求每个 md 维护 `chapter.yaml`。
- HTML 书壳、目录、搜索、上下节、深浅色、SVG 图标在 `src/adapters/outbound/html/template.js`；改 UI 只改这里。
- mermaid 在 docx 方向由 mdbook 渲染成图片；在 HTML 方向保留源码，由随书 `mermaid.min.js` 运行时渲染。两种载体的损失不同，见损失矩阵。
- 不在运行时源码里写死盘符；外部工具位置用参数/环境变量（如 `MDBOOK_HOME`/`MDBOOK_BROWSER`）。
- 提交前在 `40-build` 下跑 `npm test` 与 `npm run check:boundaries` 必须全绿；新增/修改转换方向必须补 `test/book.test.js` 或对应测试。

## 4. 常见坑

| 现象 | 根因 | 处置 |
| :-- | :-- | :-- |
| 书集合只收了一个 md | glob `**` 被单星号替换顺序破坏 | 先把 `**` 放占位符，再替换单星号（`src/application/book/model.js` 已处理） |
| Word 导入后带出封面/目录 | 生成的 docx 被再次当正文读回 | `wordToBook` 在检测到封面/目录/pagebreak 时从第一个 H1 截断 |
| HTML 里 mermaid 不渲染 | `startOnLoad` 只处理初始可见节点 | 每切一节调用 `mermaid.run({nodes})`（模板里已实现） |
| 图表引用 `hash.png` | 预渲染方案把源码丢了 | HTML 方向保留 `<pre class="mermaid">`，不要回退到 PNG |
| 交叉引用在 Word/HTML 里点不开 | 只支持同一书内/同目录的有限链接 | 见损失矩阵“链接”行；导出的书外引用会退化为文本 |
| 目录页码没更新 | 依赖 Word/WPS finalize | 用 `book docx` 默认 finalize；没装 Word 时 `--no-finalize` 只出草稿 |
| check-boundaries 报 R4/R7 | 新代码直接 import 了深层模块或绕过了组合根 | 只从 `src/index.js` 取能力；bin 只 import `src/index.js` |
| 改了 docx 渲染却找不到函数 | write.js 已拆成 7 个分片（media/styles/blocks/table/inline/frontmatter/assemble） | 按分片名找；跨分片调用是 ESM 循环引用，只允许函数级调用 |

## 5. 发布前

1. 在 `40-build` 下 `npm test` 全绿、`npm run check:boundaries` 全绿。
2. 仓库根 `node 50-verify/scripts/check-links.mjs` 全绿。
3. `node bin/mdbook.js book check examples/book/book.yaml`（在 `40-build` 下）。
4. `npm pack --dry-run` 看包内容，确认没有 `out/`、`node_modules/`、公司文档。
5. 更新 `CHANGELOG.md` 与 `60-deliver/发布检查单.md` 勾选。
6. 提交并打 tag；没有远端时先不 push。
