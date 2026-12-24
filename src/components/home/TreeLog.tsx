import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { growthOf } from '../../storage/growth.ts'
import type { RingRecord } from '../../storage/types.ts'
import { GrowthBar } from '../common/GrowthBar.tsx'
import { nextTitleText, ownerText } from '../common/growthText.ts'
import { ringLines } from '../records/ringText.ts'
import { TreeRings } from '../rings/TreeRings.tsx'

interface Props {
  /** 올해 완주한 판 */
  rings: readonly RingRecord[]
  /** 지금까지 모은 솔방울 */
  cones: number
}

/** 왼쪽을 채우는 나무와 그 옆의 칭호. 나이테의 줄을 고르면 글이 그 판의 내용으로 바뀐다. */
export function TreeLog({ rings, cones }: Props) {
  const go = useNav(state => state.go)
  const settings = useSettingsStore(state => state.settings)
  const [selected, setSelected] = useState<number | null>(null)
  const ring = selected === null ? undefined : rings[selected]
  const [title, detail] = ring ? ringLines(ring) : ['', '']

  const growth = growthOf(cones)
  const [left, games] = nextTitleText(growth, settings)
  const year = !rings.length
    ? t('home.tree.empty')
    : t(rings.some(r => r.hintsUsed) ? 'home.tree.yearWithHints' : 'home.tree.year', {
        count: rings.length,
      })
  return (
    <div className="log">
      <TreeRings
        rings={rings}
        selected={selected}
        onSelect={setSelected}
        valueText={ring && t('home.tree.ring', { title, detail })}
      />
      {/* 손가락으로 줄을 골랐을 때는 글을 누르면 칭호로 돌아온다. */}
      <div
        className={ring ? 'tally picking-ring' : 'tally'}
        onPointerDown={() => setSelected(null)}
      >
        <div className="tally-growth">
          <button onClick={() => go({ name: 'records', tab: 'achievements' })}>
            <span>
              <small>{ownerText(settings.playerName)}</small> <strong>{growth.title.name}</strong>
            </span>
            <span className="tally-more">{t('home.tree.seeAll')}</span>
          </button>
          <GrowthBar progress={growth.progress} />
          <p>
            {left} {games && <span>{games}</span>}
          </p>
          <p className="tally-year">{year}</p>
        </div>
        {ring && (
          <p className="tally-ring">
            <strong>{title}</strong>
            <span>{detail}</span>
          </p>
        )}
      </div>
    </div>
  )
}
