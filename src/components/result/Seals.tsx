import { median } from '../../engine/gameAnalysis.ts'
import type { Progress, RecentResult, Seals as SealSet } from '../../storage/types.ts'
import { durationText } from '../common/text.ts'
import { RING_MS } from '../rings/ResultRing.tsx'

/** 비교할 기록이 이만큼 있어야 내 기록 도장을 찍는다 */
const PACE_MIN = 3
const PACE_GAMES = 5

/** 내 최근 기록(최근 5판의 중앙값)까지 남은 시간. 이 판은 빼고 계산한다. */
export function paceGap(id: string, elapsedMs: number, recent: readonly RecentResult[]): number {
  const times = recent.filter(game => game.id !== id).slice(0, PACE_GAMES)
  return times.length ? elapsedMs - median(times.map(game => game.elapsedMs)) : 0
}

interface Props {
  seals: SealSet
  progress: Pick<Progress, 'hintsUsed' | 'mistakes'>
  /** 완주할 때 비교한 이전 기록의 수 */
  paceSamples: number
  /** 내 최근 기록까지 남은 시간. 읽는 중이면 null */
  paceGapMs: number | null
}

interface Seal {
  got: boolean
  /** 두 줄로 나눠 적는다 */
  text: readonly [string, string]
}

function paceSeal({ seals, paceSamples, paceGapMs }: Props): Seal {
  if (seals.beatMyPace) return { got: true, text: ['최근보다', '빠르게'] }
  if (seals.beatMyPace === null) {
    return { got: false, text: ['비교할 기록', `${Math.max(1, PACE_MIN - paceSamples)}판 더`] }
  }
  if (paceGapMs === null) return { got: false, text: ['최근 기록까지', ''] }
  // 1초가 안 되는 차이는 같은 시간으로 보인다.
  return paceGapMs < 1000
    ? { got: false, text: ['최근 기록과', '같은 시간'] }
    : { got: false, text: ['최근 기록까지', durationText(paceGapMs)] }
}

/** 세 도장. 받지 못한 자리에는 무엇이 남았는지만 적는다. */
export function Seals(props: Props) {
  const { seals, progress } = props
  const list: Seal[] = [
    seals.noHint
      ? { got: true, text: ['힌트', '없이'] }
      : { got: false, text: ['힌트', `${progress.hintsUsed}번`] },
    seals.noMistake
      ? { got: true, text: ['실수', '없이'] }
      : { got: false, text: ['실수', `${progress.mistakes}번`] },
    paceSeal(props),
  ]
  /** 받은 도장끼리 이어서 찍히도록 못 받은 자리는 건너뛰고 센다 */
  const orderOf = (i: number): number => list.slice(0, i).filter(one => one.got).length
  return (
    <ul className="seals" aria-label="도장">
      {list.map(({ got, text }, i) => (
        <li
          key={i}
          className={got ? 'seal' : 'seal off'}
          style={got ? { animationDelay: `${RING_MS + orderOf(i) * 120}ms` } : undefined}
        >
          <span>{text[0]}</span> <span>{text[1]}</span>
          {got && <span className="sr-only"> 도장을 받았습니다</span>}
        </li>
      ))}
    </ul>
  )
}
