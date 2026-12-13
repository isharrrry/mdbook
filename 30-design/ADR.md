---
id: design-adr
title: 架构决策记录
owner: mdbook
status: active
sources: [概要设计.md, 设计文档包/02-总体架构.md]
updated: 2026-12-10
---

# 架构决策记录

| 编号 | 决策 | 理由 | 代价 |
| :-- | :-- | :-- | :-- |
| ADR-001 | 运行时代码放 `40-build/`，仓库根只留编号目录 | 对齐 SimLab；根目录可读 | 调用方要改 `MDBOOK_HOME`/路径 |
| ADR-002 | 内部 docx 标记保留 `mdword*` | 已有 docx 可回读 | 名字与新包名不一致 |
| ADR-003 | HTML 用 marked，docx 用 mdast/OOXML | HTML 迭代快；docx 要精确控制 | 两套渲染器，视觉不逐页一致 |
| ADR-004 | 书集合只认 manifest，不写 chapter.yaml | 减少每文件配置 | 章节顺序依赖目录/文件名 |
| ADR-005 | docx 的 mermaid 预渲染 PNG；HTML 保留源码运行时渲染 | 各自载体最稳 | 两种产物的 mermaid 形式不同 |
| ADR-006 | Word 导入按文件拆章，封面/目录启发式剥离 | 通用、可预测 | 不按 Word 标题自动拆章 |
| ADR-007 | 文档体系六簇合并（40→18），命名规则：二级目录不带数字前缀、活文档不带版本号、归档件带 | 同一事实只写一份，减少维护漂移 | 合并期需同步交叉引用；以 `check-links` 脚本防复发 |
| ADR-008 | 代码分层 `application/` + `adapters/`，格式实现经端口注入，`src/index.js` 为唯一组合根 | 内外分离可被 `check-boundaries` 机械检查；公共 API 签名不变 | 新增适配器要改组合根装配；应用层函数改为工厂形态 |
| ADR-009 | 阈值拆分：`docx/write.js`（1488 行）拆为编排+7 分片；`bin/mdbook.js` 360→40 行；`core/xml.js` 移入 docx | 对齐 R7 规模化阈值与 V9 入口瘦 | 分片共享 ctx 结构；一次大 diff 需要双手册回归兜底 |

## 破例登记

当前 `check-boundaries` 五条规则**零破例**。规范约定：任何偏离必须在此登记，否则视为缺陷；空表是常态。
