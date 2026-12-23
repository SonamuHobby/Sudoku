import { techniqueOf } from '../../engine/techniques/index.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { RingRecord } from '../../storage/types.ts'
import { dayText, durationText, gameTitle } from '../common/text.ts'

/** 나이테 한 줄이 어떤 판이었는지. 상급, 12월 23일 오늘의 도전 상급, 숲길 X-윙 */
const ringTitle = (ring: RingRecord, today?: string): string =>
  ring.mode === 'trail' && ring.technique
    ? `숲길 ${techniqueOf(ring.technique).name}`
    : gameTitle(ring, today)

export const helpText = ({ hintsUsed }: Pick<RingRecord, 'hintsUsed'>): string =>
  hintsUsed ? `힌트 ${hintsUsed}번` : '힌트 없이'

export const endDate = (ring: RingRecord): string => localDateOf(ring.endedAt)

/** 날짜 옆에 적는 이름. 그 기간 안에 푼 도전은 날짜를 되풀이하지 않는다. */
export const rowTitle = (ring: RingRecord): string => ringTitle(ring, endDate(ring))

/** 줄을 가리켰을 때 보이는 두 줄 */
export function ringLines(ring: RingRecord): [title: string, detail: string] {
  return [
    `${dayText(endDate(ring))}, ${rowTitle(ring)}, ${durationText(ring.elapsedMs)}`,
    ring.hintsUsed ? `힌트를 ${ring.hintsUsed}번 보고 풀었습니다.` : '힌트 없이 풀었습니다.',
  ]
}
