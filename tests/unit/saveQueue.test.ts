import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SaveQueue, type SaveStatus } from '../../src/state/saveQueue.ts'
import { ConflictError, MemoryRepository } from '../../src/storage/repository.ts'
import type { GameResult, NewGame, SessionChange } from '../../src/storage/types.ts'
import { newGame, RESULT, turn } from '../contract/repositoryContract.ts'

/** 요청한 내용을 적어 두고, 시키는 만큼 실패하거나 풀어 줄 때까지 기다린다. */
class SlowRepository extends MemoryRepository {
  sent: { kind: string; change?: SessionChange }[] = []
  failures = 0
  gate: Promise<void> = Promise.resolve()

  private async attempt(kind: string, change?: SessionChange): Promise<void> {
    this.sent.push(structuredClone({ kind, change }))
    await this.gate
    if (this.failures > 0) {
      this.failures--
      throw new DOMException('저장 공간이 부족합니다', 'QuotaExceededError')
    }
  }
  override async startGame(game: NewGame, replaceId?: string): Promise<void> {
    await this.attempt('start')
    await super.startGame(game, replaceId)
  }
  override async saveTurn(change: SessionChange): Promise<void> {
    await this.attempt('turn', change)
    await super.saveTurn(change)
  }
  override async finishGame(change: SessionChange, end: 'abandoned' | GameResult): Promise<void> {
    await this.attempt('finish', change)
    await super.finishGame(change, end)
  }
}

let repository: SlowRepository
let statuses: SaveStatus[]
let queue: SaveQueue

beforeEach(() => {
  vi.useFakeTimers()
  repository = new SlowRepository()
  statuses = []
  queue = new SaveQueue(repository, status => statuses.push(status))
})
afterEach(() => vi.useRealTimers())

const pushTurn = (from: number): void => queue.push({ kind: 'turn', change: turn('a', from) })
/** 요청을 멈춰 두고, 돌려준 함수를 부르면 이어 간다. */
const hold = (): (() => void) => {
  let release = (): void => {}
  repository.gate = new Promise(resolve => (release = resolve))
  return () => {
    repository.gate = Promise.resolve()
    release()
  }
}

describe('저장 큐', () => {
  it('넣은 순서대로 저장하고 끝나면 saved가 된다', async () => {
    queue.push({ kind: 'start', game: newGame('a') })
    pushTurn(0)
    expect(queue.status).toBe('saving')
    expect(await queue.settle()).toBe('saved')
    expect(repository.sent.map(task => task.kind)).toEqual(['start', 'turn'])
    expect(statuses).toEqual(['saving', 'saved'])
    expect(await queue.settle()).toBe('saved')
  })

  it('저장하는 동안 쌓인 입력은 한 번의 쓰기로 합치고, 보내는 중인 요청은 바꾸지 않는다', async () => {
    await repository.startGame(newGame('a'))
    repository.sent = []
    const release = hold()
    for (let i = 0; i < 5; i++) pushTurn(i)
    release()
    expect(await queue.settle()).toBe('saved')
    expect(
      repository.sent.map(({ change }) => [change!.expectedRevision, change!.revision, change!.events.length]),
    ).toEqual([
      [0, 1, 1],
      [1, 5, 4],
    ])
    const session = await repository.loadSession('a')
    expect(session!.events.map(event => event.seq)).toEqual([1, 2, 3, 4, 5])
    expect(session!.game.snapshot).toEqual(turn('a', 4).snapshot)
  })

  it('실패하면 요청을 보존해 같은 내용으로 다시 보내고, 그동안의 입력도 이어서 저장한다', async () => {
    queue.push({ kind: 'start', game: newGame('a') })
    await queue.settle()
    repository.sent = []
    repository.failures = 1
    pushTurn(0)
    expect(await queue.settle()).toBe('failed')
    pushTurn(1)
    pushTurn(2)
    expect(await queue.settle()).toBe('failed')
    expect(repository.sent).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1_999)
    expect(repository.sent).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(queue.status).toBe('saved')
    expect(repository.sent).toHaveLength(3)
    expect(repository.sent[1]).toEqual(repository.sent[0])
    expect(repository.sent[2]!.change).toMatchObject({ expectedRevision: 1, revision: 3 })
    expect((await repository.loadSession('a'))!.events).toHaveLength(3)
  })

  it('계속 실패하면 간격을 늘리고, 한 번 성공하면 처음 간격으로 돌아간다', async () => {
    await repository.startGame(newGame('a'))
    repository.sent = []
    repository.failures = 3
    pushTurn(0)
    await queue.settle()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(repository.sent).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(repository.sent).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(repository.sent).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(queue.status).toBe('saved')

    repository.failures = 1
    pushTurn(1)
    expect(await queue.settle()).toBe('failed')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(queue.status).toBe('saved')
  })

  it('직접 다시 시도하면 바로 보내고, 예약된 재시도로 두 번 보내지 않는다', async () => {
    await repository.startGame(newGame('a'))
    repository.sent = []
    repository.failures = 1
    pushTurn(0)
    await queue.settle()
    queue.retry()
    queue.retry()
    expect(await queue.settle()).toBe('saved')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(repository.sent).toHaveLength(2)
  })

  it('충돌하면 멈추고, 이후 입력을 보내지 않으며 저장된 내용을 덮어쓰지 않는다', async () => {
    await repository.startGame(newGame('a'))
    await repository.saveTurn(turn('a', 0, { updatedAt: '다른 창' }))
    repository.sent = []
    pushTurn(0)
    pushTurn(1)
    expect(await queue.settle()).toBe('conflict')
    pushTurn(2)
    queue.retry()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(repository.sent).toHaveLength(1)
    expect(statuses).toEqual(['saving', 'conflict'])
    expect((await repository.loadSession('a'))!.game.updatedAt).toBe('다른 창')
  })

  it('완주 저장이 실패해도 재시도한 뒤 한 번만 반영된다', async () => {
    queue.push({ kind: 'start', game: newGame('a') })
    repository.failures = 2
    queue.push({ kind: 'finish', change: turn('a', 0), result: RESULT })
    expect(await queue.settle()).toBe('failed')
    await vi.advanceTimersByTimeAsync(7_000)
    expect(queue.status).toBe('saved')
    expect(await repository.getRings({ from: '0000', to: '9999' })).toHaveLength(1)
  })

  it('ConflictError만 충돌로 본다', () => {
    expect(new ConflictError('x')).toBeInstanceOf(Error)
    expect(new ConflictError('x').name).toBe('ConflictError')
  })
})
