import { type Language, language } from '../i18n/index.ts'

/** Worker와 주고받는 봉투. 요청 번호로 응답을 짝짓는다. */
export type WorkerRequest = {
  id: number
  method: string
  args: unknown[]
  /** Worker는 localStorage를 읽지 못하므로 화면의 언어를 알려 준다 */
  language: Language
}
export type WorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string }

/** 요청을 취소하거나 Worker를 끝냈다. 실패로 세지 않는다. */
export class CancelledError extends Error {
  override name = 'CancelledError'
}

/**
 * Worker 하나의 수명을 맡는다. 처음 부를 때 만들고, 끝내면 기다리던 요청을 모두 취소로 마친다.
 * 끝낸 뒤 다시 부르면 새 Worker로 시작한다.
 */
export class WorkerClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()

  constructor(private readonly create: () => Worker) {}

  call<T>(method: string, ...args: unknown[]): Promise<T> {
    const worker = (this.worker ??= this.start())
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
      worker.postMessage({ id, method, args, language: language() } satisfies WorkerRequest)
    })
  }

  terminate(reason: Error = new CancelledError('작업을 취소했습니다')): void {
    this.worker?.terminate()
    this.worker = null
    const waiting = [...this.pending.values()]
    this.pending.clear()
    for (const { reject } of waiting) reject(reason)
  }

  private start(): Worker {
    const worker = this.create()
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const entry = this.pending.get(data.id)
      if (!entry) return
      this.pending.delete(data.id)
      if (data.ok) entry.resolve(data.value)
      else entry.reject(new Error(data.error))
    }
    worker.onerror = event => this.terminate(new Error(event.message || 'Worker 오류'))
    return worker
  }
}
