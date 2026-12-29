/** message 是寫給使用者看的中文，可以直接顯示在畫面上。技術細節放 cause。 */
export class UserError extends Error {
  override name = 'UserError'
}

/** 取出能給使用者看的說明。原始錯誤只進 console，不會出現在畫面上。 */
export function describeError(error: unknown, fallback: string): string {
  console.error(error)
  return error instanceof UserError ? error.message : fallback
}
