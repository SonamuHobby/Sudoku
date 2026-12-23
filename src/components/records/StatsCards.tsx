import { useMemo, useState } from 'react'
import type { Difficulty } from '../../engine/types.ts'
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
  value: `${value.toLocaleString('ko-KR')}판`,
  ...(added && {
    change: { better: true, text: String(added) },
    note: `최근 7일 동안 ${added}판 늘었습니다.`,
  }),
})

function cardsOf({ completed, noHint, noMistake, best, average }: Highlights): Card[] {
  const { savedMs, games, before } = average
  const gap = Math.abs(savedMs)
  return [
    countCard('crown', '완주한 판', completed),
    countCard('star', '힌트 없는 완주', noHint),
    countCard('flag', '실수 없는 완주', noMistake),
    {
      icon: 'stopwatch',
      name: '가장 빠른 시간',
      value: clockText(best.ms),
      ...(best.savedMs && {
        change: { better: true, text: clockText(best.savedMs) },
        note: `최근 7일 동안 ${durationText(best.savedMs)} 줄였습니다.`,
      }),
    },
    {
      icon: 'clock',
      name: `최근 ${games}판 평균 시간`,
      value: clockText(average.ms),
      ...(savedMs && {
        change: { better: savedMs > 0, text: clockText(gap) },
        note: `그 앞 ${before}판보다 ${durationText(gap)} ${savedMs > 0 ? '빨라졌습니다' : '느려졌습니다'}.`,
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
      <h2 id="stats-cards-heading">한눈에 보기</h2>
      <div className="grades" role="group" aria-label="난이도">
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
