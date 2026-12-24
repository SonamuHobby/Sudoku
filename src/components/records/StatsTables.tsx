import { type ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { repository } from '../../state/stores.ts'
import { completionRate, ratio } from '../../storage/stats.ts'
import type { GameMode, Rate, RingRecord, StatsGroup, StatsSummary } from '../../storage/types.ts'
import { clockText, GRADE } from '../common/text.ts'
import { StatsCards } from './StatsCards.tsx'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

const MODE_NAME: Record<GameMode, string> = {
  classic: t('records.stats.mode.classic'),
  daily: t('records.stats.mode.daily'),
  weekly: t('records.stats.mode.weekly'),
  monthly: t('records.stats.mode.monthly'),
  trail: t('records.stats.mode.trail'),
  diagonal: t('records.stats.mode.diagonal'),
  killer: t('records.stats.mode.killer'),
  custom: t('records.stats.mode.custom'),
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
  sample: group => {
    const { total, hit } = rate(group)
    return t('records.stats.hitOfGames', { count: total, hit })
  },
})

const PARTS: { title: string; lines: Line[] }[] = [
  {
    title: t('records.stats.all'),
    lines: [
      {
        name: t('records.stats.completed'),
        value: g => t('records.stats.games', { count: g.completed }),
      },
      {
        name: t('records.stats.completionRate'),
        value: g => percent(completionRate(g)),
        sample: g => t('records.stats.ofGames', { count: g.completed + g.abandoned }),
      },
      { name: t('records.stats.best'), value: g => time(g.bestMs) },
      {
        name: t('records.stats.noMistake'),
        value: g => (g.completed ? t('records.stats.games', { count: g.noMistake }) : null),
        sample: g => t('records.stats.ofGames', { count: g.completed }),
      },
    ],
  },
  {
    title: t('records.stats.pure'),
    lines: [
      {
        name: t('records.stats.completed'),
        value: g => (g.completed ? t('records.stats.games', { count: g.noHint }) : null),
        sample: g => t('records.stats.ofGames', { count: g.completed }),
      },
      { name: t('records.stats.best'), value: g => time(g.bestPureMs) },
    ],
  },
  {
    title: t('records.stats.recent'),
    lines: [
      {
        name: t('records.stats.average'),
        value: g => time(g.recentAvgMs),
        sample: g => t('records.stats.games', { count: g.recentCount }),
      },
      { name: t('records.stats.recentPure'), ...outOf(g => g.recentPure) },
      { name: t('records.stats.recentDirect'), ...outOf(g => g.recentDirect) },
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
    return <p className="empty">{t('records.stats.empty')}</p>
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
        <span className="none">{t('records.stats.none')}</span>
      ) : (
        <>
          {value}
          {line.sample && <small>{line.sample(group)}</small>}
        </>
      )}
    </td>
  )
}
