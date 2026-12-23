import type { WorkerRequest, WorkerResponse } from '../state/workerClient.ts'

/** Worker 안에서 요청을 받아 api의 함수를 부르고 결과를 돌려보낸다. */
export function serveWorker(api: Record<string, (...args: never[]) => unknown>): void {
  self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
    let response: WorkerResponse
    try {
      const value = await (api[data.method] as (...args: unknown[]) => unknown)(...data.args)
      response = { id: data.id, ok: true, value }
    } catch (error) {
      response = { id: data.id, ok: false, error: String(error) }
    }
    self.postMessage(response)
  }
}
