import { useEffect, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { repository, useGameStore, useSettingsStore } from '../../state/stores.ts'
import { bestOf, conesFrom, type Growth, growthOf, type Prospect, prospectOf } from '../../storage/growth.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { conesText, ownerText } from '../common/growthText.ts'

/** 이 판을 끝내면 어떻게 되는지 한 줄로 */
function prospectText({ gain, bonus, lost }: Prospect, after: Growth, promoted: boolean): string {
  if (!gain) return t('play.growth.nothing')
  if (promoted) {
    const title = after.title.name
    if (lost) return t('play.growth.promotedLost', { title, count: lost })
    return bonus
      ? t('play.growth.promotedBonus', { title, count: bonus })
      : t('play.growth.promoted', { title })
  }
  const cones = conesText(gain)
  if (lost) return t('play.growth.gainLost', { cones, count: lost })
  return bonus ? t('play.growth.gainBonus', { cones, count: bonus }) : t('play.growth.gain', { cones })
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
    <section className="growth-line" aria-label={t('play.growth.label')}>
      <p>
        <span>
          <small>{ownerText(name)}</small> <strong>{title.name}</strong>
        </span>
        <span>
          {next
            ? t('play.growth.next', { title: next.name, cones: conesText(left) })
            : t('play.growth.last')}
        </span>
      </p>
      <GrowthBar progress={growth.progress} ahead={promoted ? 1 : after.progress} />
      <p>{prospectText(prospect, after, promoted)}</p>
    </section>
  )
}
