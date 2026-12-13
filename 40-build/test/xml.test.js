import test from 'node:test';
import assert from 'node:assert/strict';
import { el, esc, escAttr, checkWellFormed, orderedEl } from '../src/adapters/outbound/docx/xml.js';
import { pPrXml, rPrXml, paraXml, textRunXml, PPR_ORDER, RPR_ORDER } from '../src/adapters/outbound/docx/ooxml.js';

test('转义：文本与属性', () => {
  assert.equal(esc('a<b&c>'), 'a&lt;b&amp;c&gt;');
  assert.equal(escAttr('x"y'), 'x&quot;y');
});

test('el：空属性不产生多余空格，自闭合正确', () => {
  assert.equal(el('w:b', { 'w:val': undefined }), '<w:b/>');
  assert.equal(el('w:sz', { 'w:val': 21 }), '<w:sz w:val="21"/>');
  assert.equal(el('w:t', null, 'x'), '<w:t>x</w:t>');
});

test('orderedEl 按固定顺序输出', () => {
  const out = orderedEl('w:pPr', ['a', 'b', 'c'], { c: 'C', a: 'A' });
  assert.equal(out, '<w:pPr>AC</w:pPr>');
});

test('良构性自检能发现未闭合标签与裸 &', () => {
  assert.deepEqual(checkWellFormed('<a><b/></a>'), []);
  assert.ok(checkWellFormed('<a><b></a>').length > 0);
  assert.ok(checkWellFormed('<a>x & y</a>').length > 0);
});

test('pPr 子元素顺序符合 OOXML 约束', () => {
  const xml = pPrXml({ align: 'both', pStyle: 'X', firstLineChars: 200, spaceAfter: 0, outlineLvl: 1 });
  const idx = (tag) => xml.indexOf(tag);
  assert.ok(idx('w:pStyle') < idx('w:spacing'));
  assert.ok(idx('w:spacing') < idx('w:ind'));
  assert.ok(idx('w:ind') < idx('w:jc'));
  assert.ok(idx('w:jc') < idx('w:outlineLvl'));
  // 所有出现的标签都必须在白名单里
  for (const m of xml.matchAll(/<(\w+:\w+)/g)) {
    assert.ok(PPR_ORDER.includes(m[1].slice(2)) || m[1] === 'w:pPr', `未知 pPr 子元素 ${m[1]}`);
  }
});

test('rPr 子元素顺序符合 OOXML 约束', () => {
  const xml = rPrXml({ color: 'FF0000', bold: true, size: 21, ascii: 'Arial', underline: 'single', strike: true });
  const idx = (tag) => xml.indexOf(tag);
  assert.ok(idx('w:rFonts') < idx('w:b'));
  assert.ok(idx('w:b') < idx('w:strike'));
  assert.ok(idx('w:strike') < idx('w:color'));
  assert.ok(idx('w:color') < idx('w:sz'));
  assert.ok(idx('w:sz') < idx('w:u'));
  for (const m of xml.matchAll(/<(\w+:\w+)/g)) {
    assert.ok(RPR_ORDER.includes(m[1].slice(2)) || m[1] === 'w:rPr', `未知 rPr 子元素 ${m[1]}`);
  }
});

test('首行缩进按字符给出时自动补 twip 兜底值', () => {
  const xml = paraXml('', { firstLineChars: 200 }, { size: 21 });
  assert.match(xml, /w:firstLine="420"/);
  assert.match(xml, /w:firstLineChars="200"/);
});

test('文本 run：首尾空白加 xml:space="preserve"', () => {
  assert.match(textRunXml(' 中文 ', {}), /xml:space="preserve"/);
  assert.doesNotMatch(textRunXml('中文', {}), /xml:space/);
});

test('文本 run：制表符转 w:tab', () => {
  const xml = textRunXml('a\tb', {});
  assert.match(xml, /<w:tab\/>/);
});
