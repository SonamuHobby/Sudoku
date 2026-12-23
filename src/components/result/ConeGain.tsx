import { growthOf } from '../../storage/growth.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { conesText, nextTitleText } from '../common/growthText.ts'
import { RING_MS } from '../rings/ResultRing.tsx'

/** 도장이 모두 찍힌 뒤에 막대가 자란다 */
const AFTER_SEALS_MS = 480

interface Props {
  /** 이 판까지 모은 솔방울 */
  total: number
  /** 이 판으로 얻은 솔방울. 전에 푼 문제를 더 잘 풀지 못했으면 0 */
  gained: number
  /** 바로 알려 주는 판에서 실수한 횟수 */
  penalized: number
}

/** 이 판으로 얻은 솔방울과 다음 칭호까지 남은 양. 칭호가 바뀌었으면 맨 위에 알린다. */
export function ConeGain({ total, gained, penalized }: Props) {
  const settings = useSettingsStore(state => state.settings)
  const growth = growthOf(total)
  const before = growthOf(total - gained)
  const promoted = growth.step > before.step
  return (
    <>
      {promoted && (
        <p className="new-title" style={{ animationDelay: `${RING_MS + AFTER_SEALS_MS}ms` }}>
          새 칭호, <strong>{growth.title.name}</strong>
        </p>
      )}
      <p>
        {gained ? (
          <>
            <strong>{conesText(gained)}</strong>를 얻었습니다.
            {penalized > 0 && ` 실수 ${penalized}번만큼 줄어든 수입니다.`}
          </>
        ) : (
          '전에 푼 문제라 솔방울은 그대로입니다.'
        )}
        {!promoted && ` 지금 칭호는 ${growth.title.name}입니다.`}
      </p>
      <GrowthBar
        progress={growth.progress}
        from={promoted ? 0 : before.progress}
        delayMs={RING_MS + AFTER_SEALS_MS}
      />
      <p className="cones-next">{nextTitleText(growth, settings).filter(Boolean).join('. ')}</p>
    </>
  )
}
