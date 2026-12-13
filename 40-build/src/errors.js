/**
 * 错误类型：把退出码语义收敛到类型上，不再散落 process.exitCode。
 * 约定：1 = 参数/输入/配置错误；2 = verify 往返不一致；3 = docx 校验失败。
 */
export class MdbookError extends Error {
  constructor(message, { exitCode = 1, cause } = {}) {
    super(message, { cause });
    this.name = 'MdbookError';
    this.exitCode = exitCode;
  }
}

/** 输入/参数/配置错误 → 退出码 1 */
export class InputError extends MdbookError {
  constructor(message) {
    super(message, { exitCode: 1 });
    this.name = 'InputError';
  }
}

/** verify 往返不一致 → 退出码 2 */
export class RoundTripError extends MdbookError {
  constructor(message) {
    super(message, { exitCode: 2 });
    this.name = 'RoundTripError';
  }
}

/** docx 结构校验失败 → 退出码 3 */
export class ValidationError extends MdbookError {
  constructor(message) {
    super(message, { exitCode: 3 });
    this.name = 'ValidationError';
  }
}
