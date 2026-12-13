import test from 'node:test';
import assert from 'node:assert/strict';
import { isLegacyDoc, legacyDocToIr } from '../src/adapters/outbound/doc/legacy.js';
import { docx2md, md2docx } from '../src/index.js';
import { tmpDir, cleanup } from '../testkit/helpers.js';

const OLE_PREFIX = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

test('.doc 魔数识别', () => {
  assert.equal(isLegacyDoc(Buffer.concat([OLE_PREFIX, Buffer.alloc(64)])), true);
  assert.equal(isLegacyDoc(Buffer.from('PK\u0003\u0004', 'latin1')), false);
  assert.equal(isLegacyDoc(Buffer.alloc(4)), false, '长度不足时不误判');
  assert.equal(isLegacyDoc(null), false);
});

test('.doc 走纯文本通道：损坏文件给出可行动的错误，而不是 JSZip 的底层报错', async () => {
  const fake = Buffer.concat([OLE_PREFIX, Buffer.alloc(1024, 7)]);
  await assert.rejects(
    () => legacyDocToIr(fake),
    (e) => /\.doc 解析失败|word-extractor/.test(e.message),
    '应提示 .doc 解析失败/缺少可选依赖'
  );
});

test('.doc 路由：docx2md 不会把 .doc 当成 docx 去解压', async () => {
  const fake = Buffer.concat([OLE_PREFIX, Buffer.alloc(1024, 7)]);
  await assert.rejects(
    () => docx2md({ buffer: fake, outDir: tmpDir('doc') }),
    (e) => !/zip|中央目录|end of central directory/i.test(e.message),
    '错误信息不应泄露 zip 层细节'
  );
});

test('learn 拒绝 .doc：错误信息要指向「另存为 .docx」而不是让人去猜', async () => {
  const { learnProfile } = await import('../src/adapters/outbound/profile/learn.js');
  const fake = Buffer.concat([OLE_PREFIX, Buffer.alloc(1024, 7)]);
  await assert.rejects(
    () => learnProfile({ buffer: fake, docxPath: null, name: 'x' }),
    (e) => /learn 需要 \.docx/.test(e.message)
  );
});

test('docx 正常路径未受影响（回归）', async () => {
  const { buffer } = await md2docx({ mdText: '# A\n\n正文\n' });
  const out = await docx2md({ buffer, outDir: tmpDir('ok') });
  assert.match(out.markdown, /^# A$/m);
});
