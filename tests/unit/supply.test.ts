import { beforeEach, describe, expect, it } from 'vitest'
import { dailyFallback } from '../../src/data/dailyFallback.ts'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { VARIANT_PUZZLES } from '../../src/data/variants.ts'
import { parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { generateFromSeed } from '../../src/engine/generateFromSeed.ts'
import { advancedSteps, type Generated, GRADE_RULES } from '../../src/engine/generator.ts'
import { solveLogically } from '../../src/engine/logicalSolver.ts'
import { dailySeed, type Track } from '../../src/engine/seed.ts'
import type { Difficulty, Puzzle } from '../../src/engine/types.ts'
import { PuzzleSupply, type SupplyDeps } from '../../src/state/puzzleSupply.ts'
import {
  CancelledError,
  WorkerClient,
  type WorkerRequest,
  type WorkerResponse,
} from '../../src/state/workerClient.ts'

/** 받은 요청을 쌓아 두고 시험이 원할 때 응답하는 Worker. 끝낸 뒤에 온 응답은 실제처럼 전달되지 않는다. */
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((event: { data: WorkerResponse }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  requests: WorkerRequest[] = []
  terminated = false

  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(request: WorkerRequest): void {
    this.requests.push(request)
  }
  terminate(): void {
    this.terminated = true
  }
  get seed(): string {
    return this.requests.at(-1)!.args[0] as string
  }
  reply(value: Generated): void {
    const { id } = this.requests.at(-1)!
    if (!this.terminated) this.onmessage?.({ data: { id, ok: true, value } })
  }
  fail(error: string): void {
    this.onmessage?.({ data: { id: this.requests.at(-1)!.id, ok: false, error } })
  }
}

const puzzleOf = (seed: string): Puzzle => {
  const parts = seed.split(':')
  const difficulty = parts[seed.includes(':daily:') ? 5 : 3] as Difficulty
  return { id: seed, version: 'v1', seed, difficulty, givens: '0'.repeat(81), knots: 1 }
}
const made = (seed: string): Generated => ({ puzzle: puzzleOf(seed), boards: 1 })
const NONE: Generated = { puzzle: null, boards: 1000 }
const bundledVariants = (kind: string, difficulty: Difficulty): Puzzle[] =>
  VARIANT_PUZZLES.filter(one => one.variant!.kind === kind && one.difficulty === difficulty)
const isBundled = (puzzle: Puzzle, difficulty: Difficulty): void => {
  expect(puzzle.version).toBe('bundle1')
  expect(puzzle.difficulty).toBe(difficulty)
}
/** 기다리는 동안 처리되지 않은 거부로 보이지 않게 결과를 미리 붙잡는다 */
const outcome = <T>(promise: Promise<T>): Promise<T | Error> =>
  promise.catch((error: Error) => error)
const tick = () => new Promise(resolve => setTimeout(resolve))

let reserve: Map<Difficulty, Puzzle>
let dailies: Map<string, Puzzle>
let played: string[]
let hidden: boolean
let nonce: number
let repository: SupplyDeps['repository']
let supply: PuzzleSupply
/** 지금 살아 있는 Worker */
const worker = (): FakeWorker => FakeWorker.all.at(-1)!

beforeEach(() => {
  FakeWorker.all = []
  reserve = new Map()
  dailies = new Map()
  played = []
  hidden = false
  nonce = 0
  repository = {
    takeReservedPuzzle: async level => {
      const puzzle = reserve.get(level) ?? null
      reserve.delete(level)
      return puzzle
    },
    peekReservedPuzzle: async level => reserve.get(level) ?? null,
    putReservedPuzzle: async puzzle => void reserve.set(puzzle.difficulty, puzzle),
    getDailyPuzzle: async seed => dailies.get(seed) ?? null,
    putDailyPuzzle: async (seed, puzzle) => void dailies.set(seed, puzzle),
    listPlayedPuzzles: async () => played,
  }
  const client = new WorkerClient(() => new FakeWorker() as unknown as Worker)
  supply = new PuzzleSupply({
    repository,
    generate: seed => client.call<Generated>('generate', seed),
    stop: () => client.terminate(),
    newNonce: () => `n${++nonce}`,
    isHidden: () => hidden,
  })
})

describe('예비 문제', () => {
  it('뒤에서 만들어 두고, 미리 볼 수 있고, 다음 판에 그대로 나온다', async () => {
    expect(await supply.peek('hard')).toBeNull()
    const ready = supply.prepare('hard')
    await tick()
    expect(worker().seed).toBe('v1:free:classic:hard:n1')
    worker().reply(made(worker().seed))
    await ready

    const seen = await supply.peek('hard')
    expect(seen?.id).toBe('v1:free:classic:hard:n1')
    expect(await supply.next('hard')).toEqual(seen)
    expect(reserve.size).toBe(0)
    expect(worker().requests).toHaveLength(1)
  })

  it('이미 있거나 만드는 중이면 겹쳐 만들지 않는다', async () => {
    const first = supply.prepare('easy')
    const second = supply.prepare('easy')
    await tick()
    expect(FakeWorker.all).toHaveLength(1)
    expect(worker().requests).toHaveLength(1)
    worker().reply(made(worker().seed))
    await Promise.all([first, second])
    await supply.prepare('easy')
    expect(worker().requests).toHaveLength(1)
  })

  it('앱이 보이지 않으면 만들지 않는다', async () => {
    hidden = true
    await supply.prepare('easy')
    expect(FakeWorker.all).toHaveLength(0)
    hidden = false
    void supply.prepare('easy')
    await tick()
    expect(worker().seed).toBe('v1:free:classic:easy:n1')
  })

  it('여러 난이도와 오늘의 도전을 하나씩 차례로 만든다', async () => {
    const all = Promise.all([
      supply.prepareDaily('2026-12-23', 'standard'),
      supply.prepare('easy'),
      supply.prepare('master'),
    ])
    const seeds: string[] = []
    for (let i = 0; i < 3; i++) {
      await tick()
      expect(worker().requests).toHaveLength(i + 1)
      seeds.push(worker().seed)
      worker().reply(made(worker().seed))
    }
    await all
    expect(seeds).toEqual([
      'v1:daily:classic:2026-12-23:standard:hard',
      'v1:free:classic:easy:n1',
      'v1:free:classic:master:n2',
    ])
    expect(FakeWorker.all).toHaveLength(1)
    expect([...reserve.keys()]).toEqual(['easy', 'master'])
    expect([...dailies.keys()]).toEqual([seeds[0]])
  })

  it('미리 만들다 실패하면 조용히 끝내고, 다음 요청은 정상이다', async () => {
    const failed = supply.prepare('easy')
    await tick()
    worker().fail('오류')
    await failed
    const empty = supply.prepareDaily('2026-12-23', 'standard')
    await tick()
    worker().reply(NONE)
    await empty
    // 대체 문제로 정하는 것은 판을 열 때다.
    expect(reserve.size + dailies.size).toBe(0)
  })

  it('화면의 요청이 오면 만들던 것을 멈췄다가, 끝나면 다시 만든다', async () => {
    const ready = supply.prepare('master')
    await tick()
    const before = worker()
    const game = supply.next('easy')
    await tick()
    expect(before.terminated).toBe(true)
    expect(worker().seed).toMatch(/:easy:/)
    worker().reply(made(worker().seed))
    expect((await game).difficulty).toBe('easy')
    await tick()
    expect(worker().seed).toMatch(/:master:/)
    worker().reply(made(worker().seed))
    await ready
    expect(reserve.has('master')).toBe(true)
  })

  it('저장소를 읽는 사이에 화면의 요청이 먼저 생성을 시작했으면 끼어들지 않는다', async () => {
    let answer!: (puzzle: null) => void
    repository.peekReservedPuzzle = () => new Promise(resolve => (answer = resolve))
    const ready = supply.prepare('master')
    const game = supply.next('easy')
    await tick()
    const busy = worker()
    answer(null)
    await tick()
    expect(busy.terminated).toBe(false)
    expect(FakeWorker.all).toHaveLength(1)

    repository.peekReservedPuzzle = async () => null
    busy.reply(made(busy.seed))
    expect((await game).difficulty).toBe('easy')
    await tick()
    worker().reply(made(worker().seed))
    await ready
    expect(reserve.has('master')).toBe(true)
  })

  it('예비 문제가 나오는 동안에는 다른 난이도를 만들던 일을 멈추지 않는다', async () => {
    reserve.set('easy', puzzleOf('v1:free:classic:easy:r1'))
    const ready = supply.prepare('master')
    await tick()
    expect((await supply.next('easy')).id).toBe('v1:free:classic:easy:r1')
    expect(worker().terminated).toBe(false)
    worker().reply(made(worker().seed))
    await ready
    expect(FakeWorker.all).toHaveLength(1)
  })
})

describe('TC-UNIT-14 자유 게임의 출제', () => {
  it.each(['easy', 'medium', 'hard', 'expert', 'master'] as const)(
    '%s: 예비 문제가 없고 생성이 한도에 닿으면 같은 등급의 내장 문제를 준다',
    async level => {
      const game = supply.next(level)
      await tick()
      worker().reply(NONE)
      isBundled(await game, level)
    },
  )

  it('Worker가 오류를 내거나 죽어도 같은 등급의 내장 문제를 주고, 다음 요청은 정상이다', async () => {
    const errored = supply.next('hard')
    await tick()
    worker().fail('범위 밖')
    isBundled(await errored, 'hard')

    const crashed = supply.next('expert')
    await tick()
    worker().onerror!({ message: '불러오지 못했습니다' })
    isBundled(await crashed, 'expert')

    const next = supply.next('hard')
    await tick()
    worker().reply(made(worker().seed))
    expect((await next).version).toBe('v1')
  })

  it('저장소를 읽지 못해도 문제를 준다', async () => {
    repository.takeReservedPuzzle = () => Promise.reject(new Error('저장소 오류'))
    repository.listPlayedPuzzles = () => Promise.reject(new Error('저장소 오류'))
    const game = supply.next('medium')
    await tick()
    worker().reply(NONE)
    isBundled(await game, 'medium')
  })

  it('내장 문제는 풀지 않은 것부터 준다', async () => {
    played = ['b1:easy:01', 'b1:easy:02']
    const game = supply.next('easy')
    await tick()
    worker().reply(NONE)
    expect((await game).id).toBe('b1:easy:03')
  })

  it('다른 문제를 요청하면 이전 요청은 취소로 끝나고 Worker를 새로 시작한다', async () => {
    const first = outcome(supply.next('master'))
    await tick()
    const old = worker()
    const second = supply.next('easy')
    expect(await first).toBeInstanceOf(CancelledError)
    await tick()
    expect(old.terminated).toBe(true)
    expect(worker()).not.toBe(old)

    // 끝낸 Worker가 늦게 보낸 응답은 아무 데도 쓰이지 않는다.
    old.onmessage!({ data: { id: old.requests[0]!.id, ok: true, value: made(old.seed) } })
    worker().reply(made(worker().seed))
    expect((await second).id).toBe('v1:free:classic:easy:n2')
    expect(reserve.size).toBe(0)
  })

  it('연달아 요청하면 마지막 것만 만든다', async () => {
    const results = (['easy', 'medium', 'hard', 'expert'] as const).map(level =>
      outcome(supply.next(level)),
    )
    await tick()
    expect(FakeWorker.all).toHaveLength(1)
    worker().reply(made(worker().seed))
    const [last, ...rest] = (await Promise.all(results)).reverse()
    expect(last).toMatchObject({ difficulty: 'expert' })
    for (const one of rest) expect(one).toBeInstanceOf(CancelledError)
  })

  it('시작을 두 번 눌러도 미리 보여 준 예비 문제가 나온다', async () => {
    const seen = puzzleOf('v1:free:classic:hard:r1')
    reserve.set('hard', seen)
    const first = outcome(supply.next('hard'))
    await Promise.resolve()
    const second = supply.next('hard')
    expect(await first).toBeInstanceOf(CancelledError)
    expect(await second).toEqual(seen)
    expect(FakeWorker.all).toHaveLength(0)
  })

  it('화면이 취소하면 취소로 끝나고, 다음 요청은 정상이다', async () => {
    const first = outcome(supply.next('hard'))
    await tick()
    supply.cancel()
    expect(await first).toBeInstanceOf(CancelledError)
    const second = supply.next('hard')
    await tick()
    worker().reply(made(worker().seed))
    expect((await second).id).toBe('v1:free:classic:hard:n2')
  })
})

describe('준비된 문제로 바꾸기', () => {
  it('내장 문제를 고르면 생성을 끝내고 기다리던 요청이 내장 문제로 끝난다', async () => {
    const game = supply.next('master')
    await tick()
    const old = worker()
    supply.useBundled()
    expect(old.terminated).toBe(true)
    isBundled(await game, 'master')

    const killer = supply.variant('killer', 'expert')
    await tick()
    supply.useBundled()
    expect(bundledVariants('killer', 'expert')).toContainEqual(await killer)
  })

  it('날짜로 정해진 오늘의 도전은 바꾸지 않는다', async () => {
    const game = supply.daily('2026-12-23', 'standard')
    await tick()
    supply.useBundled()
    expect(worker().terminated).toBe(false)
    worker().reply(made(worker().seed))
    expect((await game).id).toBe(dailySeed('2026-12-23', 'standard'))
  })
})

describe('변형', () => {
  it('종류와 난이도로 만들고, 실패하면 같은 종류와 난이도의 내장 문제를 준다', async () => {
    const game = supply.variant('killer', 'expert')
    await tick()
    expect(worker().seed).toBe('v1:free:killer:expert:n1')
    worker().reply(made(worker().seed))
    expect((await game).id).toBe('v1:free:killer:expert:n1')

    const failed = supply.variant('diagonal', 'hard')
    await tick()
    worker().reply(NONE)
    expect(bundledVariants('diagonal', 'hard')).toContainEqual(await failed)
  })
})

describe('오늘의 도전', () => {
  const DATE = '2026-12-23'
  const SEED = dailySeed(DATE, 'standard')

  it('저장된 문제가 있으면 만들지 않고, 자유 게임의 예비 문제는 쓰지 않는다', async () => {
    reserve.set('hard', puzzleOf('v1:free:classic:hard:r1'))
    const first = supply.daily(DATE, 'standard')
    await tick()
    expect(worker().seed).toBe(SEED)
    worker().reply(made(SEED))
    expect((await first).id).toBe(SEED)
    expect(await supply.daily(DATE, 'standard')).toEqual(await first)
    expect(worker().requests).toHaveLength(1)
    expect(reserve.size).toBe(1)
  })

  it('대체 문제를 썼어도 같은 날짜와 트랙은 언제나 같은 문제다', async () => {
    const first = supply.daily(DATE, 'standard')
    await tick()
    worker().reply(NONE)
    const puzzle = await first
    expect(puzzle).toEqual(dailyFallback(DATE, 'standard'))
    expect(await supply.daily(DATE, 'standard')).toEqual(puzzle)
    // 저장한 것이 사라져도 같은 문제를 고른다.
    dailies.clear()
    const again = supply.daily(DATE, 'standard')
    await tick()
    worker().fail('오류')
    expect(await again).toEqual(puzzle)
  })

  it('취소한 요청은 대체 문제를 저장하지 않는다', async () => {
    const first = outcome(supply.daily(DATE, 'standard'))
    await tick()
    const second = supply.daily(DATE, 'easy')
    expect(await first).toBeInstanceOf(CancelledError)
    await tick()
    worker().reply(made(worker().seed))
    await second
    expect([...dailies.keys()]).toEqual([dailySeed(DATE, 'easy')])
  })

  it('저장하지 못해도 문제는 준다', async () => {
    repository.putDailyPuzzle = () => Promise.reject(new Error('저장소 오류'))
    const game = supply.daily(DATE, 'standard')
    await tick()
    worker().reply(made(worker().seed))
    expect((await game).id).toBe(SEED)
  })
})

describe('도전 대체 목록', () => {
  const start = Date.UTC(2026, 0, 1)
  const days = Array.from({ length: 800 }, (_, i) =>
    new Date(start + i * 86_400_000).toISOString().slice(0, 10),
  )
  const used = new Map(
    days
      .flatMap(date => (['standard', 'easy'] as Track[]).map(track => dailyFallback(date, track)))
      .concat(
        Array.from({ length: 240 }, (_, i) =>
          dailyFallback(new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 10), 'month'),
        ),
      )
      .map(puzzle => [puzzle.id, puzzle]),
  )

  it('날짜마다 그날의 난이도로 고르고, 목록 60개를 모두 쓴다', () => {
    for (const date of days) {
      for (const track of ['standard', 'easy'] as const) {
        const { difficulty } = dailyFallback(date, track)
        expect(dailySeed(date, track).endsWith(`:${difficulty}`)).toBe(true)
      }
    }
    expect(used.size).toBe(60)
    // 배포한 뒤에는 바뀌면 안 되는 선택
    expect(dailyFallback('2026-12-23', 'standard').id).toBe('v1:free:classic:hard:daily11')
    expect(dailyFallback('2026-12-23', 'easy').id).toBe('v1:free:classic:easy:daily09')
    expect(dailyFallback('2026-12-26', 'standard').id).toBe('v1:free:classic:expert:daily04')
    expect(dailyFallback('2026-12-28', 'standard').id).toBe('v1:free:classic:medium:daily07')
  })

  it('주간은 전문가, 월간은 마스터이고 기간 안에서는 같은 문제다', () => {
    expect(dailyFallback('2026-12-20', 'week').difficulty).toBe('expert')
    expect(dailyFallback('2026-12-26', 'week')).toEqual(dailyFallback('2026-12-20', 'week'))
    expect(dailyFallback('2026-12-01', 'month').difficulty).toBe('master')
    expect(dailyFallback('2026-12-31', 'month')).toEqual(dailyFallback('2026-12-01', 'month'))
  })

  it('모두 유일해이고 등급 조건과 옹이 수가 맞다', () => {
    for (const puzzle of used.values()) {
      const givens = parseGrid(puzzle.givens)!
      const logical = solveLogically(givens)
      expect(solveExact(givens).status, puzzle.id).toBe('unique')
      if (logical.status !== 'solved') throw new Error(puzzle.id)
      const { tier, clues, advanced } = GRADE_RULES[puzzle.difficulty]
      const count = givens.filter(Boolean).length
      const hard = advancedSteps(logical.rating!)
      expect(logical.rating!.maxTier, puzzle.id).toBe(tier)
      expect(logical.rating!.knots, puzzle.id).toBe(puzzle.knots)
      expect(count >= clues[0] && count <= clues[1], puzzle.id).toBe(true)
      expect(hard >= advanced[0] && hard <= advanced[1], puzzle.id).toBe(true)
    }
  })

  it('적힌 시드로 만든 문제와 같다', { timeout: 30_000 }, () => {
    for (const level of ['easy', 'medium', 'hard', 'expert', 'master']) {
      const puzzle = used.get(`v1:free:classic:${level}:daily07`)!
      expect(generateFromSeed(puzzle.seed!).puzzle).toEqual(puzzle)
    }
  })
})

describe('공유 코드', () => {
  it('내장 문제 번호와 시드를 문제로 바꾼다', async () => {
    const bundled = PUZZLES.find(({ id }) => id === 'b1:hard:03')
    expect(await supply.fromSeed(' b1:hard:03 ')).toEqual({ status: 'ok', puzzle: bundled })
    const diagonal = await supply.fromSeed('b1:diagonal:easy:01')
    expect(diagonal).toEqual({ status: 'ok', puzzle: bundledVariants('diagonal', 'easy')[0] })

    const free = supply.fromSeed('v1:free:classic:hard:abc')
    await tick()
    expect(worker().seed).toBe('v1:free:classic:hard:abc')
    worker().reply(made(worker().seed))
    expect(await free).toMatchObject({ status: 'ok', puzzle: { id: 'v1:free:classic:hard:abc' } })
  })

  it('오늘의 도전 코드는 오늘의 도전과 같은 문제다', async () => {
    const seed = dailySeed('2026-12-23', 'standard')
    const shared = supply.fromSeed(seed)
    await tick()
    worker().reply(NONE)
    expect(await shared).toEqual({ status: 'ok', puzzle: dailyFallback('2026-12-23', 'standard') })
  })

  it('지원하지 않는 버전과 잘못된 코드를 구별한다', async () => {
    expect(await supply.fromSeed('v2:free:classic:hard:abc')).toEqual({
      status: 'unsupported',
      version: 'v2',
    })
    expect(await supply.fromSeed('b2:hard:03')).toEqual({ status: 'unsupported', version: 'b2' })
    for (const text of ['', 'b1:hard:99', 'b1:', 'v1:free:classic:hard', '안녕하세요']) {
      expect(await supply.fromSeed(text), text).toEqual({ status: 'invalid' })
    }
    expect(FakeWorker.all).toHaveLength(0)
  })

  it('문제가 나오지 않는 시드는 잘못된 코드이고, 생성 오류는 다른 문제로 바꾸지 않는다', async () => {
    const none = supply.fromSeed('v1:free:classic:hard:abc')
    await tick()
    worker().reply(NONE)
    expect(await none).toEqual({ status: 'invalid' })
    const broken = outcome(supply.fromSeed('v1:free:classic:hard:abc'))
    await tick()
    worker().fail('오류')
    const error = await broken
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(CancelledError)
  })
})
