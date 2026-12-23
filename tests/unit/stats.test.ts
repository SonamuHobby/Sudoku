import { describe, expect, it } from 'vitest'
import {
  achievedDays,
  completionRate,
  currentStreak,
  dailyAfter,
  daysInMonth,
  localDateOf,
  longestStreak,
  practiceSummary,
  ratio,
  summarize,
} from '../../src/storage/stats.ts'
import type { DailyRecord, GameRecord } from '../../src/storage/types.ts'
import { newGame, RESULT } from '../contract/repositoryContract.ts'

const at = (minute: number): string => new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString()

function done(id: string, minute: number, more: Partial<GameRecord> = {}): GameRecord {
  const { activeSlot: _, ...game } = newGame(id)
  return { ...game, status: 'completed', endedAt: at(minute), result: RESULT, ...more }
}

const only = (games: GameRecord[]) => {
  const { groups } = summarize(games)
  expect(groups).toHaveLength(1)
  return groups[0]!
}

describe('TC-UNIT-10 통계 집계', () => {
  it('완주한 판이 없으면 시간과 완주율은 기록 없음이다', () => {
    const playing = only([newGame('a')])
    expect(playing).toMatchObject({
      started: 1,
      active: 1,
      completed: 0,
      bestMs: null,
      bestPureMs: null,
      recentAvgMs: null,
      recentCount: 0,
      recentPure: { hit: 0, total: 0 },
    })
    expect(completionRate(playing)).toBeNull()
    expect(ratio(playing.recentPure)).toBeNull()
    expect(summarize([])).toEqual({ groups: [] })
  })

  it('완주율은 완료 ÷ (완료 + 포기)이고 진행 중인 판을 세지 않는다', () => {
    const quit = done('q', 5, { status: 'abandoned', elapsedMs: 1 })
    const group = only([done('a', 1), done('b', 2), done('c', 3), quit, newGame('d')])
    expect(group).toMatchObject({ started: 5, active: 1, completed: 3, abandoned: 1 })
    expect(completionRate(group)).toBe(0.75)
    // 그만둔 판의 짧은 시간은 최단 기록이 아니다.
    expect(group.bestMs).toBe(0)
    expect(only([quit])).toMatchObject({ bestMs: null, completed: 0 })
    expect(completionRate(only([quit]))).toBe(0)
  })

  it('최근 평균과 비율은 가장 늦게 끝난 10판만 센다', () => {
    // 배열 순서와 끝난 순서를 다르게 한다. 가장 먼저 끝난 0번이 빠져야 한다.
    const games = Array.from({ length: 11 }, (_, i) =>
      done(`g${i}`, i, {
        elapsedMs: i ? i * 100 : 1_000_000,
        hintsUsed: i === 0 || i === 4 ? 2 : 0,
        directReveals: i === 0 || i === 4 ? 1 : 0,
        mistakes: i % 2,
      }),
    ).reverse()
    expect(only(games)).toMatchObject({
      completed: 11,
      recentCount: 10,
      recentAvgMs: 550,
      recentPure: { hit: 9, total: 10 },
      recentDirect: { hit: 1, total: 10 },
      noHint: 9,
      noMistake: 6,
      bestMs: 100,
      bestPureMs: 100,
    })
  })

  it('무힌트 최단 기록은 전체 최단 기록과 따로 둔다', () => {
    const helped = done('a', 1, { elapsedMs: 100, hintsUsed: 1 })
    expect(only([helped])).toMatchObject({ bestMs: 100, bestPureMs: null })
    const pure = done('b', 2, { elapsedMs: 300 })
    expect(only([helped, pure])).toMatchObject({ bestMs: 100, bestPureMs: 300 })
  })

  it('모드와 난이도마다 나누고 정해진 순서로 돌려준다', () => {
    const { groups } = summarize([
      done('a', 1, { mode: 'killer' }),
      done('b', 2, { difficulty: 'master' }),
      done('c', 3),
      done('d', 4, { mode: 'daily' }),
    ])
    expect(groups.map(g => `${g.mode} ${g.difficulty}`)).toEqual([
      'classic easy',
      'classic master',
      'daily easy',
      'killer easy',
    ])
  })
})

describe('TC-UNIT-16 오늘의 도전', () => {
  const local = (y: number, m: number, d: number, h: number, minute = 0): string =>
    new Date(y, m - 1, d, h, minute).toISOString()
  const played = (dailyDate: string, startedAt: string, more: Partial<GameRecord> = {}) =>
    done('a', 1, { mode: 'daily', dailyDate, track: 'standard', startedAt, ...more })
  const onDay = (date: string, startedAt: string, finishedOn: string): boolean =>
    dailyAfter(undefined, played(date, startedAt), finishedOn).onDay

  it('UTC 시각을 기기의 현지 날짜로 바꾼다', () => {
    expect(localDateOf(local(2026, 1, 2, 0))).toBe('2026-01-02')
    expect(localDateOf(local(2026, 12, 31, 23, 59))).toBe('2026-12-31')
  })

  it('그날 완주했거나 그날 시작해 다음 날 끝냈을 때만 당일 기록이다', () => {
    const [day, next] = ['2026-12-23', '2026-12-24']
    expect(onDay(day, local(2026, 12, 23, 9), day)).toBe(true)
    expect(onDay(day, local(2026, 12, 23, 23, 59), next)).toBe(true)
    // 자정이 지난 뒤에 어제의 판을 시작했다.
    expect(onDay(day, local(2026, 12, 24, 0, 1), next)).toBe(false)
    // 그날 시작했지만 이틀 뒤에 끝냈다.
    expect(onDay(day, local(2026, 12, 23, 9), '2026-12-25')).toBe(false)
    // 지난 날짜에 다시 도전했다.
    expect(onDay(day, local(2027, 3, 1, 9), '2027-03-01')).toBe(false)
  })

  it('주간과 월간은 기간 안에 끝냈거나 마지막 날 시작해 다음 날 끝냈을 때 제때 푼 것이다', () => {
    const inTime = (more: Partial<GameRecord>, startedAt: string, finishedOn: string): boolean =>
      dailyAfter(undefined, played('', startedAt, more), finishedOn).onDay
    const week = { mode: 'weekly', dailyDate: '2026-12-27', track: 'week' } as const
    expect(inTime(week, local(2026, 12, 27, 9), '2026-12-27')).toBe(true)
    expect(inTime(week, local(2026, 12, 28, 9), '2027-01-02')).toBe(true)
    expect(inTime(week, local(2027, 1, 2, 23), '2027-01-03')).toBe(true)
    expect(inTime(week, local(2026, 12, 28, 9), '2027-01-03')).toBe(false)
    expect(inTime(week, local(2027, 1, 5, 9), '2027-01-05')).toBe(false)
    const month = { mode: 'monthly', dailyDate: '2028-02-01', track: 'month' } as const
    expect(inTime(month, local(2028, 2, 3, 9), '2028-02-29')).toBe(true)
    expect(inTime(month, local(2028, 2, 29, 23), '2028-03-01')).toBe(true)
    expect(inTime(month, local(2028, 3, 1, 9), '2028-03-01')).toBe(false)
  })

  it('월말, 연말, 윤일에도 다음 날을 바르게 안다', () => {
    expect(onDay('2026-04-30', local(2026, 4, 30, 23), '2026-05-01')).toBe(true)
    expect(onDay('2026-12-31', local(2026, 12, 31, 23), '2027-01-01')).toBe(true)
    expect(onDay('2028-02-28', local(2028, 2, 28, 23), '2028-02-29')).toBe(true)
    expect(onDay('2028-02-28', local(2028, 2, 28, 23), '2028-03-01')).toBe(false)
    expect(onDay('2028-02-29', local(2028, 2, 29, 23), '2028-03-01')).toBe(true)
    expect(onDay('2026-02-28', local(2026, 2, 28, 23), '2026-03-01')).toBe(true)
  })

  it('다시 풀면 횟수와 최단 기록만 바뀌고 당일 달성은 남는다', () => {
    const day = '2026-12-23'
    const start = local(2026, 12, 23, 9)
    const first = dailyAfter(undefined, played(day, start, { elapsedMs: 500, hintsUsed: 1 }), day)
    expect(first).toMatchObject({ completions: 1, bestMs: 500, bestPureMs: null, onDay: true })
    // 나중에 힌트 없이 더 느리게 풀었다.
    const later = played(day, start, { elapsedMs: 900, endedAt: at(90) })
    const second = dailyAfter(first, later, '2027-01-05')
    expect(second).toEqual({ ...first, completions: 2, bestPureMs: 900 })
    // 힌트를 쓴 더 빠른 판은 무힌트 기록을 바꾸지 않는다.
    const fast = played(day, start, { elapsedMs: 100, hintsUsed: 1 })
    expect(dailyAfter(second, fast, '2027-01-05')).toMatchObject({ bestMs: 100, bestPureMs: 900 })
  })

  const record = (date: string, more: Partial<DailyRecord> = {}): DailyRecord => ({
    date,
    track: 'standard',
    completions: 1,
    bestMs: 1,
    bestPureMs: null,
    onDay: true,
    firstEndedAt: at(1),
    ...more,
  })

  it('주간과 월간 도전은 달성 일수에 넣지 않는다', () => {
    const long = [
      record('2026-12-20', { track: 'week' }),
      record('2026-12-01', { track: 'month' }),
    ]
    expect(achievedDays(long)).toEqual([])
    expect(achievedDays([...long, record('2026-12-20')])).toEqual(['2026-12-20'])
  })

  it('두 트랙은 하루로 세고, 지난 날짜 재도전은 달성 일수에 넣지 않는다', () => {
    const days = achievedDays([
      record('2026-12-02'),
      record('2026-12-01', { track: 'easy' }),
      record('2026-12-01'),
      record('2026-12-03', { onDay: false }),
      record('2026-11-30'),
    ])
    expect(days).toEqual(['2026-11-30', '2026-12-01', '2026-12-02'])
    expect(daysInMonth(days, '2026-12')).toBe(2)
    expect(daysInMonth(days, '2026-01')).toBe(0)
  })

  it('연속 일수는 월말, 연말, 윤일을 이어 세고 빈 날에서 끊긴다', () => {
    expect(longestStreak([])).toBe(0)
    expect(longestStreak(['2026-12-30', '2026-12-31', '2027-01-01'])).toBe(3)
    expect(longestStreak(['2028-02-28', '2028-02-29', '2028-03-01'])).toBe(3)
    expect(longestStreak(['2028-02-28', '2028-03-01'])).toBe(1)
    expect(longestStreak(['2026-02-28', '2026-03-01', '2026-03-03'])).toBe(2)
  })

  it('지금 이어지는 일수는 오늘 풀기 전까지 어제의 일수를 유지한다', () => {
    const days = ['2026-12-20', '2026-12-29', '2026-12-30', '2026-12-31']
    expect(currentStreak(days, '2026-12-31')).toBe(3)
    expect(currentStreak(days, '2027-01-01')).toBe(3)
    expect(currentStreak(days, '2027-01-02')).toBe(0)
    expect(currentStreak([], '2027-01-01')).toBe(0)
  })
})

describe('연습 요약', () => {
  it('도움을 받았거나 첫 시도에 틀린 연습은 성공으로 세지 않는다', () => {
    const attempt = (id: string, firstTry: boolean, assisted: boolean) => ({
      id,
      technique: 'X_WING' as const,
      drillId: 'd',
      firstTry,
      assisted,
      completedAt: at(1),
    })
    const list = [attempt('a', true, false), attempt('b', true, true), attempt('c', false, false)]
    expect(practiceSummary(list)).toEqual([
      { technique: 'X_WING', total: 3, recent: { hit: 1, total: 3 } },
    ])
    expect(practiceSummary([])).toEqual([])
  })
})
