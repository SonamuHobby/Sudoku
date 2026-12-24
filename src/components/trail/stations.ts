import { TRAIL } from '../../data/trail.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import type { TrailRecord, TrailStep } from '../../storage/types.ts'

export type StepId = 'lesson' | TrailStep

export const STEPS: readonly { id: StepId; name: string }[] = [
  { id: 'lesson', name: t('trail.step.lesson') },
  { id: 'board1', name: t('trail.step.board1') },
  { id: 'board2', name: t('trail.step.board2') },
  { id: 'gate', name: t('trail.step.gate') },
]

export interface Station {
  technique: TechniqueCode
  /** 배우기와 판을 할 수 있다. 관문은 열리지 않은 곳에서도 도전할 수 있다 */
  open: boolean
  done: Record<StepId, boolean>
}

export function stationsOf(records: readonly TrailRecord[]): Station[] {
  const all = TRAIL.map(({ technique }) => {
    const record = records.find(one => one.technique === technique)
    const [board1, board2] = record?.boards ?? [false, false]
    const { lesson = false, gate = false } = record ?? {}
    return { technique, done: { lesson, board1, board2, gate } }
  })
  return all.map((station, i) => {
    const before = all[i - 1]?.done
    const reached = !before || before.board1 || before.board2 || before.gate
    return { ...station, open: reached || station.done.gate }
  })
}

/** 지금 서 있는 곳은 관문을 지나지 않은 첫 정거장이다. 홈의 숲길 줄과 같은 기준이다. 모두 지났으면 -1 */
export const currentIndex = (stations: readonly Station[]): number =>
  stations.findIndex(({ done }) => !done.gate)

/** 다음에 할 단계. 관문을 통과했으면 null */
export const nextStepOf = ({ open, done }: Station): StepId | null =>
  done.gate ? null : open ? STEPS.find(({ id }) => !done[id])!.id : 'gate'

export const doneCount = ({ done }: Station): number => STEPS.filter(({ id }) => done[id]).length

/** 지도와 목록에서 정거장 옆에 적는 진행 상태 */
export function statusText(station: Station): string {
  const { open, done } = station
  if (done.gate) return t('trail.map.gatePassed')
  if (!open) return t('trail.map.locked')
  const boards = Number(done.board1) + Number(done.board2)
  if (doneCount(station) === 3) return t('trail.map.gateLeft')
  if (boards) return t('trail.map.boardsDone', { count: boards })
  return t(done.lesson ? 'trail.map.lessonDone' : 'trail.map.open')
}
