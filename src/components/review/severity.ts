import type { Severity } from '../../types'

// 顏色之外一定搭配 ?!、?、?? 或文字，不只靠顏色分
export const SEVERITY_TEXT: Record<Severity, string> = {
  inaccuracy: 'text-inaccuracy',
  mistake: 'text-mistake',
  blunder: 'text-blunder',
}
export const SEVERITY_FILL: Record<Severity, string> = {
  inaccuracy: 'fill-inaccuracy',
  mistake: 'fill-mistake',
  blunder: 'fill-blunder',
}
