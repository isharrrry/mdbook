/** IR(mdast) → Markdown 文本 */
import { toMarkdown } from 'mdast-util-to-markdown';
import { gfmToMarkdown } from 'mdast-util-gfm';
import YAML from 'yaml';

export function irToMarkdown(ir, opts = {}) {
  const tree = { type: 'root', children: ir.children ?? [] };
  const handlers = {
    pageBreak: () => '<!-- mdword:pagebreak -->',
    callout: (node, parent, state, info) => {
      const inner = (node.children ?? [])
        .map((c) => (state.containerFlow ? state.containerFlow(c, info) : state.handle(c, parent)))
        .join('\n\n');
      const marker = `> [!${String(node.kind ?? 'note').toUpperCase()}]`;
      const body = inner
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      return `${marker}\n${body}`;
    },
    thematicBreak: () => '---',
  };
  // GFM 允许单 ~ 作为删除线定界符，正文里成对的字面 "~" 会在「写回再读」时重新配对，
  // 所以文本节点里的 ~ 一律转义，往返才稳定（渲染效果不变）。
  const tildeSafeText = {
    handlers: {
      text: (node) => String(node.value ?? '').replace(/~/g, '\\~'),
    },
  };
  let md = toMarkdown(tree, {
    extensions: [gfmToMarkdown(), tildeSafeText],
    bullet: '-',
    emphasis: '*',
    strong: '*',
    fences: true,
    listItemIndent: 'one',
    rule: '-',
    handlers,
  });
  const fm = opts.frontMatter;
  if (fm && Object.keys(fm).length) {
    md = `---\n${YAML.stringify(fm).trimEnd()}\n---\n\n${md}`;
  }
  return md.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
}
