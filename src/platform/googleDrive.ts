import { language, t } from '../i18n/index.ts'

/** Windows 앱의 src-tauri/src/sync.rs가 여는 명령. 웹에는 없다. */

export interface LinkInfo {
  /** 로그인한 구글 계정 */
  account: string
}

export interface FileEntry {
  id: string
  /** 내용이 바뀌면 달라지는 값 */
  stamp: string
  /** 이 PC가 쓰는 파일 */
  mine: boolean
}

/**
 * 명령이 실패하면 던지는 말. signedOut은 다시 로그인해야 하고, full은 구글 계정의 공간이 가득 찼고,
 * denied는 로그인하면서 저장 공간을 허용하지 않았다. unregistered는 구글에 등록한 정보 없이 만든 앱이고,
 * apiOff는 등록한 프로젝트에서 드라이브 API를 켜지 않은 앱이다.
 */
export type DriveError =
  | 'notLinked'
  | 'signedOut'
  | 'offline'
  | 'full'
  | 'denied'
  | 'unregistered'
  | 'apiOff'
  | 'failed'

async function call<T>(command: string, args?: Record<string, unknown> | Uint8Array): Promise<T> {
  // 웹에서는 쓰지 않는 코드라 처음부터 싣지 않는다.
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(command, args)
}

/** 로그인을 마친 뒤 브라우저에 나오는 글. src-tauri/src/google.rs가 페이지로 만든다. */
const loginPages = () => {
  const page = (name: 'done' | 'declined' | 'missing') => ({
    title: t(`browser.${name}.title`),
    text: t(`browser.${name}.text`),
  })
  return { lang: language(), done: page('done'), declined: page('declined'), missing: page('missing') }
}

export const googleDrive = {
  linked: () => call<LinkInfo | null>('sync_linked'),
  /** 브라우저를 열고 로그인하기를 기다린다. 그만두면 null. confirm할 때까지는 읽기만 한다 */
  login: () => call<LinkInfo | null>('sync_login', { pages: loginPages() }),
  /** 로그인이 failed로 끝났을 때 구글이 돌려준 답. 없으면 빈 글 */
  refusal: () => call<string>('sync_refusal'),
  confirm: () => call<void>('sync_confirm'),
  cancel: () => call<void>('sync_cancel'),
  unlink: () => call<void>('sync_unlink'),
  list: () => call<FileEntry[]>('sync_list'),
  read: (id: string) => call<ArrayBuffer>('sync_read', { id }),
  /** 이 PC의 파일을 통째로 바꾼다 */
  write: (bytes: ArrayBuffer) => call<FileEntry>('sync_write', new Uint8Array(bytes)),
}
