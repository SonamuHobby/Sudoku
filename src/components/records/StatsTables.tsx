import { type ReactNode } from 'react'
import { repository } from '../../state/stores.ts'
import { completionRate, ratio } from '../../storage/stats.ts'
import type { GameMode, Rate, RingRecord, StatsGroup, StatsSummary } from '../../storage/types.ts'
import { clockText, GRADE } from '../common/text.ts'
import { StatsCards } from './StatsCards.tsx'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

const MODE_NAME: Record<GameMode, string> = {
  classic: '클래식',
  daily: '오늘의 도전',
  weekly: '주간 도전',
  monthly: '월간 도전',
  trail: '숲길',
  diagonal: '대각선',
  killer: '킬러',
  custom: '가져온 문제',
}

const loadStats = async (): Promise<StatsSummary & { rings: RingRecord[] }> => {
  const [summary, rings] = await Promise.all([
    repository.getStatsSummary(),
    repository.getRings({ from: '0000', to: '9999' }),
  ])
  return { ...summary, rings }
}

const percent = (value: number | null): string | null =>
  value === null ? null : `${Math.round(value * 100)}%`
const time = (ms: number | null): string | null => (ms === null ? null : clockText(ms))

interface Line {
  name: string
  value(group: StatsGroup): string | null
  /** 몇 판을 두고 센 값인지 */
  sample?(group: StatsGroup): string
}

const outOf = (rate: (group: StatsGroup) => Rate): Pick<Line, 'value' | 'sample'> => ({
  value: group => percent(ratio(rate(group))),
  sample: group => `${rate(group).total}판 중 ${rate(group).hit}판`,
})

const PARTS: { title: string; lines: Line[] }[] = [
  {
    title: '모든 판',
    lines: [
      { name: '완주', value: g => `${g.completed}판` },
      {
        name: '완주율',
        value: g => percent(completionRate(g)),
        sample: g => `${g.completed + g.abandoned}판 중`,
      },
      { name: '가장 빠른 시간', value: g => time(g.bestMs) },
      {
        name: '실수 없이',
        value: g => (g.completed ? `${g.noMistake}판` : null),
        sample: g => `${g.completed}판 중`,
      },
    ],
  },
  {
    title: '힌트 없이 푼 판',
    lines: [
      {
        name: '완주',
        value: g => (g.completed ? `${g.noHint}판` : null),
        sample: g => `${g.completed}판 중`,
      },
      { name: '가장 빠른 시간', value: g => time(g.bestPureMs) },
    ],
  },
  {
    title: '최근 10판까지',
    lines: [
      { name: '평균 시간', value: g => time(g.recentAvgMs), sample: g => `${g.recentCount}판` },
      { name: '힌트 없이', ...outOf(g => g.recentPure) },
      { name: '힌트로 바로 채운 판', ...outOf(g => g.recentDirect) },
    ],
  },
]

/** 위에는 등급별 요약 카드, 아래에는 모드마다 표 하나. 전체 기록과 힌트 없이 푼 기록을 나눠 적는다. */
export function StatsTables() {
  const { data, failed, retry } = useRecord(loadStats)
  if (failed) return <Unread onRetry={retry} />
  if (!data) return null
  const modes = (Object.keys(MODE_NAME) as GameMode[]).flatMap(mode => {
    const groups = data.groups.filter(group => group.mode === mode)
    return groups.length ? [{ mode, groups }] : []
  })
  if (!modes.length) {
    return <p className="empty">아직 시작한 판이 없습니다. 한 판을 풀면 난이도별 기록이 여기에 모입니다.</p>
  }
  return (
    <div className="stats">
      <StatsCards rings={data.rings} />
      {modes.map(({ mode, groups }) => (
        <table key={mode}>
          <caption>{MODE_NAME[mode]}</caption>
          <thead>
            <tr>
              <td />
              {groups.map(({ difficulty }) => (
                <th key={difficulty} scope="col">
                  {GRADE[difficulty].name}
                </th>
              ))}
            </tr>
          </thead>
          {PARTS.map(({ title, lines }) => (
            <tbody key={title}>
              <tr className="part">
                <th scope="rowgroup" colSpan={groups.length + 1}>
                  {title}
                </th>
              </tr>
              {lines.map(line => (
                <tr key={line.name}>
                  <th scope="row">{line.name}</th>
                  {groups.map(group => (
                    <Cell key={group.difficulty} group={group} line={line} />
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      ))}
    </div>
  )
}

function Cell({ group, line }: { group: StatsGroup; line: Line }): ReactNode {
  const value = line.value(group)
  return (
    <td>
      {value === null ? (
        <span className="none">기록 없음</span>
      ) : (
        <>
          {value}
          {line.sample && <small>{line.sample(group)}</small>}
        </>
      )}
    </td>
  )
}
