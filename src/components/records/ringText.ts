import { techniqueOf } from '../../engine/techniques/index.ts'
import { t } from '../../i18n/index.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { RingRecord } from '../../storage/types.ts'
import { dayText, durationText, gameTitle } from '../common/text.ts'

/** 나이테 한 줄이 어떤 판이었는지. 상급, 12월 23일 오늘의 도전 상급, 숲길 X-윙 */
const ringTitle = (ring: RingRecord, today?: string): string =>
  ring.mode === 'trail' && ring.technique
    ? t('records.ring.trail', { technique: techniqueOf(ring.technique).name })
    : gameTitle(ring, today)

export const helpText = ({ hintsUsed }: Pick<RingRecord, 'hintsUsed'>): string =>
  hintsUsed ? t('records.ring.hints', { count: hintsUsed }) : t('records.ring.noHint')

export const endDate = (ring: RingRecord): string => localDateOf(ring.endedAt)

/** 날짜 옆에 적는 이름. 그 기간 안에 푼 도전은 날짜를 되풀이하지 않는다. */
export const rowTitle = (ring: RingRecord): string => ringTitle(ring, endDate(ring))

/** 줄을 가리켰을 때 보이는 두 줄 */
export function ringLines(ring: RingRecord): [title: string, detail: string] {
  return [
    t('records.ring.line', {
      date: dayText(endDate(ring)),
      title: rowTitle(ring),
      time: durationText(ring.elapsedMs),
    }),
    ring.hintsUsed
      ? t('records.ring.solvedWithHints', { count: ring.hintsUsed })
      : t('records.ring.solvedPure'),
  ]
}
