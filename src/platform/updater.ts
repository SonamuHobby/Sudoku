/** Windows 앱의 src-tauri/src/update.rs가 여는 명령. 웹에는 없다. */

export interface FoundUpdate {
  version: string
  /** 달라진 점. 언어 이름과 글을 짝지은 JSON이다 */
  notes: string
}

/** 명령이 실패하면 던지는 말. busy는 게임이 하나 더 켜져 있어 설치하지 않았다. */
export type UpdateError = 'offline' | 'busy' | 'failed'

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  // 웹에서는 쓰지 않는 코드라 처음부터 싣지 않는다.
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(command, args)
}

export const updater = {
  /** 지금 켜져 있는 버전 */
  version: () => call<string>('update_version'),
  /** 더 새로운 버전. 없으면 null */
  check: () => call<FoundUpdate | null>('update_check'),
  /** 찾은 버전을 내려받는다. 서명이 틀리면 버리고 실패한다 */
  download: () => call<void>('update_download'),
  /**
   * 받아 둔 버전을 설치한다. 앱이 바로 꺼지므로 저장을 모두 마친 뒤에 부르고, 실패했을 때만 돌아온다.
   * restart면 설치한 뒤 다시 켠다.
   */
  install: (restart: boolean) => call<void>('update_install', { restart }),
}
