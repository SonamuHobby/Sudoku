import { describe, expect, it } from 'vitest'
import type { SolveStep, TechniqueCode } from '../../src/engine/types.ts'
import {
  lessonAfter,
  type Ledger,
  trailAfter,
  unlockedBy,
} from '../../src/storage/achievements.ts'
import type {
  AchievementCode,
  DailyRecord,
  GameMode,
  GameRecord,
  TrailRecord,
} from '../../src/storage/types.ts'
import { newGame, RESULT } from '../contract/repositoryContract.ts'

const END = '2026-12-23T01:00:00.000Z'
const NOTHING: Ledger = { dailies: [], trail: [], achievements: [] }

/** 어떤 난이도 업적도 받지 못하는 완주에서 시작해 조건을 하나씩 바꾼다. */
function done(more: Partial<GameRecord> = {}): GameRecord {
  const { activeSlot: _, ...game } = newGame('g')
  return {
    ...game,
    status: 'completed',
    endedAt: END,
    result: RESULT,
    elapsedMs: 3_600_000,
    mistakes: 1,
    hintsUsed: 1,
    usedNotes: true,
    ...more,
  }
}

const codes = (game: GameRecord, ledger = NOTHING): AchievementCode[] =>
  unlockedBy(game, ledger).map(({ code }) => code)
const path = (...techniques: TechniqueCode[]): SolveStep[] =>
  techniques.map(technique => ({ technique, cells: [], digits: 0, units: [], eliminations: [] }))
const rating = (...techniques: TechniqueCode[]): GameRecord['rating'] => ({
  version: 'v1',
  maxTier: 4,
  knots: 1,
  path: path(...techniques),
})

describe('TC-UNIT-10 업적', () => {
  it('첫 완주는 모드와 난이도에 상관없이 해금하고, 판과 시각을 남긴다', () => {
    expect(unlockedBy(done(), NOTHING)).toEqual([
      { code: 'FIRST_STEP', unlockedAt: END, gameId: 'g' },
    ])
    const modes: GameMode[] = ['custom', 'diagonal', 'killer']
    for (const mode of modes) expect(codes(done({ mode }))).toEqual(['FIRST_STEP'])
  })

  it('이미 해금한 업적은 다시 돌려주지 않는다', () => {
    const achievements = unlockedBy(done(), NOTHING)
    expect(codes(done(), { ...NOTHING, achievements })).toEqual([])
  })

  it('순수 논리의 힘은 상급 이상에서 힌트와 실수가 모두 0이어야 한다', () => {
    const clean = { hintsUsed: 0, mistakes: 0 }
    const has = (more: Partial<GameRecord>) => codes(done(more)).includes('PURE_MIND_HARD')
    expect(has({ ...clean, difficulty: 'medium' })).toBe(false)
    for (const difficulty of ['hard', 'expert', 'master'] as const) {
      expect(has({ ...clean, difficulty })).toBe(true)
    }
    expect(has({ ...clean, difficulty: 'hard', hintsUsed: 1 })).toBe(false)
    expect(has({ ...clean, difficulty: 'hard', mistakes: 1 })).toBe(false)
  })

  it('머릿속의 격자는 중급 이상에서 메모를 한 번도 쓰지 않아야 한다', () => {
    const has = (more: Partial<GameRecord>) => codes(done(more)).includes('MENTAL_MATH')
    expect(has({ usedNotes: false, difficulty: 'easy' })).toBe(false)
    expect(has({ usedNotes: false, difficulty: 'medium' })).toBe(true)
    expect(has({ usedNotes: false, difficulty: 'master' })).toBe(true)
    expect(has({ usedNotes: true, difficulty: 'medium' })).toBe(false)
  })

  it('바람 같은 손끝은 초급을 정확히 180초까지, 실수 없이', () => {
    const has = (more: Partial<GameRecord>) =>
      codes(done({ mistakes: 0, elapsedMs: 180_000, ...more })).includes('SPEED_BREEZE')
    expect(has({})).toBe(true)
    expect(has({ elapsedMs: 180_001 })).toBe(false)
    expect(has({ mistakes: 1 })).toBe(false)
    expect(has({ difficulty: 'medium' })).toBe(false)
  })

  it('날개를 읽는 눈은 표준 경로에 X-윙이나 XY-윙이 있는 전문가 판을 힌트 없이', () => {
    const has = (more: Partial<GameRecord>) =>
      codes(done({ difficulty: 'expert', hintsUsed: 0, ...more })).includes('WING_TAMER')
    expect(has({ rating: rating('NAKED_PAIR', 'X_WING', 'FULL_HOUSE') })).toBe(true)
    expect(has({ rating: rating('XY_WING') })).toBe(true)
    expect(has({ rating: rating('NAKED_QUAD', 'HIDDEN_TRIPLE') })).toBe(false)
    expect(has({ rating: rating('X_WING'), hintsUsed: 1 })).toBe(false)
    expect(has({ rating: rating('X_WING'), difficulty: 'master' })).toBe(false)
  })

  it('마스터의 경지는 도움을 받아도 마스터를 완주하면 해금한다', () => {
    expect(codes(done({ difficulty: 'master' }))).toContain('MASTER_SUMMIT')
    expect(codes(done({ difficulty: 'expert' }))).not.toContain('MASTER_SUMMIT')
  })

  it('직접 입력한 문제는 난이도 업적에서 빠지고, 숲길과 변형은 들어간다', () => {
    const best = {
      difficulty: 'expert',
      hintsUsed: 0,
      mistakes: 0,
      usedNotes: false,
      rating: rating('X_WING'),
    } as const
    const all = ['FIRST_STEP', 'PURE_MIND_HARD', 'MENTAL_MATH', 'WING_TAMER']
    expect(codes(done({ ...best, mode: 'custom' }))).toEqual(['FIRST_STEP'])
    expect(codes(done({ ...best, mode: 'trail', technique: 'X_WING' }))).toEqual(all)
    expect(codes(done({ ...best, mode: 'killer' }))).toEqual(all)
  })

  const day = (date: string, more: Partial<DailyRecord> = {}): DailyRecord => ({
    date,
    track: 'standard',
    completions: 1,
    bestMs: 1,
    bestPureMs: null,
    onDay: true,
    firstEndedAt: END,
    ...more,
  })
  const december = (from: number, count: number): DailyRecord[] =>
    Array.from({ length: count }, (_, i) => day(`2026-12-${String(from + i).padStart(2, '0')}`))
  const daily = done({ mode: 'daily', dailyDate: '2026-12-31', track: 'standard' })
  const earns = (code: AchievementCode, dailies: DailyRecord[]): boolean =>
    codes(daily, { ...NOTHING, dailies }).includes(code)

  it('일주일의 루틴은 6일이 아니라 7일 연속이어야 한다', () => {
    expect(earns('DAILY_STREAK_7', december(20, 6))).toBe(false)
    expect(earns('DAILY_STREAK_7', december(20, 7))).toBe(true)
    expect(earns('DAILY_STREAK_7', [...december(10, 6), ...december(17, 6)])).toBe(false)
    // 해를 넘긴 7일
    const newYear = [...december(28, 4), day('2027-01-01'), day('2027-01-02'), day('2027-01-03')]
    expect(earns('DAILY_STREAK_7', newYear)).toBe(true)
    // 가운데 하루를 나중에 채운 7일은 연속이 아니다.
    const late = december(20, 7).map((r, i) => ({ ...r, onDay: i !== 3 }))
    expect(earns('DAILY_STREAK_7', late)).toBe(false)
    expect(codes(done(), { ...NOTHING, dailies: december(20, 7) })).toEqual(['FIRST_STEP'])
  })

  it('주간과 월간 도전은 연속 일수에 들어가지 않는다', () => {
    const six = december(20, 6)
    const long = [
      day('2026-12-26', { track: 'week' }),
      day('2026-12-19', { track: 'month' }),
    ]
    expect(earns('DAILY_STREAK_7', [...six, ...long])).toBe(false)
    const weekly = done({ mode: 'weekly', dailyDate: '2026-12-20', track: 'week' })
    expect(codes(weekly, { ...NOTHING, dailies: december(20, 7) })).toEqual(['FIRST_STEP'])
  })

  it('보름달 스탬프는 같은 달에 15일을 달성해야 한다', () => {
    const odd = (count: number) =>
      december(1, 31)
        .filter((_, i) => i % 2 === 0)
        .slice(0, count)
    expect(earns('DAILY_MONTH_15', odd(14))).toBe(false)
    expect(earns('DAILY_MONTH_15', odd(15))).toBe(true)
    // 같은 날의 두 트랙은 하루, 지난 날짜 재도전과 다른 달은 세지 않는다.
    const extra = [
      day('2026-12-01', { track: 'easy' }),
      day('2026-12-30', { onDay: false }),
      day('2026-11-30'),
    ]
    expect(earns('DAILY_MONTH_15', [...odd(14), ...extra])).toBe(false)
  })

  const gates = (passed: number, failed = 0): TrailRecord[] =>
    Array.from({ length: passed + failed }, (_, i) => ({
      technique: `T${i}` as TechniqueCode,
      lesson: true,
      boards: [true, true],
      gate: i < passed,
      updatedAt: END,
    }))

  it('숲길 업적은 통과한 관문 6곳과 11곳에서 해금한다', () => {
    const trail = done({ mode: 'trail', technique: 'X_WING', trailStep: 'gate' })
    const earned = (passed: number, failed?: number) =>
      codes(trail, { ...NOTHING, trail: gates(passed, failed) }).filter(c => c.startsWith('TRAIL'))
    expect(earned(5, 6)).toEqual([])
    expect(earned(6)).toEqual(['TRAIL_HALF'])
    expect(earned(10, 1)).toEqual(['TRAIL_HALF'])
    expect(earned(11)).toEqual(['TRAIL_HALF', 'TRAIL_END'])
  })
})

describe('숲길 정거장', () => {
  const play = (trailStep: 'board1' | 'board2' | 'gate', hintsUsed = 0): GameRecord =>
    done({ mode: 'trail', technique: 'X_WING', trailStep, hintsUsed })

  it('판은 힌트를 써도 완주로 남고, 두 판을 따로 기록한다', () => {
    const one = trailAfter(undefined, play('board2', 3))!
    expect(one).toEqual({
      technique: 'X_WING',
      lesson: false,
      boards: [false, true],
      gate: false,
      updatedAt: END,
    })
    expect(trailAfter(one, play('board1'))).toEqual({ ...one, boards: [true, true] })
    expect(trailAfter(one, play('board2'))).toBeNull()
  })

  it('관문은 힌트 없이 완주해야 통과하고, 통과한 뒤에는 되돌아가지 않는다', () => {
    expect(trailAfter(undefined, play('gate', 1))).toBeNull()
    const passed = trailAfter(undefined, play('gate'))!
    expect(passed.gate).toBe(true)
    expect(trailAfter(passed, play('gate', 1))).toBeNull()
  })

  it('배우기는 한 번만 남고 판과 관문 기록을 바꾸지 않는다', () => {
    const passed = trailAfter(undefined, play('gate'))!
    const learned = lessonAfter(passed, 'X_WING', '2026-12-24T00:00:00.000Z')!
    expect(learned).toMatchObject({ lesson: true, gate: true })
    expect(lessonAfter(learned, 'X_WING', END)).toBeNull()
  })
})
