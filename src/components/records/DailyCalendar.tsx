import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import { dailyDifficulty, DAY_TRACKS, periodStart, TRACKS } from '../../engine/seed.ts'
import { t } from '../../i18n/index.ts'
import { startDaily } from '../../state/startGame.ts'
import { repository } from '../../state/stores.ts'
import { achievedDays, currentStreak, daysInMonth } from '../../storage/stats.ts'
import type { DailyRecord, Track } from '../../storage/types.ts'
import { durationText, GRADE, periodText } from '../common/text.ts'
import { useStarter } from '../home/useStarter.ts'
import { WaitingBox } from '../home/WaitingBox.tsx'
import { DamagedAsk } from '../common/DamagedAsk.tsx'
import {
  datesOf,
  dayInMonthText,
  fullDayText,
  monthText,
  shiftMonth,
  useToday,
  weekdayText,
  yearMonthText,
} from './dates.ts'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

const trackName = (track: Track): string => t(`records.daily.track.${track}`)
/** 달력의 첫 줄. 2023년 1월 1일이 일요일이다. */
const WEEKDAYS = datesOf('2023-01').slice(0, 7).map(weekdayText)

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
    const values = { track: trackName(track) }
    return record && t(record.onDay ? 'records.daily.done' : 'records.daily.doneLate', values)
  }
  /** 날짜를 읽어 줄 말. 23일 수요일, 기본 완주 */
  const labelOf = (date: string): string =>
    [dayInMonthText(date), ...DAY_TRACKS.map(track => doneText(date, track))]
      .filter(Boolean)
      .join(t('list.separator'))
  /** 달력 한 줄이 한 주다. 아직 오지 않은 주는 비워 둔다. */
  const weekOf = (week: readonly (string | null)[]): string | null => {
    const start = periodStart(week.find(date => date !== null)!, 'week')
    return start <= today ? start : null
  }

  const monthlyText = monthly
    ? t(monthly.onDay ? 'records.daily.monthlyDone' : 'records.daily.monthlyLate')
    : t(isThisMonth ? 'records.daily.monthlyLeft' : 'records.daily.monthlyMissed')
  const streakText =
    isThisMonth && streak > 1
      ? t('records.daily.streak', { count: streak }) + t('list.sentence')
      : ''

  return (
    <div className="daily">
      <section>
        <div className="month-bar">
          <button onClick={() => showMonth(-1)}>{t('records.daily.previousMonth')}</button>
          <h2 aria-live="polite">{yearMonthText(month)}</h2>
          <button onClick={() => showMonth(1)} disabled={isThisMonth}>
            {t('records.daily.nextMonth')}
          </button>
        </div>
        <table ref={grid} role="grid" aria-label={t('records.daily.calendar')} onKeyDown={move}>
          <thead>
            <tr>
              {WEEKDAYS.map(name => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
              <th scope="col" className="week-col">
                {t('records.daily.weekColumn')}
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
                        aria-label={labelOf(date)}
                        tabIndex={date === day ? 0 : -1}
                        onClick={() => setPicked(date)}
                      >
                        <span>{Number(date.slice(8))}</span>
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
          <span>{t('records.daily.legendOrder')}</span>
          <span>
            <i className="mark done" /> {t('records.daily.legendDone')}
          </span>
          <span>
            <i className="mark later" /> {t('records.daily.legendLate')}
          </span>
        </p>
      </section>
      <section className="day-side">
        <p className="month-sum">
          <strong>
            {isThisMonth
              ? t(count ? 'records.daily.thisMonthDays' : 'records.daily.thisMonthNone', { count })
              : t(count ? 'records.daily.monthDays' : 'records.daily.monthNone', {
                  month: monthText(month),
                  count,
                })}
          </strong>
          <span>{streakText + monthlyText}</span>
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
  const state = record ? (record.onDay ? 'weekDone' : 'weekDoneLate') : 'weekLeft'
  return (
    <td className="week-col">
      {start && (
        <>
          <i className={markOf(record)} />
          <span className="sr-only">
            {t(`records.daily.${state}`, { period: periodText(start, 'week') })}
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
        {date === today ? t('records.daily.today', { date: fullDayText(date) }) : fullDayText(date)}
      </h2>
      {TRACKS.map(track => {
        const record = recordOf(track)
        const grade = GRADE[dailyDifficulty(date, track)].name
        const name = trackName(track)
        const period = DAY_TRACKS.includes(track) ? '' : periodText(date, track)
        const result = record ? recordText(record) : ''
        return (
          <button
            key={track}
            className="line"
            aria-disabled={waiting?.key === track}
            onClick={() => void run(track, () => startDaily(date, track))}
          >
            <strong>
              {track === 'easy' ? name : t('records.daily.trackGrade', { track: name, grade })}
            </strong>
            <span className="line-detail">
              {period && result
                ? t('records.daily.periodAndResult', { period, result })
                : period || result}
            </span>
            <span className="line-go">
              {t(record ? 'records.daily.again' : 'records.daily.start')}
            </span>
          </button>
        )
      })}
      <WaitingBox waiting={waiting} onCancel={cancel} />
      {failure?.damaged && <DamagedAsk id={failure.damaged} />}
      {failure && !failure.damaged && (
        <p className="ask" role="alert">
          {t('records.daily.failed')}
        </p>
      )}
    </>
  )
}

function recordText({ track, bestMs, bestPureMs, completions, onDay }: DailyRecord): string {
  const best = durationText(bestMs)
  const later = onDay ? '' : t('list.sentence') + t(`records.daily.late.${track}`)
  if (completions === 1) {
    const key = bestPureMs === null ? 'records.daily.solved' : 'records.daily.solvedPure'
    return t(key, { time: best }) + later
  }
  const count = completions
  if (bestPureMs === null || bestPureMs === bestMs) {
    return t('records.daily.solvedMany', { count, best }) + later
  }
  const pure = durationText(bestPureMs)
  return t('records.daily.solvedManyPure', { count, best, pure }) + later
}
