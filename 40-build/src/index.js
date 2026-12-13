/**
 * 组合根（R4 唯一装配点）：全仓唯一允许同时 import application 与 adapters 的地方。
 *
 * 装配顺序：
 *   ports（格式实现）→ createPipeline / createBookToHtml / createBookToDocx / createWordToBook
 *   → 对外导出（导出名与 0.3.0 完全一致，见 test/public-api.test.js 锁定的契约）
 *
 * bin/mdbook.js 只 import 本文件；应用层不 import 任何适配器（见 scripts/check-boundaries.mjs）。
 */
import { loadProfile, Profile, DEFAULT_PROFILE_PATH } from './adapters/outbound/profile/load.js';
import { parseMarkdown, splitFrontMatter } from './adapters/outbound/md/read.js';
import { irToMarkdown } from './adapters/outbound/md/write.js';
import { markdownToDocx } from './adapters/outbound/docx/write.js';
import { docxToMarkdown } from './adapters/outbound/docx/read.js';
import { validateDocx } from './adapters/outbound/docx/validate.js';
import { inspectDocx, formatInspect } from './adapters/outbound/docx/inspect.js';
import { learnProfile } from './adapters/outbound/profile/learn.js';
import { isLegacyDoc, legacyDocToIr } from './adapters/outbound/doc/legacy.js';
import { updateWordFields } from './adapters/outbound/postprocess/wordFields.js';
import { loadManifest } from './adapters/outbound/manifest.js';
import { renderBook } from './adapters/outbound/html/render.js';
import { createPipeline } from './application/pipeline.js';
import { applyTransforms, crop, replaceAll, attach } from './application/transform.js';
import { stripFrontMatter, firstH1, cleanTitle, buildBookModelFromManifest } from './application/book/model.js';
import { createBookToDocx } from './application/book/build-docx.js';
import { createBookToHtml } from './application/book/build-html.js';
import { createWordToBook } from './application/book/import.js';
import { createCli } from './adapters/inbound/cli/main.js';
import { mapErrorExit } from './adapters/inbound/cli/main.js';

// —— 端口装配：格式实现注入应用层 ——
const pipeline = createPipeline({
  loadProfile,
  parseMarkdown,
  irToMarkdown,
  markdownToDocx,
  docxToMarkdown,
  isLegacyDoc,
  legacyDocToIr,
});
const { md2docx, docx2md, verifyRoundTrip } = pipeline;

// buildBookModel 的公共签名是 (manifestPath, opts)：解析交给 manifest 适配器，建模留在应用层
const buildBookModel = (manifestPath, opts) => buildBookModelFromManifest(loadManifest(manifestPath, opts), opts);

const bookDocx = createBookToDocx({ buildBookModel, md2docx });
const bookHtml = createBookToHtml({ buildBookModel, renderBook });
const { wordToBook } = createWordToBook({ docx2md });
const { bookToDocx, buildBookMarkdown, mdToDocxText } = bookDocx;
const { bookToHtml, mdToHtml } = bookHtml;

// 公共 API 的 applyTransforms 不带 parseMarkdown 参数：这里补默认实现，保持原签名；
// attach 同样给默认实现，避免外部直接调用 attach 时因缺端口抛错。
const applyTransformsWired = (ir, profile, opts = {}) =>
  applyTransforms(ir, profile, { ...opts, parseMarkdown: opts.parseMarkdown ?? parseMarkdown });
const attachWired = (ir, items, opts = {}) =>
  attach(ir, items, { ...opts, parseMarkdown: opts.parseMarkdown ?? parseMarkdown });

// CLI 装配：入站适配器只拿到已装配的用例函数
const runCli = createCli({
  md2docx,
  docx2md,
  mdToHtml: bookHtml.mdToHtml,
  learnProfile,
  loadProfile,
  verifyRoundTrip,
  inspectDocx,
  formatInspect,
  validateDocx,
  updateWordFields,
  wordToBook,
  buildBookModel,
  bookToHtml: bookHtml.bookToHtml,
  bookToDocx: bookDocx.bookToDocx,
});

// —— 对外出口（名字与 0.3.0 一致；新增 runCli 供 bin 调用）——
export {
  loadProfile, Profile, DEFAULT_PROFILE_PATH,
  parseMarkdown, splitFrontMatter,
  irToMarkdown,
  applyTransformsWired as applyTransforms, crop, replaceAll, attachWired as attach,
  markdownToDocx, docxToMarkdown,
  learnProfile,
  md2docx, docx2md, verifyRoundTrip,
  bookToHtml, mdToHtml,
  bookToDocx, buildBookMarkdown, mdToDocxText,
  wordToBook,
  loadManifest, buildBookModel,
  runCli, mapErrorExit,
};
