import { TRAIL } from '../../data/trail.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import { t, texts } from '../../i18n/index.ts'
import type { TrailRecord } from '../../storage/types.ts'

export interface TrailProgress {
  text: string
  /** 정거장마다 관문을 지났는지 */
  passed: boolean[]
}

function leftText(record: TrailRecord | undefined): string {
  if (!record || (!record.lesson && !record.boards.includes(true))) return t('home.trail.notStarted')
  const boards = record.boards.filter(done => !done).length
  if (!boards) return t('home.trail.gateLeft')
  return t(boards === 2 ? 'home.trail.twoBoardsLeft' : 'home.trail.oneBoardLeft')
}

/** 홈의 숲길 한 줄 */
export function trailProgress(records: readonly TrailRecord[]): TrailProgress {
  const recordOf = (code: TechniqueCode): TrailRecord | undefined =>
    records.find(({ technique }) => technique === code)
  const passed = TRAIL.map(({ technique }) => recordOf(technique)?.gate ?? false)
  const index = passed.indexOf(false)
  if (index < 0) return { passed, text: t('home.trail.finished') }
  const { technique } = TRAIL[index]!
  const text = t('home.trail.progress', {
    path: texts('home.trail.paths')[index]!,
    technique: techniqueOf(technique).name,
    left: leftText(recordOf(technique)),
  })
  return { passed, text }
}
