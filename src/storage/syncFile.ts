import { t } from '../i18n/index.ts'
import { BackupError, checkBackup, type Contents, MAX_BYTES } from './backup.ts'
import type { SudokuBackupBundleV1 } from './types.ts'

/** 구글 드라이브에 두는 파일. 백업과 같은 내용을 gzip으로 줄인 것이다. */

const through = (bytes: BlobPart, stream: CompressionStream | DecompressionStream) =>
  new Blob([bytes]).stream().pipeThrough(stream)

export const packFile = (bundle: SudokuBackupBundleV1): Promise<ArrayBuffer> =>
  new Response(through(JSON.stringify(bundle), new CompressionStream('gzip'))).arrayBuffer()

export type Opened =
  /** at은 이 파일을 쓴 시각 */
  | { status: 'ok'; contents: Contents; at: string }
  /** 더 새로운 버전의 앱이 썼다. 덮어쓰면 안 된다 */
  | { status: 'newer' }
  | { status: 'damaged' }

/** 앱 밖에서 온 것이므로 백업을 가져올 때와 똑같이 모두 검사한다. */
export async function openFile(bytes: ArrayBuffer, limit = MAX_BYTES): Promise<Opened> {
  try {
    const bundle: unknown = JSON.parse(await textOf(bytes, limit))
    const version = (bundle as { schemaVersion?: unknown } | null)?.schemaVersion
    if (typeof version === 'number' && version > 1) return { status: 'newer' }
    const contents = checkBackup(bundle)
    return { status: 'ok', contents, at: (bundle as SudokuBackupBundleV1).exportedAt }
  } catch {
    return { status: 'damaged' }
  }
}

/** 작은 파일이 풀면서 끝없이 커지는 것을 막으며 읽는다. */
async function textOf(bytes: ArrayBuffer, limit: number): Promise<string> {
  const reader = through(bytes, new DecompressionStream('gzip')).getReader()
  const decoder = new TextDecoder()
  let [text, size] = ['', 0]
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw new BackupError(t('backup.error.syncFileTooBig'))
    }
    text += decoder.decode(value, { stream: true })
  }
}
