/**
 * CLI 主流程（入站适配器）：参数 → 方向推断 → 分发到子命令 handler。
 * 能力由组合根经 createCli(api) 注入；bin/mdbook.js 只调用 runCli。
 */
import { MdbookError } from '../../../errors.js';
import { inferCommand, parseArgs } from './args.js';
import { USAGE } from './usage.js';
import { createCommands } from './commands.js';
import { createBookCommands } from './book.js';

const SUBCOMMANDS = new Set(['md2docx', 'docx2md', 'md2html', 'book', 'learn', 'verify', 'inspect', 'check']);

export function createCli(api) {
  const commands = createCommands(api);
  const bookCommands = createBookCommands({ ...api, fail: commands.fail });
  const { runCommand, resolveProfileOption, fail } = commands;
  const log = (m) => console.log(m);

  async function runCli(argv) {
    if (!argv.length || ['-h', '--help', 'help'].includes(argv[0])) {
      console.log(USAGE);
      return;
    }

    // 子命令优先；不是子命令就把第一个参数当输入文件，按扩展名推方向
    let cmd = argv[0];
    let rest = argv.slice(1);
    if (!SUBCOMMANDS.has(cmd)) {
      const inferred = inferCommand(cmd);
      if (!inferred) {
        return fail(`无法根据扩展名判断方向：${argv[0]}\n支持 .md → docx、.docx/.doc → md`, false);
      }
      cmd = inferred;
      rest = argv;
    }
    if (cmd === 'book') return bookCommands.runBook(rest);
    const args = parseArgs(rest);
    const output = args.o ?? args.output ?? args._[1];
    const profilePath = args.p ?? args.profile;
    const profileOption = await resolveProfileOption(profilePath, args.t ?? args.template);

    // .doc（Word 97-2003）只在 docx2md 里有意义：其它命令先给可执行的提示
    const fileArg = args._[0] ?? args.i ?? args.input;
    if (fileArg && /\.doc$/i.test(fileArg) && cmd !== 'docx2md') {
      if (cmd === 'learn') {
        return fail(
          'learn 需要 .docx 的样式信息，.doc 里取不到。两条路：\n' +
            '  1) 用 Word/WPS 打开「另存为 .docx」后再 learn\n' +
            '  2) 装了 LibreOffice 就：soffice --headless --convert-to docx "' + fileArg + '"',
          false
        );
      }
      return fail(`.doc 只支持提取纯文本（mdbook 旧文档.doc）；${cmd} 请先把文件另存为 .docx`, false);
    }
    return runCommand(cmd, args, output, profileOption);
  }

  return runCli;
}

/** 把错误统一映射成退出码：类型化错误用自带的 exitCode，其余一律 1 */
export function mapErrorExit(e) {
  if (process.env.MDBOOK_DEBUG) console.error('✘', e?.stack ?? e);
  else console.error(`✘ ${e?.message ?? e}`);
  process.exitCode = e instanceof MdbookError ? e.exitCode : 1;
}
