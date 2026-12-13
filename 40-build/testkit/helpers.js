import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SAMPLES = join(ROOT, 'samples');
export const MATERIALS = join(ROOT, '..');

export function tmpDir(tag = 'mdword') {
  return mkdtempSync(join(tmpdir(), `${tag}-`));
}

export function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* 忽略清理失败 */ }
}

export function writeTemp(dir, name, content) {
  const p = join(dir, name);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, 'utf8');
  return p;
}

export const DEMO_MD = `# 标题一

正文段落，含**加粗**、*斜体*、~~删除~~、\`代码\` 与 [链接](https://example.com)。

## 标题二

- 列表一
- 列表二
  - 嵌套一

1. 有序一
2. 有序二

> 引用一行
> 引用二行

> [!WARNING]
> 警示块

### 标题三

| 列 A | 列 B | 列 C |
| :--- | :--- | ---: |
| a1 | b1 | 1 |
| a2 | b2 | 2 |

\`\`\`js
const a = 1;
\`\`\`

---

结尾。
`;
