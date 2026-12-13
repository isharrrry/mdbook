# 示例目录

全部内容是**合成的**，不含任何真实业务信息，可以随便看、随便改、随便提交。

| 文件 | 说明 |
|---|---|
| `demo.md` | 示例 Markdown：front matter、三级标题、列表、表格、代码、引用、提示框、分隔线 |
| `template.docx` | 示例 Word 模板（由本工具按 `_seed.yaml` 生成，7KB） |
| `template.yaml` | 用 `learn` 从 `template.docx` 反解出来的配置（一个文件管双向，末尾带 `review:` 段） |
| `_seed.yaml` | 生成 `template.docx` 用的"假想公司体例"（正文 12pt 仿宋 / 行距 1.75 / 标题黑体）。留着只为可复现 |
| `book/` | 书集合示例：`book.yaml` + 两个合成章节 |
| `word-book/` | 「Word 书 → md 书」导入方向示例：两份合成 docx（由 `src/` 里的 md 按 template.yaml 生成） |

## 三种用法

```bash
cd 40-build

# 1) 直接拿模板转（不写配置档：现场反解模板的排版参数）
node bin/mdbook.js examples/demo.md out/demo.docx -t examples/template.docx

# 2) 用反解好的配置转（可改可 diff，可复用）
node bin/mdbook.js examples/demo.md out/demo.docx -p examples/template.yaml

# 3) 反向：Word → Markdown，同一份配置反查样式语义
node bin/mdbook.js out/demo.docx out/demo.md -p examples/template.yaml
```

## 想重新生成这套示例

```bash
node bin/mdbook.js examples/demo.md examples/template.docx -p examples/_seed.yaml
node bin/mdbook.js learn examples/template.docx -o examples/template.yaml
# learn 写出的是绝对路径，手动改成相对路径 template.docx 才能随仓库搬走
```
