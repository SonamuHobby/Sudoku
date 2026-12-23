import type { Contents } from './backup.ts'
import { mergeBackups, type MergeWrites, mergeWrites, previewMerge } from './merge.ts'
import type { ISudokuRepository } from './repository.ts'
import { openFile, packFile } from './syncFile.ts'

export interface RecordFile {
  id: string
  bytes: ArrayBuffer
}

export interface FileResult {
  id: string
  /** waiting은 화면에 열어 둔 판에서 나온 뒤에 합친다 */
  result: 'merged' | 'waiting' | 'newer' | 'damaged'
}

export interface MergeReport {
  files: FileResult[]
  /** 내용이 바뀐 판 */
  games: string[]
  /** 판이 아닌 기록까지 하나라도 바뀌었다 */
  changed: boolean
  /** 이 PC에서 풀던 판 가운데 그만둔 판이 된 것의 수 */
  dropped: number
  /** 읽은 파일 가운데 가장 나중에 쓴 것에 적힌 이름. 정하지 않았으면 빈 글 */
  name: string
}

export interface Holdings {
  /** 완주한 판 */
  completed: number
  /** 한 수라도 둔 풀던 판 */
  playing: number
  /** 숲길과 연습까지, 남겨 둘 만한 것이 하나라도 있다 */
  any: boolean
}

export interface LoginPreview {
  /** 로그인하기 전에 이 PC에서 푼 것 */
  here: Holdings
  account: Holdings
  /** 합치면 그만둔 판이 되는 수 */
  dropped: number
}

const holdingsOf = ({ games, events, trail, practice }: Contents): Holdings => {
  const completed = games.filter(({ status }) => status === 'completed').length
  const playing = games.filter(({ id, status }) => status === 'active' && events[id]?.length).length
  return { completed, playing, any: completed + playing + trail.length + practice.length > 0 }
}

/** Worker가 하는 일. 판이 많으면 몇 초 걸리므로 화면과 따로 돌린다. */
export class SyncRecords {
  constructor(private readonly repository: ISudokuRepository) {}

  async pack(): Promise<ArrayBuffer> {
    return packFile(await this.repository.exportBackupBundle(new Date().toISOString()))
  }

  async preview(files: RecordFile[]): Promise<LoginPreview> {
    const now = new Date().toISOString()
    const present: Contents = await this.repository.exportBackupBundle(now)
    let account: Contents = {
      games: [],
      events: {},
      dailies: [],
      achievements: [],
      trail: [],
      practice: [],
      settings: null,
    }
    for (const { bytes } of files) {
      const opened = await openFile(bytes)
      if (opened.status === 'ok') account = mergeBackups(account, opened.contents, now)
    }
    const { dropped } = previewMerge(present, account)
    return { here: holdingsOf(present), account: holdingsOf(account), dropped }
  }

  async merge(files: RecordFile[], openId: string | null): Promise<MergeReport> {
    const report: MergeReport = { files: [], games: [], changed: false, dropped: 0, name: '' }
    let latest = ''
    for (const { id, bytes } of files) {
      const opened = await openFile(bytes)
      if (opened.status !== 'ok') {
        report.files.push({ id, result: opened.status })
        continue
      }
      if (opened.at > latest) {
        latest = opened.at
        report.name = opened.contents.settings?.playerName ?? ''
      }
      let writes: MergeWrites | 'waiting' = 'waiting'
      await this.repository.rewrite(present => {
        writes = mergeWrites(present, opened.contents, openId)
        return writes === 'waiting' ? null : writes
      })
      report.files.push({ id, result: this.add(report, writes) })
    }
    return report
  }

  private add(report: MergeReport, writes: MergeWrites | 'waiting'): 'merged' | 'waiting' {
    if (writes === 'waiting') return writes
    const { sessions, dailies, achievements, trail, practice, dropped } = writes
    report.games.push(...sessions.map(({ game }) => game.id))
    report.changed ||= [sessions, dailies, achievements, trail, practice].some(list => list.length)
    report.dropped += dropped
    return 'merged'
  }
}
