import { numberText, t } from '../../i18n/index.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { type Growth, growthOf, TITLES } from '../../storage/growth.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { conesText, nextTitleText } from '../common/growthText.ts'

type State = 'past' | 'now' | 'left'

/** 칭호 열두 단계. 지나온 단계는 단면이 차 있고, 남은 단계는 점선이다. */
export function Titles({ cones }: { cones: number }) {
  const settings = useSettingsStore(state => state.settings)
  const growth = growthOf(cones)
  const [left, games] = nextTitleText(growth, settings)
  return (
    <section className="titles" aria-labelledby="titles-heading">
      <h2 id="titles-heading">
        {t('records.titles.heading')} <span>{conesText(cones)}</span>
      </h2>
      <div className="titles-now">
        <strong>{growth.title.name}</strong>
        <GrowthBar progress={growth.progress} />
        <p>{games ? t('records.titles.next', { left, games }) : left}</p>
      </div>
      <ol>
        {TITLES.map(({ name, cones: needed }, i) => {
          const state = stateOf(i, growth)
          return (
            <li key={name} className={state} aria-current={state === 'now' ? 'step' : undefined}>
              <Slice step={i} />
              <strong>{name}</strong>
              <span>{t('records.titles.needed', { count: numberText(needed) })}</span>
              <span className={state === 'now' ? 'titles-here' : 'sr-only'}>
                {t(`records.titles.${state}`)}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="titles-how">{t('records.titles.how')}</p>
    </section>
  )
}

const stateOf = (index: number, { step }: Growth): State =>
  index < step ? 'past' : index === step ? 'now' : 'left'

/** 단계가 오를수록 결이 늘고 굵어지는 나무 단면 */
function Slice({ step }: { step: number }) {
  const radius = 5 + step * 1.15
  const grains = Array.from({ length: Math.floor(radius / 3.4) }, (_, i) => (i + 1) * 3)
  return (
    <svg className="slice" viewBox="-20 -20 40 40" aria-hidden="true">
      <circle className="slice-edge" r={radius} />
      {grains.map(r => (
        <circle key={r} className="slice-grain" r={r} />
      ))}
    </svg>
  )
}
