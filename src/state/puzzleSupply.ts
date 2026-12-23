import { dailyFallback } from '../data/dailyFallback.ts'
import { pickPuzzle, PUZZLES } from '../data/puzzles.ts'
import { VARIANT_PUZZLES } from '../data/variants.ts'
import type { Generated } from '../engine/generator.ts'
import { createRandom } from '../engine/prng.ts'
import { dailySeed, freeSeed, parseSeed, type PuzzleKind, type Track } from '../engine/seed.ts'
import type { Difficulty, Puzzle } from '../engine/types.ts'
import type { ISudokuRepository } from '../storage/repository.ts'
import { CancelledError } from './workerClient.ts'

export interface SupplyDeps {
  repository: Pick<
    ISudokuRepository,
    | 'takeReservedPuzzle'
    | 'peekReservedPuzzle'
    | 'putReservedPuzzle'
    | 'getDailyPuzzle'
    | 'putDailyPuzzle'
    | 'listPlayedPuzzles'
  >
  generate(seed: string): Promise<Generated>
  /** 하던 생성을 끝낸다. 기다리던 generate는 CancelledError로 마쳐야 한다 */
  stop(): void
  /** 자유 게임 시드의 마지막 부분. 영문 소문자와 숫자 16자까지 */
  newNonce(): string
  /** 앱이 보이지 않으면 예비 문제를 만들지 않는다 */
  isHidden(): boolean
}

/** 화면이 기다리는 요청 */
interface Job {
  state: 'waiting' | 'cancelled' | 'bundled'
  /** 같은 난이도의 내장 문제로 바꿀 수 있다 */
  replaceable?: boolean
}

/** 뒤에서 미리 만들어 둘 문제 */
interface Chore {
  run: () => Promise<void>
  promise: Promise<void>
  done: () => void
}

export type SharedPuzzle =
  | { status: 'ok'; puzzle: Puzzle }
  /** 형식은 맞지만 이 앱이 만들 수 없는 버전 */
  | { status: 'unsupported'; version: string }
  | { status: 'invalid' }

const check = (job: Job): void => {
  if (job.state === 'cancelled') throw new CancelledError('다른 문제를 요청했습니다')
}

/**
 * 문제를 마련한다. 생성 Worker가 하나라서 화면의 요청이 언제나 먼저이고,
 * 미리 만들던 문제는 멈췄다가 화면의 요청이 끝나면 처음부터 다시 만든다.
 */
export class PuzzleSupply {
  private job: Job | null = null
  /** 앞 요청이 정리를 마칠 때까지 기다리는 데 쓴다 */
  private last: Promise<unknown> = Promise.resolve()
  private chores = new Map<string, Chore>()
  private working = false
  /** 지금 생성 Worker를 쓰는 쪽 */
  private owner: Job | 'chore' | null = null

  constructor(private readonly deps: SupplyDeps) {}

  /** 다음에 나올 문제. 아직 준비되지 않았으면 null */
  peek(difficulty: Difficulty): Promise<Puzzle | null> {
    return this.deps.repository.peekReservedPuzzle(difficulty)
  }

  /** 예비 문제가 없으면 뒤에서 만들어 둔다. 끝나면(만들지 못했어도) 이행된다. */
  prepare(difficulty: Difficulty): Promise<void> {
    const { repository, newNonce } = this.deps
    return this.schedule(`reserve:${difficulty}`, async () => {
      if (await repository.peekReservedPuzzle(difficulty)) return
      const { puzzle } = await this.generate('chore', freeSeed('classic', difficulty, newNonce()))
      if (puzzle) await repository.putReservedPuzzle(puzzle)
    })
  }

  /** 도전 문제를 미리 만들어 둔다. 실패하면 여기서는 대체 문제로 정하지 않고 열 때 정한다. */
  prepareDaily(date: string, track: Track): Promise<void> {
    const { repository } = this.deps
    const seed = dailySeed(date, track)
    return this.schedule(seed, async () => {
      if (await repository.getDailyPuzzle(seed)) return
      const { puzzle } = await this.generate('chore', seed)
      if (puzzle) await repository.putDailyPuzzle(seed, puzzle)
    })
  }

  /** 새 판의 문제. 예비 문제, 새로 생성, 같은 난이도의 내장 문제 순으로 찾는다. */
  next(difficulty: Difficulty): Promise<Puzzle> {
    const { repository, newNonce } = this.deps
    return this.request(async job => {
      job.replaceable = true
      const reserved = await repository.takeReservedPuzzle(difficulty).catch(() => null)
      if (reserved && job.state === 'cancelled') await repository.putReservedPuzzle(reserved)
      if (reserved) return reserved
      const made = await this.make(job, freeSeed('classic', difficulty, newNonce()))
      if (made) return made
      return pickPuzzle(difficulty, await repository.listPlayedPuzzles(difficulty).catch(() => []))
    })
  }

  /** 기다리는 중인 next나 variant가 생성을 그만두고 내장 문제로 바로 마치게 한다. */
  useBundled(): void {
    const { job } = this
    if (!job?.replaceable) return
    job.state = 'bundled'
    if (this.owner === job) this.deps.stop()
  }

  /** 화면이 기다리던 요청을 CancelledError로 끝낸다. */
  cancel(): void {
    const { job } = this
    if (!job) return
    job.state = 'cancelled'
    this.job = null
    if (this.owner === job) this.deps.stop()
  }

  /** 같은 기간과 트랙은 언제나 같은 문제다. 자유 게임의 예비 문제는 쓰지 않는다. */
  daily(date: string, track: Track): Promise<Puzzle> {
    return this.request(job => this.findDaily(job, date, track))
  }

  /** 대각선과 킬러의 새 판 */
  variant(kind: Exclude<PuzzleKind, 'classic'>, difficulty: Difficulty): Promise<Puzzle> {
    const seed = freeSeed(kind, difficulty, this.deps.newNonce())
    return this.request(async job => {
      job.replaceable = true
      const made = await this.make(job, seed)
      if (made) return made
      const list = VARIANT_PUZZLES.filter(
        puzzle => puzzle.variant?.kind === kind && puzzle.difficulty === difficulty,
      )
      if (!list.length) throw new Error(`내장 문제가 없습니다: ${kind} ${difficulty}`)
      return list[Math.floor(createRandom(seed)() * list.length)]!
    })
  }

  /** 공유 코드를 문제로 바꾼다. 생성 중 오류가 나면 다른 문제로 바꾸지 않고 거부한다. */
  fromSeed(text: string): Promise<SharedPuzzle> {
    return this.request(async (job): Promise<SharedPuzzle> => {
      const code = text.trim()
      const bundle = /^b(\d+):/.exec(code)
      if (bundle) {
        if (bundle[1] !== '1') return { status: 'unsupported', version: `b${bundle[1]}` }
        const puzzle = [...PUZZLES, ...VARIANT_PUZZLES].find(({ id }) => id === code)
        return puzzle ? { status: 'ok', puzzle } : { status: 'invalid' }
      }
      const parsed = parseSeed(code)
      if (parsed.status !== 'ok') return parsed
      const { seed } = parsed
      if (seed.type === 'daily') {
        return { status: 'ok', puzzle: await this.findDaily(job, seed.date, seed.track) }
      }
      const { puzzle } = await this.generate(job, code)
      // 형식은 맞지만 문제가 나오지 않는 시드. 이런 코드는 앱이 공유하지 않는다.
      return puzzle ? { status: 'ok', puzzle } : { status: 'invalid' }
    })
  }

  private async findDaily(job: Job, date: string, track: Track): Promise<Puzzle> {
    const { repository } = this.deps
    const seed = dailySeed(date, track)
    const saved = await repository.getDailyPuzzle(seed).catch(() => null)
    if (saved) return saved
    const puzzle = (await this.make(job, seed)) ?? dailyFallback(date, track)
    await repository.putDailyPuzzle(seed, puzzle).catch(() => {})
    return puzzle
  }

  /** 이전 요청을 취소하고, 그 요청이 정리를 마치면 시작한다. 늦게 나온 결과는 버린다. */
  private request<T>(work: (job: Job) => Promise<T>): Promise<T> {
    this.cancel()
    const job: Job = { state: 'waiting' }
    this.job = job
    const run = this.last.then(async () => {
      try {
        check(job)
        const value = await work(job)
        check(job)
        return value
      } finally {
        if (this.job === job) this.job = null
        void this.work()
      }
    })
    this.last = run.catch(() => {})
    return run
  }

  /** 화면의 요청이 쓸 문제를 만든다. 만들지 못했거나 내장 문제를 골랐으면 null */
  private async make(job: Job, seed: string): Promise<Puzzle | null> {
    let puzzle: Puzzle | null = null
    if (job.state === 'waiting') {
      try {
        puzzle = (await this.generate(job, seed)).puzzle
      } catch {
        // 취소가 아니면 내장 문제로 대신한다.
      }
    }
    check(job)
    return puzzle
  }

  /** 생성 Worker는 한 번에 하나만 만든다. 화면의 요청은 뒤에서 하던 생성을 끝내고 시작한다. */
  private async generate(owner: Job | 'chore', seed: string): Promise<Generated> {
    if (owner === 'chore' && this.job) throw new CancelledError('화면의 요청이 먼저입니다')
    if (this.owner) this.deps.stop()
    this.owner = owner
    try {
      return await this.deps.generate(seed)
    } finally {
      if (this.owner === owner) this.owner = null
    }
  }

  private schedule(key: string, run: () => Promise<void>): Promise<void> {
    const waiting = this.chores.get(key)
    if (waiting) return waiting.promise
    let done!: () => void
    const promise = new Promise<void>(resolve => (done = resolve))
    this.chores.set(key, { run, promise, done })
    void this.work()
    return promise
  }

  /** 화면의 요청이 없을 때 미리 만들 문제를 하나씩 처리한다. */
  private async work(): Promise<void> {
    if (this.working) return
    this.working = true
    while (!this.job && this.chores.size) {
      const [key, chore] = this.chores.entries().next().value!
      try {
        if (!this.deps.isHidden()) await chore.run()
      } catch (error) {
        // 화면의 요청에 밀려 멈췄으면 남겨 두었다가 다시 한다. 실패는 다음에 판을 열 때 처리된다.
        if (error instanceof CancelledError) continue
      }
      this.chores.delete(key)
      chore.done()
    }
    this.working = false
  }
}
