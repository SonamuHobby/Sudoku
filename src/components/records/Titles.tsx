import { useSettingsStore } from '../../state/stores.ts'
import { type Growth, growthOf, TITLES } from '../../storage/growth.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { conesText, nextTitleText } from '../common/growthText.ts'

const STATES = { past: '지나온 칭호', now: '지금 칭호', left: '남은 칭호' } as const
type State = keyof typeof STATES

/** 칭호 열두 단계. 지나온 단계는 단면이 차 있고, 남은 단계는 점선이다. */
export function Titles({ cones }: { cones: number }) {
  const settings = useSettingsStore(state => state.settings)
  const growth = growthOf(cones)
  return (
    <section className="titles" aria-labelledby="titles-heading">
      <h2 id="titles-heading">
        칭호 <span>{conesText(cones)}</span>
      </h2>
      <div className="titles-now">
        <strong>{growth.title.name}</strong>
        <GrowthBar progress={growth.progress} />
        <p>{nextTitleText(growth, settings).filter(Boolean).join('. ')}</p>
      </div>
      <ol>
        {TITLES.map(({ name, cones: needed }, i) => {
          const state = stateOf(i, growth)
          return (
            <li key={name} className={state} aria-current={state === 'now' ? 'step' : undefined}>
              <Slice step={i} />
              <strong>{name}</strong>
              <span>{needed.toLocaleString('ko-KR')}개</span>
              <span className={state === 'now' ? 'titles-here' : 'sr-only'}>{STATES[state]}</span>
            </li>
          )
        })}
      </ol>
      <p className="titles-how">
        솔방울은 한 판을 완주할 때마다 초급 10개부터 마스터 100개까지 모이고, 힌트나 실수 없이 풀면
        더 모입니다. 오늘의 도전은 10개, 주간 도전은 30개, 월간 도전은 60개를 더 얻습니다. 가져온
        문제는 5개입니다. 푼 문제를 다시 풀면 전보다 더 잘 푼 만큼만 늘어납니다.
      </p>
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
