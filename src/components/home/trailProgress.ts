import { TRAIL } from '../../data/trail.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import type { TrailRecord } from '../../storage/types.ts'

const ORDINALS = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한']

export interface TrailProgress {
  text: string
  /** 정거장마다 관문을 지났는지 */
  passed: boolean[]
}

function leftText(record: TrailRecord | undefined): string {
  if (!record || (!record.lesson && !record.boards.includes(true))) return '아직 걷지 않은 길입니다.'
  const boards = record.boards.filter(done => !done).length
  if (!boards) return '관문만 남았습니다.'
  return boards === 2 ? '판 두 개와 관문이 남았습니다.' : '판 하나와 관문이 남았습니다.'
}

/** 홈의 숲길 한 줄 */
export function trailProgress(records: readonly TrailRecord[]): TrailProgress {
  const recordOf = (code: TechniqueCode): TrailRecord | undefined =>
    records.find(({ technique }) => technique === code)
  const passed = TRAIL.map(({ technique }) => recordOf(technique)?.gate ?? false)
  const index = passed.indexOf(false)
  if (index < 0) return { passed, text: '열한 곳의 관문을 모두 지났습니다.' }
  const { technique } = TRAIL[index]!
  const name = `${ORDINALS[index]} 번째 길, ${techniqueOf(technique).name}.`
  return { passed, text: `${name} ${leftText(recordOf(technique))}` }
}
