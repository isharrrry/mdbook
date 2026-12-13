/**
 * CLI 单文件子命令 handler（入站适配器）：协议转换——参数/文件 → 用例调用 → 打印。
 * 所有业务能力经 createCommands(api) 注入，本层不直接 import 出站适配器。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { InputError, RoundTripError, ValidationError } from '../../../errors.js';
import { defaultOutput } from './args.js';
import { USAGE } from './usage.js';

export function createCommands(api) {
  const {
    md2docx, docx2md, mdToHtml, learnProfile, loadProfile,
    verifyRoundTrip, inspectDocx, formatInspect, validateDocx, updateWordFields,
  } = api;

  const log = (m) => console.log(m);

  /**
   * -t 与 -p 的组合：
   *   · 只给 -t ：现场对模板做一次 learn，排版参数照模板来（一步到位）
   *   · -t + -p ：配置档的判定照 -p，模板换成 -t
   *   · 都不给  ：内置默认档（无模板，通用样式）
   */
  async function resolveProfileOption(profilePath, templatePath) {
    if (!templatePath) return profilePath;
    const abs = resolve(String(templatePath));
    if (!existsSync(abs)) throw new InputError(`模板不存在: ${abs}`);
    if (profilePath) return { ...loadProfile(profilePath).raw, template: abs };
    const learned = await learnProfile({ docxPath: abs, name: basename(abs, '.docx') });
    const low = learned.review.filter((r) => r.confidence < 0.7).length;
    log(`ℹ 已按模板「${basename(abs)}」现场反解排版参数（${low} 项低置信度；想固定下来就 mdbook learn 存成 yaml 再 -p）`);
    return learned.profile;
  }

  function writeReport(path, data) {
    if (!path) return;
    mkdirSync(dirname(resolve(path)), { recursive: true });
    writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
  }

  function fail(msg, showUsage = true, exitCode = 1) {
    console.error(`✘ ${msg}${showUsage ? `\n\n${USAGE}` : ''}`);
    process.exitCode = exitCode;
  }

  function reportWarnings(warnings) {
    const uniq = [...new Set(warnings)];
    if (!uniq.length) return;
    console.log(`ℹ ${uniq.length} 条提示：`);
    for (const w of uniq.slice(0, 20)) console.log(`  · ${w}`);
    if (uniq.length > 20) console.log(`  · 其余 ${uniq.length - 20} 条省略（见 --report）`);
  }

  async function runCommand(cmd, args, output, profilePath) {
    const input = args._[0] ?? args.i ?? args.input;
    switch (cmd) {
      case 'md2docx': {
        if (!input) return fail('缺少输入 md 文件');
        const out = output ?? defaultOutput(input, 'docx');
        if (existsSync(out)) log(`ℹ 覆盖已有文件 ${out}`);
        // --no-svg-convert：保留 SVG 原图（默认会转成 PNG，因为 Word 2016 以前不认 SVG）
        let profileInput = profilePath;
        if (args['no-svg-convert']) {
          const raw = profileInput && typeof profileInput === 'object' ? profileInput : loadProfile(profileInput).raw;
          profileInput = { ...raw, render: { ...(raw.render ?? {}), svg: { ...(raw.render?.svg ?? {}), convert: false } } };
        }
        const res = await md2docx({ input, output: out, profile: profileInput, log: () => {} });
        reportWarnings(res.warnings);
        log(`✔ 生成 ${out} （${(res.buffer.length / 1024).toFixed(1)} KB，${res.ir.children.length} 个顶层块）`);
        writeReport(args.report, { warnings: res.warnings, report: res.report });
        // 目录页码需要真排版引擎：默认交给本机 Word/WPS 更新一次（--no-finalize 可跳过）
        const wantFields = args['no-finalize'] !== true && res.profile.raw?.finalize?.updateFields !== false;
        if (wantFields) {
          const r = await updateWordFields(out);
          log(
            r.ok
              ? `✔ 目录与页码已按实际排版更新（共 ${r.pages ?? '?'} 页${r.tocEntries ? `，目录 ${r.tocEntries} 条` : ''}，Word 打开即是终稿）`
              : `ℹ 未更新目录页码：${r.reason}（打开后 Ctrl+A、F9 可手动更新）`
          );
        }
        return;
      }
      case 'docx2md': {
        if (!input) return fail('缺少输入文件（.docx 或 .doc）');
        const out = output ?? defaultOutput(input, 'md');
        if (existsSync(out)) log(`ℹ 覆盖已有文件 ${out}`);
        const res = await docx2md({ input, output: out, profile: profilePath, assetDir: args.assets ?? 'assets' });
        reportWarnings(res.warnings);
        log(`✔ 生成 ${out} （${res.markdown.length} 字符，图片 ${res.assets.length} 张）`);
        writeReport(args.report, { warnings: res.warnings, assets: res.assets });
        return;
      }
      case 'md2html': {
        if (!input) return fail('缺少输入 md 文件');
        const out = output ?? defaultOutput(input, 'html');
        const res = mdToHtml({ input, output: out, title: args.title });
        log(`✔ 生成 ${res.outFile} （${res.sections} 节${res.placeholders ? `，${res.placeholders} 个占位` : ''}）`);
        return;
      }
      case 'learn': {
        if (!input) return fail('缺少模板 docx');
        // 默认输出：与模板同目录同名，扩展名换 .yaml
        const out = output ?? defaultOutput(input, 'yaml');
        const res = await learnProfile({ docxPath: resolve(input), name: basename(input, '.docx') });
        writeFileSync(out, res.yaml, 'utf8');
        const low = res.review.filter((r) => r.confidence < 0.7);
        log(`✔ 生成配置档 ${out} （review 已并入该文件末尾，${low.length} 项待确认）`);
        if (args.review) {
          const reviewPath = typeof args.review === 'string' ? args.review : out.replace(/\.ya?ml$/i, '.review.json');
          writeFileSync(reviewPath, JSON.stringify(res.review, null, 2), 'utf8');
          log(`  另存了一份独立清单 ${reviewPath}`);
        }
        for (const r of res.review) {
          const flag = r.confidence >= 0.7 ? '✔' : '⚠';
          log(`  ${flag} ${r.path.padEnd(22)} conf=${r.confidence.toFixed(2)}  ${r.evidence ?? ''}`);
        }
        return;
      }
      case 'verify': {
        if (!input) return fail('缺少输入 md 文件');
        const res = await verifyRoundTrip({ input, profile: profilePath });
        if (res.same) {
          log('✔ 往返一致：md → docx → md 幂等');
        } else {
          log('✘ 往返存在差异：');
          log(res.diff);
          // 失败也要把告警给全，再以类型化错误抛出（退出码 2 由 main 的 catch 统一映射）
          reportWarnings(res.warnings);
          throw new RoundTripError('往返不一致，见上方差异');
        }
        reportWarnings(res.warnings);
        return;
      }
      case 'inspect': {
        if (!input) return fail('缺少 docx 文件');
        const res = await inspectDocx(readFileSync(input));
        console.log(formatInspect(res, input));
        return;
      }
      case 'check': {
        if (!input) return fail('缺少 docx 文件');
        await checkDocx(input);
        return;
      }
      default:
        console.log(USAGE);
    }
  }

  async function checkDocx(file) {
    const res = await validateDocx(readFileSync(file));
    for (const e of res.errors) console.log(`✘ ${e}`);
    for (const w of res.warnings) console.log(`⚠ ${w}`);
    if (res.ok) {
      const s = res.stats;
      console.log(
        `✔ 通过：${s.xmlParts} 个 XML 零件良构 · ${s.paragraphs} 段 · ${s.tables} 表 · ${s.images} 图 · ${s.sections} 节 · ${s.rels} 条关系`
      );
    } else {
      throw new ValidationError('docx 校验失败，见上方错误');
    }
  }

  return { runCommand, resolveProfileOption, writeReport, reportWarnings, fail, checkDocx };
}
