#!/usr/bin/env node
/**
 * mdbook CLI 入口：只做装配（R7，≤40 行，无业务判断）。
 * 参数解析、方向推断、子命令分发都在 src/adapters/inbound/cli/；
 * 所有用例函数由组合根 src/index.js 装配后经 runCli 注入。
 */
import { runCli, mapErrorExit } from '../src/index.js';

runCli(process.argv.slice(2)).catch(mapErrorExit);
