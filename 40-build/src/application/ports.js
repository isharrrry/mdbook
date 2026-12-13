/**
 * 端口契约：application 层依赖的外部能力清单（纯 JSDoc，无运行时内容）。
 * 实现由组合根 src/index.js 注入；application 内禁止直接 import adapters。
 */

/**
 * 配置端口
 * @typedef {object} ProfilePort
 * @property {(profilePath?: string) => { raw: object, warnings: string[] }} loadProfile
 */

/**
 * Markdown 解析端口
 * @typedef {object} MdReadPort
 * @property {(text: string, opts?: object) => object} parseMarkdown  md → IR（mdast）
 * @property {(text: string) => object} splitFrontMatter
 */

/**
 * IR 输出端口
 * @typedef {object} MdWritePort
 * @property {(ir: object, opts?: object) => string} irToMarkdown  IR → GFM
 */

/**
 * Word 端口
 * @typedef {object} DocxPort
 * @property {(opts: object) => Promise<{ buffer: Buffer, warnings: string[], report: object }>} markdownToDocx
 * @property {(opts: object) => Promise<{ ir: object, warnings: string[], assets: string[] }>} docxToMarkdown
 */

/**
 * 遗留 .doc 端口
 * @typedef {object} LegacyDocPort
 * @property {(buf: Buffer) => boolean} isLegacyDoc
 * @property {(buf: Buffer) => Promise<{ ir: object, warnings: string[] }>} legacyDocToIr
 */

/**
 * 组合根需要提供的全部端口（createPipeline 的入参）
 * @typedef {ProfilePort & MdReadPort & MdWritePort & DocxPort & LegacyDocPort} Ports
 */
