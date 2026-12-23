import { describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { parseGrid } from '../../src/engine/board.ts'
import type { CoachApi } from '../../src/engine/coachTypes.ts'
import { analyzeGame, median, nextPlay, ringShape } from '../../src/engine/gameAnalysis.ts'
import { solveLogically } from '../../src/engine/logicalSolver.ts'
import { techniquesFor } from '../../src/engine/techniques/index.ts'
import {
  CLASSIC,
  DIAGONAL,
  type Rules,
  rulesFor,
  UNITS,
  unitsOf,
} from '../../src/engine/topology.ts'
import type { Cage } from '../../src/engine/types.ts'
import { createGameStore } from '../../src/state/createGameStore.ts'
import { DEFAULT_SETTINGS } from '../../src/state/createSettingsStore.ts'
import type { ChangeKind, GameEvent } from '../../src/state/gameModel.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'

describe('TC-UNIT-18 나이테의 결', () => {
  const every = (gap: number, count: number): number[] =>
    Array.from({ length: count }, (_, i) => (i + 1) * gap)

  it('빈 기록과 한 칸짜리 기록을 받는다', () => {
    expect(ringShape([])).toEqual([])
    expect(ringShape([5_000])).toEqual([0])
  })

  it('간격이 모두 같으면 굴곡이 없다', () => {
    expect(ringShape(every(4_000, 45))).toEqual(Array(45).fill(0))
  })

  it('250ms 미만으로 이어 놓은 칸은 모두 250ms로 본다', () => {
    const uneven = [0, 30, 40, 200, 210, 449]
    expect(ringShape(uneven)).toEqual(Array(6).fill(0))
    for (const x of ringShape([...every(10, 20), 200 + 60_000])) {
      expect(Number.isFinite(x)).toBe(true)
      expect(x).toBeLessThanOrEqual(3)
    }
  })

  it('오래 머문 칸에서 결이 가장 높고, 이웃 칸으로 이어진다', () => {
    const gaps = Array<number>(30).fill(3_000)
    gaps[12] = 60_000
    let time = 0
    const ring = ringShape(gaps.map(gap => (time += gap)))
    expect(ring.indexOf(Math.max(...ring))).toBe(12)
    expect(ring[11]).toBeCloseTo(ring[13]!)
    expect(ring[11]).toBeGreaterThan(0)
    expect(ring[5]).toBe(0)
    // 20배는 log2로 4.3이지만 3에서 자르고, 이웃 0과 섞여 1.5가 된다.
    expect(ring[12]).toBe(1.5)
  })

  it('끝 칸의 굴곡은 처음 칸으로 이어진다', () => {
    const gaps = Array<number>(10).fill(2_000)
    gaps[9] = 8_000
    let time = 0
    const ring = ringShape(gaps.map(gap => (time += gap)))
    expect(ring[0]).toBe(0.5)
    expect(ring[8]).toBe(0.5)
    expect(ring[9]).toBe(1)
  })

  it('같은 기록은 놓은 칸의 순서와 상관없이 같은 결이 된다', () => {
    const times = [9_000, 1_200, 30_500, 4_000, 4_100, 12_000]
    const ring = ringShape(times)
    expect(ringShape(times)).toEqual(ring)
    expect(ringShape([...times].reverse())).toEqual(ring)
    expect(times).toEqual([9_000, 1_200, 30_500, 4_000, 4_100, 12_000])
  })

  it('중앙값은 짝수 개에서 가운데 둘의 평균이다', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
  })
})

type Place = { cell: number; digit: number }
/** 한 판의 고정 문제와 표준 풀이가 숫자를 놓는 순서 */
interface Fixture {
  givens: number[]
  solution: number[]
  order: Place[]
  rules: Rules
  /** 표준 풀이의 예상 옹이 수 */
  expected: number
}

function solve(givens: number[], rules: Rules): Fixture {
  const solved = solveLogically(givens, techniquesFor(rules), rules)
  if (solved.status !== 'solved') throw new Error('풀리지 않는 문제')
  const { path, knots } = solved.rating!
  const order = path.flatMap(step => step.place ?? [])
  return { givens, solution: solved.values, order, rules, expected: knots }
}
const fixture = (id: string): Fixture =>
  solve(parseGrid(PUZZLES.find(p => p.id === id)!.givens)!, CLASSIC)

/** 완성판과 칸마다 적은 케이지 이름(36진수)으로 초기 숫자가 없는 킬러 판을 만든다 */
function killer(solution: string, names: string): Fixture {
  const cages: Cage[] = [...new Set(names)].map((name, id) => {
    const cells = [...names].flatMap((other, cell) => (other === name ? [cell] : []))
    return { id, cells, sum: cells.reduce((sum, cell) => sum + Number(solution[cell]), 0) }
  })
  return solve(Array(81).fill(0), rulesFor({ kind: 'killer', cages }))
}

/** 시각을 정해 가며 기록을 쌓는다. 이전 값은 직접 따라간다. */
class Log {
  events: GameEvent[] = []
  at = 0
  readonly values: number[]
  constructor(readonly game: Fixture) {
    this.values = [...game.givens]
  }
  private push(event: { type: string } & Record<string, unknown>): this {
    this.events.push({ seq: this.events.length + 1, at: this.at, ...event } as unknown as GameEvent)
    return this
  }
  wait(ms: number): this {
    this.at += ms
    return this
  }
  set(places: readonly Place[], kind: ChangeKind = 'place'): this {
    const changes = places.map(({ cell, digit }) => {
      const prevValue = this.values[cell]!
      this.values[cell] = digit
      return { cell, prevValue, nextValue: digit, prevNotes: 0, nextNotes: 0 }
    })
    return this.push({ type: 'change', kind, changes })
  }
  /** 표준 순서의 from번째부터 to번째 전까지 같은 간격으로 놓는다 */
  play(from: number, to: number, gap: number): this {
    for (const place of this.game.order.slice(from, to)) this.wait(gap).set([place])
    return this
  }
  mark(event: { type: string } & Record<string, unknown>): this {
    return this.push(event)
  }
  analyze() {
    const { givens, solution, rules } = this.game
    return analyzeGame({ givens, solution, events: this.events, rules })
  }
}

/** 엔진과 따로, 규칙을 그대로 옮긴 판정. 남은 자리가 하나뿐인 칸이나 숫자가 있는지 센다. */
function hasEasyMove(values: readonly number[]): boolean {
  const can = (cell: number, digit: number): boolean =>
    !values[cell] && unitsOf(cell).every(unit => UNITS[unit]!.every(c => values[c] !== digit))
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  return (
    values.some((_, cell) => digits.filter(d => can(cell, d)).length === 1) ||
    UNITS.some(unit => digits.some(d => unit.filter(cell => can(cell, d)).length === 1))
  )
}

/** 표준 순서로 놓을 때 막힌 자리의 번호 */
function stuckAt({ givens, order }: Fixture): number[] {
  const values = [...givens]
  return order.flatMap(({ cell, digit }, i) => {
    const stuck = !hasEasyMove(values)
    values[cell] = digit
    return stuck ? [i] : []
  })
}

describe('TC-UNIT-18 지나온 옹이', () => {
  const smooth = fixture('b1:easy:01')
  const lasting = fixture('b1:hard:08')
  const twice = fixture('b1:expert:01')

  it('시험에 쓰는 판이 막히는 자리는 따로 계산해도 같다', () => {
    expect(stuckAt(smooth)).toEqual([])
    expect(stuckAt(lasting)).toEqual([14, 15])
    expect(stuckAt(twice)).toEqual([29, 39])
  })

  it('쉬운 칸이 늘 남아 있던 판에는 옹이가 없다', () => {
    const { ring, knots } = new Log(smooth).play(0, 81, 3_000).analyze()
    expect(knots).toEqual([])
    expect(ring).toEqual(Array(smooth.order.length).fill(0))
  })

  it('막힌 상태가 이어지면 옹이 하나로 보고, 처음 놓은 숫자가 결정적 한 수다', () => {
    const { ring, knots } = new Log(lasting)
      .play(0, 14, 2_000)
      .wait(58_000)
      .play(14, 81, 2_000)
      .analyze()
    expect(knots).toEqual([
      { fromMs: 28_000, toMs: 88_000, ...lasting.order[14]!, assisted: false, index: 14 },
    ])
    expect(ring).toHaveLength(lasting.order.length)
    expect(ring.indexOf(Math.max(...ring))).toBe(14)
  })

  it('다시 놓을 수 있게 된 뒤에 또 막히면 새 옹이다', () => {
    const { knots } = new Log(twice).play(0, 30, 1_000).wait(9_000).play(30, 81, 1_000).analyze()
    expect(knots).toEqual([
      { fromMs: 29_000, toMs: 30_000, ...twice.order[29]!, assisted: false, index: 29 },
      { fromMs: 48_000, toMs: 49_000, ...twice.order[39]!, assisted: false, index: 39 },
    ])
  })

  it('같은 기록은 언제나 같은 결과이고, 받은 기록을 바꾸지 않는다', () => {
    const log = new Log(twice).play(0, 81, 1_700)
    const before = structuredClone(log.events)
    const first = log.analyze()
    expect(log.analyze()).toEqual(first)
    expect(log.events).toEqual(before)
  })

  it('지웠다 다시 놓은 칸은 끝까지 남은 입력의 시각과 순서를 쓴다', () => {
    const [first] = smooth.order as [Place]
    const { cell, digit } = first
    const wrong = { cell, digit: (digit % 9) + 1 }
    const count = smooth.order.length
    const { ring, knots } = new Log(smooth)
      .wait(500)
      .set([wrong])
      .wait(500)
      .set([first])
      .play(1, count - 1, 1_000)
      .set([{ cell, digit: 0 }], 'erase')
      .play(count - 1, count, 1_000)
      .wait(8_000)
      .set([first])
      .analyze()
    expect(knots).toEqual([])
    // 첫 칸을 마지막에 다시 놓았으므로 처음 간격은 2초, 마지막 간격은 8초다.
    expect(ring).toHaveLength(count)
    expect(ring.at(-1)).toBe((0 + 2 * 3 + 1) / 4)
    expect(ring[0]).toBe((3 + 2 * 1 + 0) / 4)
    expect(ring[1]).toBe(0.25)
    expect(ring[20]).toBe(0)
  })

  it('되돌리기, 다시 실행, 체크포인트 복귀로 돌아온 숫자는 돌아온 시각에 놓은 것이다', () => {
    const count = smooth.order.length
    const last = smooth.order.slice(count - 2)
    const ending = (log: Log) => log.analyze().ring.slice(-3)
    const start = () => new Log(smooth).play(0, count - 2, 1_000)

    const plain = ending(start().play(count - 2, count, 4_000))
    const redone = start().wait(500).set([last[0]!]).wait(500).mark({ type: 'undo' })
    redone.wait(3_000).mark({ type: 'redo' })
    expect(ending(redone.wait(4_000).set([last[1]!]))).toEqual(plain)

    const undone = start().wait(500).set([last[0]!])
    undone.wait(500).set([{ ...last[0]!, digit: 0 }], 'erase').wait(3_000).mark({ type: 'undo' })
    expect(ending(undone.wait(4_000).set([last[1]!]))).toEqual(plain)

    const restored = start().wait(500).set([last[0]!]).mark({ type: 'checkpoint', name: '여기' })
    restored.set([{ ...last[0]!, digit: 0 }], 'erase').wait(3_500).set([last[0]!], 'restore')
    expect(ending(restored.wait(4_000).set([last[1]!]))).toEqual(plain)
  })

  it('250ms 미만으로 이어 놓은 칸은 같은 간격으로 본다', () => {
    const { ring } = new Log(smooth).play(0, 20, 30).play(20, 81, 240).analyze()
    expect(ring).toEqual(Array(smooth.order.length).fill(0))
  })

  it('한 번에 마무리로 채운 칸은 중앙값 간격으로 본다', () => {
    const count = smooth.order.length
    const { ring, knots } = new Log(smooth)
      .play(0, count - 9, 3_000)
      .wait(40_000)
      .set(smooth.order.slice(count - 9), 'sweep')
      .analyze()
    expect(knots).toEqual([])
    expect(ring).toEqual(Array(count).fill(0))
  })

  it('일시정지한 시간은 머문 시간과 결에 들어가지 않는다', async () => {
    const finish = async (breakMs: number) => {
      let ms = 0
      const store = createGameStore({
        repository: new MemoryRepository(),
        // 힌트를 쓰지 않으므로 부르는 일이 없다.
        coach: {} as CoachApi,
        settings: () => DEFAULT_SETTINGS,
        clock: () => ms,
        newId: () => 'game',
      })
      const state = store.getState
      state().startNew(PUZZLES.find(p => p.id === 'b1:hard:08')!, { mode: 'classic' })
      lasting.order.forEach(({ cell, digit }, i) => {
        ms += 2_000
        if (i === 14) {
          state().pause('user')
          ms += breakMs
          state().resume()
          ms += 5_000
        }
        state().setCursor(cell)
        state().inputDigit(digit)
      })
      await state().settle()
      return state().result!
    }
    const played = await finish(3_600_000)
    expect(played.knots).toEqual([
      { fromMs: 28_000, toMs: 35_000, ...lasting.order[14]!, assisted: false, index: 14 },
    ])
    expect(played).toEqual(await finish(0))
  })

  it('대각선 판에서는 대각선에서 바로 찾을 수 있는 칸도 쉬운 칸이다', () => {
    const diagonal = solve(
      parseGrid('000047038080503000000000109900000083052908410870000002709000000000701090520630000')!,
      DIAGONAL,
    )
    const log = new Log(diagonal).play(0, 81, 1_000)
    expect(log.analyze().knots).toEqual([])
    // 같은 기록을 대각선 없이 보면 한 번 막힌다.
    const { givens, solution } = diagonal
    const plain = analyzeGame({ givens, solution, events: log.events, rules: CLASSIC })
    expect(plain.knots.map(knot => knot.index)).toEqual([8])
  })

  it('킬러 판에서는 케이지 합과 45 규칙으로 찾을 수 있는 칸을 쉬운 칸으로 본다', () => {
    const easy = killer(
      '465397128813245769297186435358624917146978253729531846532719684981463572674852391',
      'oogrrjjaigggmrjwainbbm11ssinbp711t00ccp7qq400cckqq443lduk882h3ld66552h3ldee99vffl',
    )
    const hard = killer(
      '749168253382495671165372948697853124438216597521947386813729465954681732276534819',
      'gr22666ccgrmm677tcggoojj558900dnjs88900dnpfff9bbdnpfiilh44eee11lh4kkeaa3hh4qkkaa3',
    )
    for (const game of [easy, hard]) {
      const { ring, knots } = new Log(game).play(0, 81, 1_000).analyze()
      expect(ring).toHaveLength(81)
      expect(knots).toHaveLength(game.expected)
    }
    expect([easy.expected, hard.expected]).toEqual([0, 1])
  })

  it('끝나지 않은 기록은 분석하지 않는다', () => {
    expect(() => new Log(smooth).play(0, 10, 1_000).analyze()).toThrow('완주하지 않은')
  })

  describe('도움', () => {
    const until = 14
    /** 첫 막힘 직전까지 놓고, 도움을 받은 뒤 이어서 끝낸다 */
    const assisted = (help: (log: Log) => Log): boolean => {
      const log = help(new Log(lasting).play(0, until, 1_000)).play(until, 81, 1_000)
      return log.analyze().knots[0]!.assisted
    }

    it('막혀 있는 동안 연 힌트, 이유 묻기, 맞지 않는 칸 안내를 도움으로 본다', () => {
      expect(assisted(log => log)).toBe(false)
      for (const event of [
        { type: 'hint', hintId: 'h' },
        { type: 'explain', cell: 0, digit: 1 },
        { type: 'check' },
      ]) {
        expect(assisted(log => log.wait(300).mark(event))).toBe(true)
      }
    })

    it('막히기 전과 옹이를 푼 뒤에 받은 도움은 넣지 않는다', () => {
      const hint = { type: 'hint', hintId: 'h' }
      const before = new Log(lasting).play(0, 5, 1_000).mark(hint).play(5, 81, 1_000)
      const after = new Log(lasting).play(0, 15, 1_000).wait(10).mark(hint).play(15, 81, 1_000)
      expect(before.analyze().knots.map(k => k.assisted)).toEqual([false])
      expect(after.analyze().knots.map(k => k.assisted)).toEqual([false])
    })

    it('막혀 있는 구간의 끝과 같은 시각은 넣고 시작과 같은 시각은 넣지 않는다', () => {
      const hint = { type: 'hint', hintId: 'h' }
      expect(assisted(log => log.mark(hint))).toBe(false)
      const atEnd = new Log(lasting).play(0, 14, 1_000).wait(1_000).mark(hint)
      atEnd.set([lasting.order[14]!]).play(15, 81, 1_000)
      expect(atEnd.analyze().knots[0]!.assisted).toBe(true)
    })

    it('결정적 한 수를 힌트로 놓았으면 되돌렸다 다시 실행해도 도움이다', () => {
      const knot = lasting.order[14]!
      const applied = new Log(lasting).play(0, 14, 1_000).wait(1_000).set([knot], 'hint')
      const again = applied.mark({ type: 'undo' }).wait(5_000).mark({ type: 'redo' })
      expect(again.play(15, 81, 1_000).analyze().knots).toEqual([
        { fromMs: 14_000, toMs: 20_000, ...knot, assisted: true, index: 14 },
      ])
    })
  })
})

describe('다음 판 추천', () => {
  const games = (pure: number, helped: number) => [
    ...Array.from({ length: helped }, () => ({ hintsUsed: 2 })),
    ...Array.from({ length: pure }, () => ({ hintsUsed: 0 })),
  ]

  it('최근 10판 중 9판 이상 힌트 없이 풀었으면 한 등급 위를 권한다', () => {
    expect(nextPlay('medium', games(9, 1))).toEqual({
      difficulty: 'hard',
      up: true,
      recentPure: { hit: 9, total: 10 },
    })
    expect(nextPlay('medium', games(8, 2))).toMatchObject({ difficulty: 'medium', up: false })
  })

  it('10판이 되기 전에는 올리지 않는다', () => {
    expect(nextPlay('easy', [])).toEqual({
      difficulty: 'easy',
      up: false,
      recentPure: { hit: 0, total: 0 },
    })
    expect(nextPlay('easy', games(9, 0))).toMatchObject({ difficulty: 'easy', up: false })
    expect(nextPlay('easy', games(10, 0))).toMatchObject({ difficulty: 'medium', up: true })
  })

  it('최근 10판만 본다', () => {
    expect(nextPlay('hard', [...games(10, 0), ...games(0, 20)]).difficulty).toBe('expert')
    expect(nextPlay('hard', [...games(0, 2), ...games(20, 0)]).difficulty).toBe('hard')
  })

  it('마스터에서는 올리지 않는다', () => {
    expect(nextPlay('master', games(10, 0))).toMatchObject({ difficulty: 'master', up: false })
  })
})
