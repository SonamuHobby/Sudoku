import { useEffect, useState } from 'react'
import { recommend, type Recommendation } from '../../engine/recommend.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import { GRADE } from '../common/text.ts'

function textOf(advice: Recommendation): string {
  if (advice.kind === 'step-up') {
    const { hit, total } = advice.rate
    const [now, next] = [GRADE[advice.difficulty].name, GRADE[advice.next].name]
    return t('guide.recommend.stepUp', { now, count: total, hit, next })
  }
  const technique = techniqueOf(advice.technique).name
  if (advice.kind === 'review') {
    const { hit, total } = advice.rate
    return t('guide.recommend.review', { technique, count: total, hit })
  }
  return advice.attempts
    ? t('guide.recommend.few', { count: advice.attempts, technique })
    : t('guide.recommend.none', { technique })
}

/**
 * 지금 기록으로 권하는 한 가지. 읽지 못했거나 권할 것이 없으면 아무것도 보이지 않는다.
 * current는 이미 연습하고 있는 기법이라 단추를 따로 두지 않는다.
 */
export function RecommendLine({ current }: { current?: TechniqueCode }) {
  const go = useNav(state => state.go)
  const [advice, setAdvice] = useState<Recommendation | null>(null)
  useEffect(() => {
    Promise.all([repository.getPracticeSummary(), repository.getStatsSummary()]).then(
      ([practice, stats]) => setAdvice(recommend(practice, stats)),
      () => setAdvice(null),
    )
  }, [])
  if (!advice) return null
  return (
    <p className="recommend">
      {textOf(advice)}
      {advice.kind !== 'step-up' && advice.technique !== current && (
        <button
          className="text-link"
          onClick={() => go({ name: 'practice', technique: advice.technique })}
        >
          {t('guide.recommend.go', { technique: techniqueOf(advice.technique).name })}
        </button>
      )}
    </p>
  )
}
