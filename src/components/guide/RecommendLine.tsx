import { useEffect, useState } from 'react'
import { josa } from '../../engine/explain.ts'
import { recommend, type Recommendation } from '../../engine/recommend.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { TechniqueCode } from '../../engine/types.ts'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import { GRADE } from '../common/text.ts'

function textOf(advice: Recommendation): string {
  if (advice.kind === 'step-up') {
    const { hit, total } = advice.rate
    const [now, next] = [GRADE[advice.difficulty].name, GRADE[advice.next].name]
    return `${now} 최근 ${total}판 중 ${hit}판을 힌트 없이 풀었습니다. ${next}도 풀어 볼 만합니다.`
  }
  const { name } = techniqueOf(advice.technique)
  if (advice.kind === 'review') {
    const { hit, total } = advice.rate
    return `${josa(name, '은', '는')} 최근 ${total}문제 중 ${hit}문제를 첫 시도에 맞혔습니다. 한 번 더 연습해 보세요.`
  }
  const reason = advice.attempts ? `연습 기록이 아직 ${advice.attempts}회라` : '연습 기록이 아직 없어'
  return `${reason} 권할 기법을 고르지 않았습니다. 기초인 ${name}부터 풀어 보세요.`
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
          {techniqueOf(advice.technique).name} 연습
        </button>
      )}
    </p>
  )
}
