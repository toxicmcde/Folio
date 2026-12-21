import type { ErrorCode } from '../src/i18n.ts'

// Only explicitly classified failures may cross the API boundary.
export class Problem extends Error {
  declare message: ErrorCode
  code: number
  constructor(message: ErrorCode, code = 400) {
    super(message)
    this.code = code
  }
}

export function check(ok: unknown, message: ErrorCode, code = 400): asserts ok {
  if (!ok) throw new Problem(message, code)
}
