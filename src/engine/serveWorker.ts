import { loadLanguage } from '../i18n/index.ts'
import type { WorkerRequest, WorkerResponse } from '../state/workerClient.ts'

type Api = Record<string, (...args: never[]) => unknown>

/**
 * Worker 안에서 요청을 받아 api의 함수를 부르고 결과를 돌려보낸다.
 * 문구를 만드는 api는 함수로 넘겨, 화면의 언어를 정한 뒤에 불러오게 한다.
 */
export function serveWorker(api: Api | (() => Promise<Api>)): void {
  let ready: Promise<Api> | undefined
  const prepare = async ({ language }: WorkerRequest): Promise<Api> => {
    if (typeof api !== 'function') return api
    await loadLanguage(language)
    return api()
  }
  self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
    let response: WorkerResponse
    try {
      const methods = await (ready ??= prepare(data))
      const value = await (methods[data.method] as (...args: unknown[]) => unknown)(...data.args)
      response = { id: data.id, ok: true, value }
    } catch (error) {
      response = { id: data.id, ok: false, error: String(error) }
    }
    self.postMessage(response)
  }
}
