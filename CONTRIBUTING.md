# 贡献约定

规则、结构与坑都在 [`AGENTS.md`](AGENTS.md)，这里只留最关键的几条。

## 先读

- [`AGENTS.md`](AGENTS.md)：结构、命令、硬约定、坑。
- [`30-design/转换损失矩阵.md`](30-design/转换损失矩阵.md)：任何转换方向改动都要同步这张表。
- [`20-spec/能力矩阵.md`](20-spec/能力矩阵.md)：当前支持的方向与入口。

## 提交前（三条全绿）

```bash
cd 40-build
npm test                      # 75 个用例
npm run check:boundaries      # 分层依赖门禁
node 50-verify/scripts/check-links.mjs   # 仓库根执行，文档断链检查
```

新增转换方向时至少补：一个正常路径用例 + 一个损失/边界用例 + 同步能力矩阵、损失矩阵、CHANGELOG。

## 代码边界（机械检查，零破例）

- `src/application/**` 不 import `src/adapters/**` 与格式技术包；格式实现经端口注入，由组合根 `src/index.js` 装配。
- 只有 `src/index.js` 允许同时依赖 application 与 adapters；`bin/mdbook.js` 只 import `src/index.js`。
- 公共 API 导出名由 `test/public-api.test.js` 锁死；内部重构不得改名。
- 不在代码里写死本机盘符；路径由参数、manifest 或环境变量传入。
