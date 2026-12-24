import { t } from '../../i18n/index.ts'
import { rich } from '../../i18n/rich.tsx'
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
  const [left, games] = nextTitleText(growth, settings)
  return (
    <>
      {promoted && (
        <p className="new-title" style={{ animationDelay: `${RING_MS + AFTER_SEALS_MS}ms` }}>
          {rich('result.cones.newTitle', { title: <strong>{growth.title.name}</strong> })}
        </p>
      )}
      <p>
        {gained
          ? rich(penalized > 0 ? 'result.cones.gainedLess' : 'result.cones.gained', {
              cones: <strong>{conesText(gained)}</strong>,
              count: penalized,
            })
          : t('result.cones.same')}
        {!promoted &&
          t('list.sentence') + t('result.cones.title', { title: growth.title.name })}
      </p>
      <GrowthBar
        progress={growth.progress}
        from={promoted ? 0 : before.progress}
        delayMs={RING_MS + AFTER_SEALS_MS}
      />
      <p className="cones-next">{games ? t('result.cones.next', { left, games }) : left}</p>
    </>
  )
}
