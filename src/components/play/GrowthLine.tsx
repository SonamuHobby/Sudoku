import { useEffect, useState } from 'react'
import { josa } from '../../engine/explain.ts'
import { repository, useGameStore, useSettingsStore } from '../../state/stores.ts'
import { bestOf, conesFrom, type Growth, growthOf, type Prospect, prospectOf } from '../../storage/growth.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { conesText, ownerText } from '../common/growthText.ts'

/** 이 판을 끝내면 어떻게 되는지 한 줄로 */
function prospectText({ gain, bonus, lost }: Prospect, after: Growth, promoted: boolean): string {
  if (!gain) return '전에 푼 문제라 더 잘 풀어야 솔방울이 늘어납니다.'
  const main = promoted
    ? `이 판을 끝내면 ${josa(after.title.name, '이', '가')} 됩니다`
    : `이 판을 끝내면 ${conesText(gain)}`
  if (lost) return `${main}, 실수로 ${lost}개 줄었습니다.`
  return bonus ? `${main}, 실수가 없으면 ${bonus}개 더` : `${main}.`
}

/** 지금 칭호와 다음 칭호까지 남은 솔방울. 옅은 막대는 이 판을 끝냈을 때 채워질 만큼이다. */
export function GrowthLine() {
  const info = useGameStore(state => state.info)!
  const hintsUsed = useGameStore(state => state.hintsUsed)
  const mistakes = useGameStore(state => state.mistakes)
  const name = useSettingsStore(state => state.settings.playerName)
  const [past, setPast] = useState<{ total: number; best: number } | null>(null)
  const { id, puzzleId } = info

  useEffect(() => {
    let live = true
    repository.getRings({ from: '0000', to: '9999' }).then(
      rings =>
        live && setPast({ total: conesFrom(rings).total, best: bestOf(rings, puzzleId) }),
      // 읽지 못해도 플레이에는 필요 없으므로 자리만 비워 둔다.
      () => {},
    )
    return () => {
      live = false
    }
  }, [id, puzzleId])

  if (!past) return <section className="growth-line" />
  const { mode, difficulty, checked } = info
  const prospect = prospectOf({ mode, difficulty, checked, hintsUsed, mistakes }, past.best)
  const growth = growthOf(past.total)
  const after = growthOf(past.total + prospect.gain)
  const promoted = after.step > growth.step
  const { next, title, left } = growth
  return (
    <section className="growth-line" aria-label="칭호">
      <p>
        <span>
          <small>{ownerText(name)}</small> <strong>{title.name}</strong>
        </span>
        <span>{next ? `${next.name}까지 ${conesText(left)}` : '마지막 칭호'}</span>
      </p>
      <GrowthBar progress={growth.progress} ahead={promoted ? 1 : after.progress} />
      <p>{prospectText(prospect, after, promoted)}</p>
    </section>
  )
}
