import { useMemo, useState } from 'react'
import type { Difficulty } from '../../engine/types.ts'
import { numberText, t } from '../../i18n/index.ts'
import type { RingRecord } from '../../storage/types.ts'
import { Icon, type IconName } from '../common/Icon.tsx'
import { clockText, DIFFICULTIES, durationText, GRADE } from '../common/text.ts'
import { counted, type Highlights, highlightsOf, latestGrade } from './highlights.ts'

interface Card {
  icon: IconName
  name: string
  value: string
  /** 오른쪽의 작은 표시. 같은 내용을 note가 말로 전달한다 */
  change?: { better: boolean; text: string }
  note?: string
}

const countCard = (
  icon: IconName,
  name: string,
  { value, added }: Highlights['completed'],
): Card => ({
  icon,
  name,
  value: t('records.cards.games', { count: numberText(value) }),
  ...(added && {
    change: { better: true, text: String(added) },
    note: t('records.cards.added', { count: added }),
  }),
})

function cardsOf({ completed, noHint, noMistake, best, average }: Highlights): Card[] {
  const { savedMs, games, before } = average
  const gap = Math.abs(savedMs)
  return [
    countCard('crown', t('records.cards.completed'), completed),
    countCard('star', t('records.cards.noHint'), noHint),
    countCard('flag', t('records.cards.noMistake'), noMistake),
    {
      icon: 'stopwatch',
      name: t('records.cards.best'),
      value: clockText(best.ms),
      ...(best.savedMs && {
        change: { better: true, text: clockText(best.savedMs) },
        note: t('records.cards.bestSaved', { time: durationText(best.savedMs) }),
      }),
    },
    {
      icon: 'clock',
      name: t('records.cards.average', { count: games }),
      value: clockText(average.ms),
      ...(savedMs && {
        change: { better: savedMs > 0, text: clockText(gap) },
        note: t(savedMs > 0 ? 'records.cards.faster' : 'records.cards.slower', {
          count: before,
          time: durationText(gap),
        }),
      }),
    },
  ]
}

/** 등급별로 지금까지의 기록과 요즘 달라진 만큼을 보여 주는 카드 다섯 장 */
export function StatsCards({ rings }: { rings: readonly RingRecord[] }) {
  const list = useMemo(() => counted(rings), [rings])
  const [picked, setPicked] = useState<Difficulty | null>(null)
  const grade = picked ?? latestGrade(list)
  if (!grade) return null
  const cards = cardsOf(highlightsOf(list.filter(ring => ring.difficulty === grade), new Date()))
  const grades = DIFFICULTIES.filter(one => list.some(ring => ring.difficulty === one))
  return (
    <section className="stats-cards" aria-labelledby="stats-cards-heading">
      <h2 id="stats-cards-heading">{t('records.cards.title')}</h2>
      <div className="grades" role="group" aria-label={t('records.cards.grades')}>
        {grades.map(one => (
          <button key={one} aria-pressed={one === grade} onClick={() => setPicked(one)}>
            {GRADE[one].name}
          </button>
        ))}
      </div>
      <ul>
        {cards.map(({ icon, name, value, change, note }) => (
          <li key={icon}>
            <Icon name={icon} />
            <span className="card-value">
              {change && (
                <span className={change.better ? 'change' : 'change worse'} aria-hidden="true">
                  <Icon name={change.better ? 'up' : 'down'} />
                  {change.text}
                </span>
              )}
              <strong>{value}</strong>
            </span>
            <span className="card-name">{name}</span>
            {note && <small>{note}</small>}
          </li>
        ))}
      </ul>
    </section>
  )
}
