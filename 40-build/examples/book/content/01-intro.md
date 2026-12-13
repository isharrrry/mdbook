# 这本书是什么

这是一个用于验证书集合转换的合成示例，不包含任何真实项目内容。

## 能验证什么

| 方向 | 入口 |
| :-- | :-- |
| md 书 → html | `mdword book html examples/book/book.yaml` |
| md 书 → docx | `mdword book docx examples/book/book.yaml` |

```mermaid
flowchart LR
  A[Markdown] --> B[HTML]
  A --> C[Word]
```
