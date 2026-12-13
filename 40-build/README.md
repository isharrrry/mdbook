# mdbook（npm 包）

这是 mdbook 的运行时代码包。仓库根目录是文档与治理入口；npm 包只包含 `bin/`、`src/`、`profiles/`、`examples/`、`README.md`、`LICENSE`。

## 安装与运行

```bash
npm install
node bin/mdbook.js --help
```

## 常用命令

```bash
# 单文件
node bin/mdbook.js 文档.md
node bin/mdbook.js 文档.docx
node bin/mdbook.js md2html 文档.md -o 文档.html

# 书集合
node bin/mdbook.js book check book.yaml
node bin/mdbook.js book html book.yaml -o out/index.html
node bin/mdbook.js book docx book.yaml -o out/book.docx
node bin/mdbook.js book import ./word目录 -o ./book目录 --title 书名
```

## 测试

```bash
npm test                 # node --test，全量用例
node scripts/check-boundaries.mjs   # 分层依赖方向门禁（五条铁律）
```

方向、损失边界、测试策略与发布说明在仓库根的编号目录（npm 包不含这些目录，请从仓库阅读）：

- `20-spec/能力矩阵.md`
- `30-design/转换损失矩阵.md`
- `50-verify/测试策略与用例.md`
- `60-deliver/发布说明-0.3.0.md`
