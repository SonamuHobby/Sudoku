import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import { dailyDifficulty, DAY_TRACKS, periodStart, TRACKS } from '../../engine/seed.ts'
import { startDaily } from '../../state/startGame.ts'
import { repository } from '../../state/stores.ts'
import { achievedDays, currentStreak, daysInMonth } from '../../storage/stats.ts'
import type { DailyRecord, Track } from '../../storage/types.ts'
import { durationText, GRADE, periodText } from '../common/text.ts'
import { useStarter } from '../home/useStarter.ts'
import { WaitingBox } from '../home/WaitingBox.tsx'
import { DamagedAsk } from '../common/DamagedAsk.tsx'
import { datesOf, fullDayText, shiftMonth, useToday, weekdayText } from './dates.ts'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

const TRACK_NAME: Record<Track, string> = {
  standard: '기본',
  easy: '초급',
  week: '주간',
  month: '월간',
}

const loadDailies = (): Promise<DailyRecord[]> => repository.listDailyRecords()

/** 푼 도전의 표시. 기간 안에 푼 판은 채우고, 지나서 푼 판은 비워 그린다. */
const markOf = (record: DailyRecord | undefined): string =>
  record ? (record.onDay ? 'mark done' : 'mark later') : 'mark'

export function DailyCalendar() {
  const today = useToday()
  const { data, failed, retry } = useRecord(loadDailies)
  const [picked, setPicked] = useState<string | null>(null)
  const grid = useRef<HTMLTableElement>(null)

  const records = useMemo(
    () => new Map((data ?? []).map(record => [`${record.date} ${record.track}`, record])),
    [data],
  )
  if (failed) return <Unread onRetry={retry} />
  if (!data) return null

  const day = picked ?? today
  const month = day.slice(0, 7)
  const recordOf = (date: string, track: Track): DailyRecord | undefined =>
    records.get(`${date} ${track}`)
  const achieved = achievedDays(data)
  const count = daysInMonth(achieved, month)
  const streak = currentStreak(achieved, today)
  const isThisMonth = month === today.slice(0, 7)
  const monthly = recordOf(periodStart(day, 'month'), 'month')

  const dates = datesOf(month)
  const lead = new Date(dates[0]!).getUTCDay()
  const cells = [...Array<null>(lead).fill(null), ...dates]
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) =>
    Array.from({ length: 7 }, (_, k) => cells[i * 7 + k] ?? null),
  )

  /** 달을 옮기면 같은 날짜를 고르되, 없거나 오지 않은 날이면 고를 수 있는 마지막 날로 둔다. */
  const showMonth = (step: number): void => {
    const next = datesOf(shiftMonth(month, step)).filter(date => date <= today)
    setPicked(next[Math.min(Number(day.slice(8)), next.length) - 1]!)
  }
  const move = (event: KeyboardEvent): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = new Date(Date.parse(day) + step * 86_400_000).toISOString().slice(0, 10)
    if (next > today) return
    setPicked(next)
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
  }
  const doneText = (date: string, track: Track): string | undefined => {
    const record = recordOf(date, track)
    return record && `${TRACK_NAME[track]} ${record.onDay ? '완주' : '지나서 완주'}`
  }
  /** 날짜 숫자에 이어서 읽어 줄 요일과 완주 여부 */
  const restOf = (date: string): string =>
    [`일 ${weekdayText(date)}`, ...DAY_TRACKS.map(track => doneText(date, track))]
      .filter(Boolean)
      .join(', ')
  /** 달력 한 줄이 한 주다. 아직 오지 않은 주는 비워 둔다. */
  const weekOf = (week: readonly (string | null)[]): string | null => {
    const start = periodStart(week.find(date => date !== null)!, 'week')
    return start <= today ? start : null
  }

  return (
    <div className="daily">
      <section>
        <div className="month-bar">
          <button onClick={() => showMonth(-1)}>이전 달</button>
          <h2 aria-live="polite">
            {month.slice(0, 4)}년 {Number(month.slice(5))}월
          </h2>
          <button onClick={() => showMonth(1)} disabled={isThisMonth}>
            다음 달
          </button>
        </div>
        <table ref={grid} role="grid" aria-label="도전 달력" onKeyDown={move}>
          <thead>
            <tr>
              {Array.from('일월화수목금토', name => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
              <th scope="col" className="week-col">
                주간
              </th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, i) => (
              <tr key={i}>
                {week.map((date, k) => (
                  <td key={k} aria-selected={date ? date === day : undefined}>
                    {date && date > today && (
                      <span className="future">{Number(date.slice(8))}</span>
                    )}
                    {date && date <= today && (
                      <button
                        className={date === today ? 'day today' : 'day'}
                        tabIndex={date === day ? 0 : -1}
                        onClick={() => setPicked(date)}
                      >
                        <span>
                          {Number(date.slice(8))}
                          <span className="sr-only">{restOf(date)}</span>
                        </span>
                        <span className="marks-row">
                          {DAY_TRACKS.map(track => (
                            <i key={track} className={markOf(recordOf(date, track))} />
                          ))}
                        </span>
                      </button>
                    )}
                  </td>
                ))}
                <WeekMark start={weekOf(week)} recordOf={recordOf} />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="legend">
          <span>왼쪽이 기본, 오른쪽이 초급입니다.</span>
          <span>
            <i className="mark done" /> 제때 푼 판
          </span>
          <span>
            <i className="mark later" /> 지나서 푼 판
          </span>
        </p>
      </section>
      <section className="day-side">
        <p className="month-sum">
          <strong>
            {isThisMonth ? '이번 달' : `${Number(month.slice(5))}월`}
            {count ? ` ${count}일을 채웠습니다` : '에는 채운 날이 없습니다'}
          </strong>
          <span>
            {isThisMonth && streak > 1 && `${streak}일째 이어지고 있습니다. `}
            {monthly
              ? monthly.onDay
                ? '월간 도전을 완주했습니다.'
                : '월간 도전은 달이 지난 뒤에 완주했습니다.'
              : isThisMonth
                ? '월간 도전은 아직 남아 있습니다.'
                : '월간 도전은 완주하지 않았습니다.'}
          </span>
        </p>
        <DayDetail
          key={day}
          date={day}
          today={today}
          recordOf={track => recordOf(periodStart(day, track), track)}
        />
      </section>
    </div>
  )
}

interface WeekProps {
  /** 그 주의 첫날. 아직 오지 않은 주면 null */
  start: string | null
  recordOf(date: string, track: Track): DailyRecord | undefined
}

/** 그 주의 주간 도전을 풀었는지. 푸는 단추는 날짜를 고르면 옆에 나온다. */
function WeekMark({ start, recordOf }: WeekProps) {
  const record = start ? recordOf(start, 'week') : undefined
  return (
    <td className="week-col">
      {start && (
        <>
          <i className={markOf(record)} />
          <span className="sr-only">
            {periodText(start, 'week')} 주간 도전{' '}
            {record ? (record.onDay ? '완주' : '지나서 완주') : '아직 풀지 않음'}
          </span>
        </>
      )}
    </td>
  )
}

interface DayProps {
  date: string
  today: string
  recordOf(track: Track): DailyRecord | undefined
}

function DayDetail({ date, today, recordOf }: DayProps) {
  const { waiting, failure, run, cancel } = useStarter()
  return (
    <>
      <h2 className="lines-title">
        {date === today && '오늘, '}
        {fullDayText(date)}
      </h2>
      {TRACKS.map(track => {
        const record = recordOf(track)
        const grade = GRADE[dailyDifficulty(date, track)].name
        return (
          <button
            key={track}
            className="line"
            aria-disabled={waiting?.key === track}
            onClick={() => void run(track, () => startDaily(date, track))}
          >
            <strong>{track === 'easy' ? '초급' : `${TRACK_NAME[track]}, ${grade}`}</strong>
            <span className="line-detail">
              {[
                !DAY_TRACKS.includes(track) && periodText(date, track),
                record && recordText(record),
              ]
                .filter(Boolean)
                .join('. ')}
            </span>
            <span className="line-go">{record ? '다시 풀기' : '풀기'}</span>
          </button>
        )
      })}
      <WaitingBox waiting={waiting} onCancel={cancel} />
      {failure?.damaged && <DamagedAsk id={failure.damaged} />}
      {failure && !failure.damaged && (
        <p className="ask" role="alert">
          문제를 준비하지 못했습니다. 다시 눌러 주세요.
        </p>
      )}
    </>
  )
}

const PERIOD: Record<Track, string> = {
  standard: '그날이',
  easy: '그날이',
  week: '그 주가',
  month: '그 달이',
}

function recordText({ track, bestMs, bestPureMs, completions, onDay }: DailyRecord): string {
  const best = durationText(bestMs)
  const later = onDay ? '' : ` ${PERIOD[track]} 지난 뒤에 푼 판입니다.`
  if (completions === 1) {
    return `${best}에${bestPureMs === null ? '' : ' 힌트 없이'} 풀었습니다.${later}`
  }
  const pure =
    bestPureMs === null || bestPureMs === bestMs
      ? ''
      : `, 힌트 없이는 ${durationText(bestPureMs)}`
  return `${completions}번 풀었고 가장 빠른 기록은 ${best}${pure}입니다.${later}`
}
