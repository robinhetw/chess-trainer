import { useLiveQuery } from 'dexie-react-hooks'
import { ANALYSIS_VERSION } from '../engine/gameAnalyzer'
import { db } from './db'

/** 已經有分析結果的對局網址。 */
export function useAnalysedUrls(): Set<string> {
  const urls = useLiveQuery(async () =>
    new Set(await db.analyses.where('version').equals(ANALYSIS_VERSION).primaryKeys()),
  )
  return urls ?? NONE
}
const NONE = new Set<string>()
