# mdbook

**用一份配置档驱动 Markdown ⇄ Word / HTML 多向转换：单文件、书集合都能走；Word 模板可以"读成"配置，Markdown 也能组装成 HTML 书或合订 Word。**

[![github](https://img.shields.io/badge/GitHub-isharrrry%2Fmdbook-181717?logo=github)](https://github.com/isharrrry/mdbook)
[![gitee](https://img.shields.io/badge/Gitee-the50w%2Fmdbook-C71D23?logo=gitee)](https://gitee.com/the50w/mdbook)
[![ci](https://github.com/isharrrry/mdbook/actions/workflows/ci.yml/badge.svg)](https://github.com/isharrrry/mdbook/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40the50w%2Fmdbook)](https://www.npmjs.com/package/@the50w/mdbook)
[![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)
[![tests](https://img.shields.io/badge/tests-75%2F75-brightgreen)](40-build/test)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

它不是又一个 pandoc 包装，解决的是 pandoc 不好解决的两件事：

1. **风格一致**——产出 docx 直接复用模板的 `styles.xml / numbering.xml / theme / 页眉页脚 / 页面设置`，而不是"从零造一个长得像的 Word"。
2. **映射可编程**——`MD 元素 → 语义角色 → 排版参数` 三段式写在 YAML 里；封面、目录、页眉页脚、特殊替换、附加页、章节裁剪都是一等公民。

> 0.2.0 起新增：`md2html`、`book html`、`book docx`、`book import`；0.3.0 起仓库改名 `mdbook`，运行时包移入 `40-build/`。
> **每个方向会损失什么，以 [`30-design/转换损失矩阵.md`](30-design/转换损失矩阵.md) 为准**；本文只给命令与能力概览。

---

## 安装

```bash
# 任选一个镜像源
git clone https://gitee.com/the50w/mdbook.git mdbook      # Gitee
git clone https://github.com/isharrrry/mdbook.git mdbook  # GitHub
cd mdbook/40-build
npm install          # 9 个运行时依赖，纯 JS，无原生编译
node bin/mdbook.js --help
```

也可以直接用 npm 包：

```bash
npm install @the50w/mdbook            # npmjs（发布后即可用）
# GitHub Packages 源：在 .npmrc 里加一行 @isharrrry:registry=https://npm.pkg.github.com
npm install @isharrrry/mdbook
```

需要 Node ≥ 18（开发验证于 Node 24）。想读 `.doc` 旧格式，可选装 `word-extractor`（已在 `optionalDependencies`，`npm install` 默认会装）。
以下命令默认都在 `40-build/` 下执行；从仓库根跑时改成 `node 40-build/bin/mdbook.js`。

---

## 快速开始

```bash
# 方向按扩展名判断，输出落在输入同级同名文件
node bin/mdbook.js 文档.md          # → 文档.docx
node bin/mdbook.js 文档.docx        # → 文档.md
```

仓库自带一套合成示例（无任何真实业务信息），可以直接跑：

```bash
node bin/mdbook.js examples/demo.md out/demo.docx -p examples/template.yaml
node bin/mdbook.js out/demo.docx   out/back.md   -p examples/template.yaml
node bin/mdbook.js check out/demo.docx            # 产物自检
```

### 多向转换与书集合

```bash
# 单文件
node bin/mdbook.js 文档.md                 # → docx
node bin/mdbook.js 文档.docx               # → md
node bin/mdbook.js md2html 文档.md -o 文档.html

# 书集合（manifest 见 20-spec/能力矩阵.md）
node bin/mdbook.js book html book.yaml -o out/index.html
node bin/mdbook.js book docx book.yaml -o out/book.docx
node bin/mdbook.js book import ./word目录 -o ./book目录 --title 书名
node bin/mdbook.js book check book.yaml

# 每个方向的开箱示例（合成的，随便跑）
node bin/mdbook.js examples/demo.md out/demo.docx -p examples/template.yaml          # md→docx
node bin/mdbook.js out/demo.docx out/demo.md -p examples/template.yaml               # docx→md
node bin/mdbook.js md2html examples/demo.md -o out/demo.html                         # md→html
node bin/mdbook.js book html examples/book/book.yaml -o out/book-html/index.html     # 书→html
node bin/mdbook.js book docx examples/book/book.yaml -o out/book-html/book.docx --no-finalize  # 书→docx
node bin/mdbook.js book import examples/word-book -o out/imported-book --title 示例导入书  # Word书→md书
node bin/mdbook.js learn examples/template.docx -o out/learned.yaml                  # 模板反解
node bin/mdbook.js verify examples/demo.md -p examples/template.yaml                 # 往返幂等
```

| 方向 | 入口 | 关键边界 |
| :-- | :-- | :-- |
| md → docx | `mdbook x.md` | Word 特有对象、脚注、公式不保真；mermaid 变图片 |
| docx → md | `mdbook x.docx` | 样式/页眉页脚/域/批注/修订丢失；合并单元格展平告警 |
| md → html | `mdbook md2html x.md` | 无 Word 分页/页码；mermaid 运行时渲染 |
| md 书 → html | `mdbook book html` | 书外链接不自动打包；无版本切换 |
| md 书 → docx | `mdbook book docx` | 标题层级会降级；跨章链接退化为文本 |
| Word 书 → md 书 | `mdbook book import` | 按文件拆章；封面/目录剥离是启发式 |

完整损失表见 [`30-design/转换损失矩阵.md`](30-design/转换损失矩阵.md)。

### JS API

```js
import {
  md2docx, docx2md,
  mdToHtml, bookToHtml, bookToDocx, wordToBook,
  loadManifest, buildBookModel,
} from '@the50w/mdbook';

await md2docx({ input: 'a.md', output: 'a.docx' });
await docx2md({ input: 'a.docx', output: 'a.md' });
mdToHtml({ input: 'a.md', output: 'a.html' });
bookToHtml({ manifestPath: 'book.yaml', output: 'out/index.html' });
await bookToDocx({ manifestPath: 'book.yaml', output: 'out/book.docx' });
await wordToBook({ input: 'word目录', outDir: 'book目录', title: '书名' });
```

## 仓库文档地图

| 你要找 | 去 |
| :-- | :-- |
| 仓库治理、写作契约、发布入口 | [`00-admin/`](00-admin/)、[`AGENTS.md`](AGENTS.md) |
| 能力、需求与验收判据、术语 | [`20-spec/`](20-spec/) |
| 概要设计与书集合设计 | [`30-design/概要设计.md`](30-design/概要设计.md)、[`30-design/书集合与输出.md`](30-design/书集合与输出.md) |
| 每个转换方向会丢什么 | [`30-design/转换损失矩阵.md`](30-design/转换损失矩阵.md) |
| 接口、CLI、JS API、manifest、退出码 | [`30-design/接口与数据契约.md`](30-design/接口与数据契约.md) |
| 决策与破例登记 | [`30-design/ADR.md`](30-design/ADR.md) |
| 测试策略、用例、记录与报告 | [`50-verify/`](50-verify/) |
| 安装部署、兼容迁移、发布检查单 | [`60-deliver/`](60-deliver/) |
| 排障手册 | [`70-operate/排障手册.md`](70-operate/排障手册.md) |
| 变更记录 | [`CHANGELOG.md`](CHANGELOG.md) |

---

## 一、怎么指定模板？有没有默认模板？

### 有默认模板——内置骨架

不给任何模板时用**程序内置的最小 docx 骨架**（只有 `Normal` + `Heading1..6`），排版参数全部来自 `profiles/default.yaml`。
也就是说：**零配置也能转**，得到一份干净、通用、不依赖外部模板的 Word。这份内置样式是：
A4 纵向、页边距 2.54/3.17cm、正文 10.5pt 宋体 1.5 倍行距首行缩进 2 字符、标题黑体、表格细边框、首页封面 + 目录 + 正文三节。

### 指定模板有三种方式

**① `-t / --template`：一句话用某个 docx 当模板（最省事）**

```bash
node bin/mdbook.js 文档.md -t 公司模板.docx
```

不给 `-p` 时，工具会**现场对该模板做一次反解**（等同 `learn`），把你的字体字号、页面、页眉页脚照搬过来，并提示有几项低置信度判定。
适合"我就试一下这个模板效果"。

**② `-p / --profile`：用反解好的配置档（可复现、可版本管理、可微调）**

```bash
node bin/mdbook.js learn 公司模板.docx -o templates/公司模板.yaml   # 一次性
node bin/mdbook.js 文档.md -p templates/公司模板.yaml                # 以后每次
```

**③ `-t` + `-p` 同时给**：判定规则照 `-p`，模板换成 `-t`（同一套配置套不同模板文件）。
页面（纸张/方向/页边距/页眉页脚）来自 `-t`，角色排版参数来自 `-p`。

> 一个容易踩的细节：`learn` 产出的配置里，标题通常写成 `styleId + inheritStyle: true`，意思是**外观交给模板样式**。
> 这种条目在换 `-t` 时会跟着新模板变（这正是"模板优先"的语义）。
> 想让某级标题的字号固定、不随模板变，把它改成 `inheritStyle: false` 并显式写 `font.size`。

优先级：`-p` 里的 `template:` 字段 < `-t` 指定的文件 < 都没有则用内置骨架。
配置档里的 `template:` 支持相对路径（相对该 yaml 所在目录），方便整包搬走。

> 模板只**读取**、不修改。产出里只带走样式表、编号定义、主题、页眉页脚和页面设置；
> 模板里没被引用的图片会被自动剔除（`keepTemplateMedia: true` 可关），所以拿一份 19MB 的真实文档当模板，产出也不会凭空胖 19MB。

---

## 二、命令

```
mdbook <in.md>                    # → 同目录同名 .docx（方向由扩展名判断）
mdbook <in.docx|in.doc>           # → 同目录同名 .md（.doc 只取纯文本）
mdbook <in> <out> [-t 模板.docx] [-p 配置.yaml] [--report r.json] [--assets assets]
mdbook learn   <模板.docx> [out.yaml]      # 反解模板 → 一个 yaml（含 review 段）
mdbook verify  <in.md> [-p 配置.yaml]      # md→docx→md 幂等性，差异退出码 2
mdbook inspect <in.docx>                  # 样式/编号/分节勘察
mdbook check   <in.docx>                  # 零件齐全 + XML 良构 + 关系可解析，失败退出码 3
```

`md2docx` / `docx2md` 子命令仍可用，等价于上面的简写。

`check` 覆盖：必需零件存在、全部 XML 零件良构（自研校验器，零 DOM 依赖）、`r:id/r:embed` 都能在 rels 里解析、rels 的非外部目标零件存在、`numPr` 引用的 `numId` 有定义、`sectPr` 单例元素不重复、body 非空且以 `sectPr` 结尾。

---

## 三、配置档：一个文件管双向

```yaml
version: 1
template: 公司模板.docx        # 相对本 yaml 所在目录

styles:                        # ← md → docx：语义角色 → 排版
  body: { font: { size: 12pt, eastAsia: 宋体 }, para: { line: 1.75, firstLineChars: 200, align: both } }
  h1:   { styleId: "2", inheritStyle: true }     # 直接绑模板里已存在的样式
map:
  heading1: { role: h1 }
  paragraph: { role: body }
fromWord:                      # ← docx → md：样式/字号 反查成 MD 元素
  styleRole: { '标题 1': heading1, 'Heading 2': heading2 }
  fingerprintFallback: true
```

| 段 | 作用 | 关键键 |
|---|---|---|
| `template` / `templateMode` | 模板 docx 与正文处理方式（`replace`\|`keep`） | — |
| `extends` | 继承另一份配置档，只写差异（做 A/B 变体） | — |
| `vars` | 覆盖封面/页眉变量（`title` `docNo` `version` `company` `date`），用于没有 front matter 的 md | — |
| `page` / `theme` | 页面分节、字体颜色变量（`$theme.colors.accent` 引用） | `size` `margins` `paginate.bodyStart` |
| `styles` | 每个语义角色的排版 | `font.{size,bold,italic,eastAsia,ascii,color,shading}`、`para.{align,line,spaceBefore,spaceAfter,firstLineChars,left,hanging,outlineLvl,keepNext,borders,shading,snapToGrid}` |
| `map` | MD 元素 → 角色 | `heading1..6` `paragraph` `list` `blockquote` `codeBlock` `inlineCode` `table`+`headRole` `caption` `image` `hr` `pageBreak` `callout` |
| `cover` | 封面 | `layout[]`（`text`/`spacer`/`image`，支持 `if` 与 `{{ 变量 }}`） |
| `toc` | 目录 | `depth` `title` `updateFieldsOnOpen` |
| `headerFooter` | 页眉页脚 | `{page} {pages} {title} {docNo} {version} {author} {company} {date}` |
| `replace` | **特殊替换** | `normalize[]` `tokens` `rules[]`（作用域 `text/heading/code/table/link`） |
| `attach` | **特殊附加** | `[{ when, at:{end:'doc'\|after:'h1:标题'}, type:'md'\|'text'\|'pageBreak', source/value }]` |
| `crop` | **特殊裁剪** | `includeSections[]` `excludeSections[]`（`*` 通配）`maxHeadingDepth` `dropNodes[]` `limits.*` `onOverflow: warn\|truncate\|error` |
| `fromWord` | 反查规则 | `styleRole{}` `fingerprintFallback` `headingBySize` `aggregate.{list,code,quote}` `image.namePattern` |
| `review` | `learn` 写入的人工确认清单（加载时忽略，可整段删除） | — |

长度可写 `10.5pt / 2.54cm / 420twip`，颜色 `#1F3864` 或 `1F3864`。

---

## 四、它是怎么做到"风格一致 + 可逆"的

1. **模板注入**：只重写 `word/document.xml` 的 body，保留 `styles.xml / numbering.xml / theme / header*.xml / footer*.xml / fontTable.xml / sectPr`。模板里能做的都能继承。模板正文若有 `{{cover}}` / `{{toc}}` / `{{content}}` 锚点段落，则按锚点就地替换。
2. **三段式映射**：换模板只改 `styles` + `template`，`map` 不动；`learn` 反解也只填 `styles` 与 `fromWord`。
3. **样式即标记**：Word 没有的语义（代码语言、提示框种类、分隔线、引用内嵌列表、自动封面目录）各建一个真实段落样式 `mdwordCode_js / mdwordCallout_warning / mdwordHr / mdwordQuote_li / mdwordCover_*`，回读时 100% 认得出——这是可逆的抓手，而且在 Word 样式窗格里可见可改。
4. **语义级幂等校验**：`verify` 比的是 AST 而不是文本，先做四类归一化（强调嵌套顺序、相邻同格式段合并、段边界空白、键序），所以它说"一致"是真的语义一致。

---

## 五、模板反解（learn）

```
判定顺序（每步都留证据与置信度）
 1. 样式层    outlineLvl / 样式名（heading N、标题 N）
 2. 指纹聚类  (字体,字号,加粗,缩进,对齐,行距,底纹,边框) 分组，出现最多的非表格非列表段 = 正文
 3. 字号排序  比正文大的字号从大到小 → h1..h6（居中且只出现一次的多为封面文字，排除）
 4. 结构特征  等宽字体 → 代码；左边框 → 引用；numPr → 列表；表格内主字号/首表边框 → 表格
 5. 页面      sectPr → 尺寸与页边距；docDefaults/Normal → 默认字体字号
```

结论写进**一个文件**（`模板.docx` → `模板.yaml`，同目录同名），末尾带 `review:` 段：

```yaml
# mdbook 配置档 —— 反解自「模板.docx」
# 同一个文件驱动两个方向：
#   md → docx ：styles / map / cover / toc / headerFooter / replace / attach / crop
#   docx → md ：fromWord
# ⚠ 2 项判定置信度 < 0.7，需要你确认；明细见文件末尾 review: 段（不影响使用，可整段删除）
...
review:
  - path: styles.code
    role: code
    confidence: 0.65
    evidence: 等宽字体 Consolas，1 段
```

`confidence ≥ 0.9` 来自真实样式；`0.6~0.7` 是推断，建议开 Word 核对一眼；`0.0` 是没找到。
想提高置信度最省事的办法：在 Word 里把标题套用「标题 1/2/3」样式，再 `learn` 一次。

**为什么不追求全自动**：中文文档绝大多数没有样式、全是直接格式。字号推断能给可用起点，但"这段 12pt 加粗是三级标题还是强调"只有人能判。猜错却静默通过，比让人扫一眼 review 危险得多。

---

## 六、双向保真的边界

**无损（往返后 AST 完全一致）**：标题层级、段落、加粗/斜体/删除线、行内代码、链接、图片（尺寸与图注）、有序/无序/嵌套列表、任务列表、表格（含列对齐）、代码块（含语言）、引用（含引用内的列表与代码）、GFM 提示框、分隔线、分页符。

**有损，且原因明确**（一律进 `warnings` 并落盘报告，不静默）：

| 项目 | 原因 |
|---|---|
| 强调嵌套顺序 | Word 只有 b/i/strike 开关，无嵌套概念（渲染效果一致） |
| 软换行 vs 硬换行 | `w:br` 不区分 |
| 表格合并单元格 / 单元格内多段落 | GFM 表达不了，回读时补齐空单元格并告警 |
| 引用嵌套层级 | Word 用缩进表示，回读展平 |
| mermaid / 公式 | 不渲染，作为代码块原样保留；OMML 只保留不换算 |
| 浮动图片、文本框、图表、SmartArt、修订、批注 | Word 特有，无 MD 对应，回读时跳过并告警 |
| 脚注 | 需要额外 part 与引用关系，当前降级为正文并告警 |

---

## 七、目录结构与哪些必需

```
mdbook/
├── 00-admin/          文档写作契约
├── 10-input/          只读输入件（预留）
├── 20-spec/           能力矩阵、需求与验收判据、术语表
├── 30-design/         概要设计、书集合与输出、接口契约、损失矩阵、ADR
├── 40-build/          运行时包（npm 根）
│   ├── package.json
│   ├── bin/mdbook.js  CLI（≤40 行入口）
│   ├── src/           业务代码（application/ + adapters/ 分层，index.js 组合根）
│   ├── scripts/       check-boundaries.mjs 边界门禁
│   ├── profiles/      default.yaml、gjb-tech.yaml
│   ├── examples/      合成示例
│   ├── test/ testkit/ 用例与夹具
│   └── out/           产物（gitignore）
├── 50-verify/         测试策略与用例、测试记录与报告、scripts/check-links.mjs
├── 60-deliver/        安装与部署、兼容与迁移、发布检查单、发布说明归档件
├── 70-operate/        排障手册
├── README.md          仓库入口
└── AGENTS.md          接手规则
```

| 路径 | 必需性 |
|---|---|
| `40-build/src/` + `40-build/bin/` | **运行时必需** |
| `40-build/profiles/default.yaml` | **运行时必需**（每次加载配置都以它为基底） |
| `40-build/package.json` + `40-build/node_modules/` | **运行时必需**（`word-extractor` 为可选依赖，缺了只影响 `.doc`） |
| `40-build/examples/` | 示例，可删 |
| `40-build/test/` `40-build/testkit/` | 开发用，可删 |
| `40-build/out/` | 生成物，可删 |

---

## 八、测试

```bash
cd 40-build && npm test                  # node --test，75 个用例，约 30s（含 docx 生成与 Word finalize）
cd 40-build && npm run check:boundaries  # 分层依赖方向门禁（application/adapters 五条铁律）
node 50-verify/scripts/check-links.mjs   # 仓库根执行：全仓 md 链接断链检查
```

覆盖单位与 XML 良构/子元素顺序、配置合并与 `extends`、元素映射与往返幂等（含真实规模文档：2151 行 / 57 表 / 21 个代码块）、裁剪/替换/附加、封面与页眉页脚、模板注入与锚点、图片内嵌与回读落地、模板媒体裁剪、无样式 docx 的字号推断、`.doc` 纯文本通道、公共 API 契约（只经 `src/index.js` 出口跑通六方向）、以及 8 个 CLI 端到端用例（真起进程）。

---

## 九、已知限制

1. **脚注**未实现（需新建 `footnotes.xml` 与全套引用），当前降级并告警。
2. **公式**只保留不换算（OMML→LaTeX 属独立工作项）。
3. **目录页码**依赖 Word 打开时更新域（已写 `<w:updateFields>`）。
4. **`.doc`（Word 97-2003）只取纯文本**：它是 OLE2 复合文档（`WordDocument` 流 + FIB + 片段表 + SPRM 属性），还原样式/表格这一层目前只有 Apache POI HWPF（Java）与 LibreOffice 做到了可用深度，纯 JS 无对等实现。所以 `docx2md 旧文件.doc` 会抽正文并告警，`learn` 会直接拒绝并提示另存为 `.docx`。
5. **不可表达内容的旁车文件（sidecar）未实现**：不支持的特性是"跳过 + 告警"，不是"暂存后原样写回"。
6. **不复刻 Word 排版引擎**（分页、浮动、分栏混排也不承诺"任意 Word 转成好看的 Markdown"）。旧文档先用 Word 做样式规范化，再转换，成本会低一个数量级。
7. **HTML 书与 Word 不是同一套排版引擎**：HTML 有目录/搜索/深浅色/上下节，Word 有分页/页眉页脚/目录页码；两者内容同源，但视觉不逐页一致。
8. **书集合不做版本快照**：版本用 git tag；`book html/docx` 都从当前工作稿生成。

---

## 十、贡献

- 跑 `npm test` 与 `npm run check:boundaries` 必须全绿；新增行为请配套用例。
- 代码分两层：`40-build/src/application/`（业务编排，零格式技术依赖）+ `40-build/src/adapters/`（格式适配器）；装配只在组合根 `40-build/src/index.js`。新增一种 MD 语法：`src/adapters/outbound/md/read.js` 归一化节点 → `src/adapters/outbound/docx/blocks.js`/`inline.js` 加渲染 → `src/adapters/outbound/md/write.js` 加 handler；要可逆就再给它一个 `mdwordXxx` 标记样式并在 `src/adapters/outbound/docx/read.js` 的 `resolveRole` 里认领（标记样式保留旧名，兼容已有 docx）。
- 提交前请确认没有把自己的公司文档/模板/产物带进来（`.gitignore` 已忽略 `out/`、`templates/`、`private/`）。

MIT License · 见 [LICENSE](./LICENSE)
