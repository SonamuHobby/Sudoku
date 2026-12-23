import { ConflictError, type ISudokuRepository } from '../storage/repository.ts'
import type { GameResult, NewGame, SessionChange } from '../storage/types.ts'

export type SaveStatus = 'saved' | 'saving' | 'failed' | 'conflict'

type Task =
  | { kind: 'start'; game: NewGame; replaceId?: string }
  | { kind: 'turn'; change: SessionChange }
  | { kind: 'finish'; change: SessionChange; result: GameResult }

const RETRY_MS = [2_000, 5_000, 10_000, 30_000]

/**
 * 저장 요청을 하나씩 순서대로 처리한다. 실패한 요청은 버리지 않고 같은 내용으로 다시 시도한다.
 * 기다리는 동안 쌓인 입력은 한 번의 쓰기로 합친다.
 */
export class SaveQueue {
  private tasks: Task[] = []
  private running = false
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private waiters: ((status: 'saved' | 'failed' | 'conflict') => void)[] = []
  status: SaveStatus = 'saved'

  constructor(
    private readonly repository: ISudokuRepository,
    private readonly onStatus: (status: SaveStatus) => void,
  ) {}

  push(task: Task): void {
    if (this.status === 'conflict') return
    const last = this.tasks.at(-1)
    // 처리 중이거나 실패해서 재전송할 맨 앞 요청은 내용이 달라지면 안 되므로 합치지 않는다.
    const mergeable = this.tasks.length > 1 && last?.kind === 'turn' && task.kind === 'turn'
    if (mergeable) {
      last.change = {
        ...task.change,
        expectedRevision: last.change.expectedRevision,
        events: [...last.change.events, ...task.change.events],
      }
    } else {
      this.tasks.push(task)
    }
    void this.drain()
  }

  /** 쌓인 저장이 끝나거나 실패할 때까지 기다린다. */
  settle(): Promise<'saved' | 'failed' | 'conflict'> {
    if (this.status !== 'saving') return Promise.resolve(this.status)
    return new Promise(resolve => this.waiters.push(resolve))
  }

  retry(): void {
    if (this.status !== 'failed') return
    clearTimeout(this.timer)
    this.setStatus('saving')
    void this.drain()
  }

  private async drain(): Promise<void> {
    if (this.running || this.status === 'failed' || this.status === 'conflict') return
    this.running = true
    this.setStatus('saving')
    while (this.tasks.length) {
      try {
        await this.perform(this.tasks[0]!)
      } catch (error) {
        this.running = false
        if (error instanceof ConflictError) {
          this.tasks = []
          this.finishWith('conflict')
        } else {
          const delay = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]
          this.timer = setTimeout(() => this.retry(), delay)
          this.finishWith('failed')
        }
        return
      }
      this.failures = 0
      this.tasks.shift()
    }
    this.running = false
    this.finishWith('saved')
  }

  private perform(task: Task): Promise<void> {
    if (task.kind === 'start') return this.repository.startGame(task.game, task.replaceId)
    if (task.kind === 'turn') return this.repository.saveTurn(task.change)
    return this.repository.finishGame(task.change, task.result)
  }

  private finishWith(status: 'saved' | 'failed' | 'conflict'): void {
    this.setStatus(status)
    for (const resolve of this.waiters.splice(0)) resolve(status)
  }

  private setStatus(status: SaveStatus): void {
    if (this.status === status) return
    this.status = status
    this.onStatus(status)
  }
}
