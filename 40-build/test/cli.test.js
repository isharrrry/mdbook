import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir, cleanup, DEMO_MD, ROOT } from '../testkit/helpers.js';
import { inspectDocx } from '../src/adapters/outbound/docx/inspect.js';

const BIN = join(ROOT, 'bin', 'mdbook.js');

/** 跑 CLI，返回 { stdout, stderr, code } —— 非零退出也当成结果返回 */
function cli(args, cwd) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
    return { stdout, stderr: '', code: 0 };
  } catch (e) {
    return { stdout: e.stdout?.toString() ?? '', stderr: e.stderr?.toString() ?? '', code: e.status ?? 1 };
  }
}

test('CLI：md 文件 → 同名 docx（无需指定方向与输出名）', () => {
  const dir = tmpDir('cli1');
  try {
    writeFileSync(join(dir, '文档.md'), DEMO_MD, 'utf8');
    const r = cli(['文档.md'], dir);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(join(dir, '文档.docx')), '应在同目录生成同名 docx');
    assert.match(r.stdout, /生成/);
  } finally {
    cleanup(dir);
  }
});

test('CLI：docx 文件 → 同名 md', () => {
  const dir = tmpDir('cli2');
  try {
    writeFileSync(join(dir, 'a.md'), DEMO_MD, 'utf8');
    assert.equal(cli(['a.md'], dir).code, 0);
    const r = cli(['a.docx'], dir);
    assert.equal(r.code, 0, r.stderr);
    const md = readFileSync(join(dir, 'a.md'), 'utf8');
    assert.match(md, /^# 标题一$/m);
    assert.match(r.stdout, /覆盖已有文件/, '覆盖同名 md 时应提示');
  } finally {
    cleanup(dir);
  }
});

test('CLI：显式输出与 -p 选项仍然可用', () => {
  const dir = tmpDir('cli3');
  try {
    writeFileSync(join(dir, 'a.md'), DEMO_MD, 'utf8');
    const r = cli(['a.md', join(dir, 'out', 'b.docx')], dir);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(join(dir, 'out', 'b.docx')));
  } finally {
    cleanup(dir);
  }
});

test('CLI：不认识的方向给出提示且非零退出', () => {
  const dir = tmpDir('cli4');
  try {
    writeFileSync(join(dir, 'x.txt'), 'hello', 'utf8');
    const r = cli(['x.txt'], dir);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /无法根据扩展名判断方向/);
  } finally {
    cleanup(dir);
  }
});

test('CLI：不带参数打印用法；-h 同样', () => {
  const dir = tmpDir('cli5');
  try {
    for (const args of [[], ['-h']]) {
      const r = cli(args, dir);
      assert.equal(r.code, 0);
      assert.match(r.stdout, /mdbook —— /);
      assert.match(r.stdout, /方向按扩展名判断/);
    }
  } finally {
    cleanup(dir);
  }
});

test('CLI：-t 直接给模板，不写配置档也能照模板排版', async () => {
  const dir = tmpDir('cli-t');
  try {
    copyFileSync(join(ROOT, 'examples', 'demo.md'), join(dir, 'd.md'));
    copyFileSync(join(ROOT, 'examples', 'template.docx'), join(dir, 't.docx'));
    const r = cli(['d.md', '-t', 't.docx'], dir);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /现场反解排版参数/, '应提示已按模板反解');
    const out = join(dir, 'd.docx');
    assert.ok(existsSync(out));
    const info = await inspectDocx(readFileSync(out));
    assert.ok(
      info.eastAsiaFonts.some((f) => f.startsWith('仿宋')),
      `应带上模板的正文中文字体，实际 ${info.eastAsiaFonts.join(',')}`
    );
    assert.ok(info.page.marginsCm[0] > 2.5, `应沿用模板页边距，实际 ${info.page.marginsCm.join('/')}`);
  } finally {
    cleanup(dir);
  }
});

test('CLI：-t 指向不存在的模板时给出明确错误', () => {
  const dir = tmpDir('cli-t2');
  try {
    writeFileSync(join(dir, 'd.md'), DEMO_MD, 'utf8');
    const r = cli(['d.md', '-t', '不存在.docx'], dir);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /模板不存在/);
  } finally {
    cleanup(dir);
  }
});

test('CLI：-p 与 -t 同时给——页面照 -t，排版参数照 -p', async () => {
  const dir = tmpDir('cli-pt');
  try {
    copyFileSync(join(ROOT, 'examples', 'demo.md'), join(dir, 'd.md'));
    // 先造一份横版模板（只有 page 不同，无外部依赖）
    writeFileSync(
      join(dir, 'land.yaml'),
      'page:\n  orientation: landscape\n  margins: { top: 2cm, bottom: 2cm, left: 2cm, right: 2cm }\n',
      'utf8'
    );
    assert.equal(cli(['d.md', 'land.docx', '-p', 'land.yaml'], dir).code, 0);
    // 用 examples/template.yaml 的规则 + 横版模板
    const r = cli(['d.md', 'mix.docx', '-p', join(ROOT, 'examples', 'template.yaml'), '-t', 'land.docx'], dir);
    assert.equal(r.code, 0, r.stderr);
    const info = await inspectDocx(readFileSync(join(dir, 'mix.docx')));
    assert.equal(info.page.orientation, 'landscape', '页面应来自 -t 指定的模板');
    assert.deepEqual(info.page.marginsCm, [2, 2, 2, 2], '页边距应来自 -t 指定的模板');
    assert.ok(
      info.eastAsiaFonts.some((f) => f.startsWith('仿宋')),
      `正文字体应仍来自 -p 的配置档，实际 ${info.eastAsiaFonts.join(',')}`
    );
  } finally {
    cleanup(dir);
  }
});

test('CLI：learn 产出一个 yaml（review 已并入），且该 yaml 能直接用于双向转换', () => {
  const dir = tmpDir('cli6');
  try {
    copyFileSync(join(ROOT, 'examples', 'demo.md'), join(dir, 't.md'));
    assert.equal(cli(['t.md'], dir).code, 0);
    const r = cli(['learn', 't.docx'], dir);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(join(dir, 't.yaml')), 'learn 默认输出应与模板同名 .yaml');
    assert.ok(!existsSync(join(dir, 't.review.json')), '默认不再产出独立 review.json');

    const yaml = readFileSync(join(dir, 't.yaml'), 'utf8');
    assert.match(yaml, /^# mdbook 配置档/);
    assert.match(yaml, /同一个文件驱动两个方向/);
    assert.match(yaml, /^review:$/m, 'review 段应并入同一个文件');

    // 同一份 yaml 同时驱动两个方向
    const fwd = cli(['t.md', join(dir, 'x.docx'), '-p', 't.yaml'], dir);
    assert.equal(fwd.code, 0, fwd.stderr);
    const back = cli(['x.docx', join(dir, 'y.md'), '-p', 't.yaml'], dir);
    assert.equal(back.code, 0, back.stderr);
    assert.match(readFileSync(join(dir, 'y.md'), 'utf8'), /^# 示例文档：Markdown 转 Word$/m);
  } finally {
    cleanup(dir);
  }
});
