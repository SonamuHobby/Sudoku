import { create } from 'zustand'
import type { DriveError, FileEntry, googleDrive, LinkInfo } from '../platform/googleDrive.ts'
import type { LoginPreview, MergeReport, RecordFile, SyncRecords } from '../storage/syncRecords.ts'

/** 다음에 켤 때까지 남겨 둘 것. 기록 저장소와 함께 지워져야 하므로 WebView 안에 둔다 */
export interface SyncMemo {
  /** 이미 가져온 파일의 내용을 나타내는 값 */
  seen: Record<string, string>
  /** 아직 계정에 저장하지 않은 변경이 있다 */
  dirty: boolean
  /** 마지막으로 계정과 맞춘 시각 */
  syncedAt: string | null
  /** 그때 계정에 저장된 이름. 지금 이름과 다르면 이 PC에서 바꾼 것이다 */
  name: string
}

const EMPTY: SyncMemo = { seen: {}, dirty: true, syncedAt: null, name: '' }

/** newer는 더 새로운 앱이 쓴 기록이 있다 */
export type SyncProblem =
  | Exclude<DriveError, 'notLinked' | 'denied' | 'unregistered' | 'apiOff'>
  | 'newer'
  | 'damaged'
/** otherAccount는 로그인이 풀린 계정과 다른 계정을 골랐다 */
export type LoginProblem = 'offline' | 'denied' | 'unregistered' | 'apiOff' | 'otherAccount' | 'failed'

export interface LoginAsk {
  link: LinkInfo
  preview: LoginPreview
}

export interface SyncState {
  /** 로그인한 계정 */
  link: LinkInfo | null
  /** 로그인하는 중. browser는 사용자를 기다리고, reading은 계정의 기록을 가져온다 */
  login: 'browser' | 'reading' | null
  loginProblem: LoginProblem | null
  /** 까닭을 모르는 실패를 알아볼 단서. 없으면 빈 글 */
  loginDetail: string
  /** 이 PC와 계정에 모두 기록이 있어 사용자의 답을 기다린다 */
  ask: LoginAsk | null
  working: boolean
  problem: SyncProblem | null
  syncedAt: string | null
  /** 다른 자리에서 더 나중에 푼 판에 밀려 그만둔 판이 된 수. 확인하면 0 */
  dropped: number
  /** 다른 자리에서 더 푼 내용으로 바꾼 판. 거기서 이미 끝냈으면 open이 false. 확인하면 null */
  continued: { id: string; open: boolean } | null
  /** 기록이 바뀔 때마다 늘어난다. 화면은 이 값이 바뀌면 다시 읽는다 */
  version: number
  /** 앱을 켤 때 한 번 */
  start(): Promise<void>
  /** 계정의 새 기록을 가져오고 바뀐 것이 있으면 저장한다. 겹쳐 불러도 하나씩 돈다 */
  sync(): Promise<void>
  /** 계정에 저장할 것이 남아 있다 */
  pending(): boolean
  /** 로그인하고 계정의 기록을 가져온다. 풀린 로그인을 되살릴 때도 쓴다 */
  signIn(): Promise<void>
  /** 브라우저에서 로그인하기를 그만 기다린다 */
  stopSignIn(): Promise<void>
  /** 이 PC에 있던 기록을 계정에 합치거나, 지우고 계정의 것만 쓰거나, 로그인을 그만둔다 */
  answer(choice: 'merge' | 'discard' | 'cancel'): Promise<void>
  /**
   * 계정에 모두 저장한 뒤 이 PC의 기록을 비운다. 저장하지 못했으면 아무것도 바꾸지 않고 false.
   * keep이면 저장하지 않고 이 PC에 기록을 남긴 채 로그아웃한다.
   */
  signOut(keep: boolean): Promise<boolean>
  acknowledge(): void
}

/** 화면에 열어 둔 판을 다루는 데 필요한 만큼 */
export interface OpenGame {
  /** 저장이 끝나기를 기다린 뒤, 열려 있고 끝나지 않은 판의 ID */
  settled(): Promise<string | null>
  /** 저장소의 내용으로 바꾼다. 멈춰 있던 판은 멈춘 채로 둔다. 이미 끝난 판이라 닫았으면 false */
  reload(): Promise<boolean>
}

interface Deps {
  drive: typeof googleDrive
  records: Pick<SyncRecords, 'pack' | 'preview' | 'merge'>
  game: OpenGame
  memory: { read(): SyncMemo | null; write(memo: SyncMemo): void }
  /** 이 PC의 기록을 비운다. 설정은 남긴다 */
  clear(): Promise<void>
  playerName: { read(): string; write(name: string): Promise<void> }
}

const oneOf =
  <T extends string>(...known: T[]) =>
  (error: unknown): T | 'failed' =>
    known.find(name => name === error) ?? 'failed'
const problemOf = oneOf('signedOut', 'offline', 'full')
const loginProblemOf = oneOf('offline', 'denied', 'unregistered', 'apiOff')

export function createSync({ drive, records, game, memory, clear, playerName }: Deps) {
  let memo: SyncMemo = { ...EMPTY, ...memory.read() }
  const remember = (patch: Partial<SyncMemo>): void => {
    memo = { ...memo, ...patch }
    memory.write(memo)
  }
  /** 읽어 봤지만 쓸 수 없는 파일. 바뀌거나 앱을 다시 켤 때까지 되풀이해 읽지 않는다 */
  const refused = new Map<string, { stamp: string; result: 'newer' | 'damaged' }>()
  /** 로그인하면서 이미 읽은 파일. 바로 이어서 합칠 때 다시 받지 않는다 */
  let fetched = new Map<string, { stamp: string; bytes: ArrayBuffer }>()

  let running: Promise<void> = Promise.resolve()
  let queued: Promise<void> | null = null
  /** 로그인하거나 로그아웃하는 동안에는 맞추지 않는다. 다른 계정의 기록이 섞이지 않게 한다 */
  let switching = false
  let stopped = false
  /** 이번에 맞추면서 생긴 문제. 끝난 뒤에 보여야 안내가 깜빡이지 않는다 */
  let trouble: SyncProblem | null = null

  const store = create<SyncState>()((set, get) => {
    /** 새 파일을 합친다. 이 PC의 파일에 써도 되면 true */
    const receive = async (entries: readonly FileEntry[]): Promise<boolean> => {
      const files: RecordFile[] = []
      const stamps = new Map(entries.map(({ id, stamp }) => [id, stamp]))
      for (const id of refused.keys()) if (!stamps.has(id)) refused.delete(id)
      for (const { id, stamp } of entries) {
        if (memo.seen[id] === stamp || refused.get(id)?.stamp === stamp) continue
        refused.delete(id)
        const held = fetched.get(id)
        try {
          files.push({ id, bytes: held?.stamp === stamp ? held.bytes : await drive.read(id) })
        } catch (error) {
          // 읽은 것까지만 합치고 나머지는 다음 차례에 읽는다.
          trouble = problemOf(error)
          break
        }
      }
      if (files.length) apply(await merge(files), stamps)
      const failed = [...refused.values()].map(({ result }) => result)
      // 앱을 새로 받아야 하는 것을 먼저 알린다.
      trouble = failed.includes('newer') ? 'newer' : (trouble ?? failed[0] ?? null)
      // 읽지 않은 내 파일을 덮어쓰면, 기록이 지워진 PC에서 남은 기록까지 잃는다.
      return entries.every(
        ({ id, stamp, mine }) =>
          !mine || memo.seen[id] === stamp || refused.get(id)?.result === 'damaged',
      )
    }

    const merge = async (files: RecordFile[]): Promise<MergeReport> => {
      const report = await records.merge(files, await game.settled())
      const { name } = report
      // 다른 자리에서 바꾼 이름을 따른다. 이 PC에서 바꾼 이름은 아직 저장하지 않았으므로 지킨다.
      if (name && name !== memo.name && playerName.read() === memo.name) {
        await playerName.write(name)
        remember({ name })
      }
      if (!report.changed) return report
      // 합치는 사이에 다른 판을 열었을 수 있어 다시 본다.
      const now = await game.settled()
      if (now && report.games.includes(now)) {
        set({ continued: { id: now, open: await game.reload() } })
      }
      set({ version: get().version + 1, dropped: get().dropped + report.dropped })
      return report
    }

    const apply = (report: MergeReport, stamps: ReadonlyMap<string, string>): void => {
      const seen = { ...memo.seen }
      for (const { id, result } of report.files) {
        const stamp = stamps.get(id)!
        if (result === 'merged') seen[id] = stamp
        else if (result !== 'waiting') refused.set(id, { stamp, result })
      }
      remember({ seen })
    }

    const send = async (): Promise<void> => {
      // 묶는 사이에 바뀐 것은 다음 차례에 쓴다.
      remember({ dirty: false })
      const name = playerName.read()
      try {
        const { id, stamp } = await drive.write(await records.pack())
        remember({ seen: { ...memo.seen, [id]: stamp }, name })
        refused.delete(id)
      } catch (error) {
        remember({ dirty: true })
        throw error
      }
    }

    const round = async (): Promise<void> => {
      if (!get().link || switching) return
      trouble = null
      set({ working: true })
      try {
        const entries = await drive.list()
        const ready = await receive(entries)
        // 사용자가 구글에서 기록을 지웠으면 바뀐 것이 없어도 다시 저장한다.
        if (ready && (memo.dirty || !entries.some(({ mine }) => mine))) await send()
        if (!trouble) {
          remember({ syncedAt: new Date().toISOString() })
          set({ syncedAt: memo.syncedAt })
        }
      } catch (error) {
        trouble = problemOf(error)
      } finally {
        set({ working: false, problem: trouble })
      }
    }

    /** 이 PC의 계정으로 정하고, 가져온 기록이 화면에 보일 때까지 기다린다. empty면 이 PC에 있던 기록은 비운다. */
    const enter = async (link: LinkInfo, empty: boolean): Promise<void> => {
      await drive.confirm()
      refused.clear()
      // 계정에 이름이 있으면 로그인하기 전에 적은 이름보다 앞선다.
      remember({ ...EMPTY, name: playerName.read() })
      if (empty) await clear()
      set({ link, ask: null, problem: null, syncedAt: null, dropped: 0, login: 'reading' })
      switching = false
      await get().sync()
    }

    const leaveLogin = (): void => {
      fetched = new Map()
      switching = false
      set({ login: null, ask: null })
    }

    /** 로그인한 계정에 무엇이 있는지 보고 바로 들어가거나 묻는다. 물었으면 true */
    const arrive = async (link: LinkInfo): Promise<boolean> => {
      set({ login: 'reading' })
      for (const { id, stamp } of await drive.list()) {
        fetched.set(id, { stamp, bytes: await drive.read(id) })
      }
      const files = [...fetched].map(([id, { bytes }]) => ({ id, bytes }))
      const preview = await records.preview(files)
      if (stopped) return false
      if (preview.here.any && preview.account.any) {
        set({ ask: { link, preview }, login: null })
        return true
      }
      // 열어만 본 판이 계정에서 풀던 판을 밀어내지 않게 한다.
      await enter(link, preview.account.any)
      return false
    }

    return {
      link: null,
      login: null,
      loginProblem: null,
      loginDetail: '',
      ask: null,
      working: false,
      problem: null,
      syncedAt: memo.syncedAt,
      dropped: 0,
      continued: null,
      version: 0,

      async start() {
        set({ link: await drive.linked() })
        await get().sync()
      },

      sync() {
        queued ??= running.then(() => {
          queued = null
          running = round()
          return running
        })
        return queued
      },

      pending: () => !!get().link && memo.dirty,

      async signIn() {
        if (get().login || get().ask) return
        stopped = false
        switching = true
        set({ login: 'browser', loginProblem: null, loginDetail: '' })
        let asking = false
        let back = false
        try {
          await running
          const link = await drive.login()
          const before = get().link
          if (!link || stopped) await drive.cancel()
          else if (!before) asking = await arrive(link)
          else if (before.account !== link.account) {
            // 이 PC의 기록은 앞 계정의 것이라 다른 계정에 섞지 않는다.
            await drive.cancel()
            set({ loginProblem: 'otherAccount' })
          } else {
            await drive.confirm()
            back = true
          }
        } catch (error) {
          const loginProblem = loginProblemOf(error)
          const loginDetail =
            error instanceof Error ? error.message : loginProblem === 'failed' ? await drive.refusal() : ''
          await drive.cancel()
          if (!stopped) set({ loginProblem, loginDetail })
        }
        if (asking) return
        leaveLogin()
        if (back) await get().sync()
      },

      async stopSignIn() {
        stopped = true
        await drive.cancel()
      },

      async answer(choice) {
        const { ask } = get()
        if (!ask) return
        try {
          if (choice === 'cancel') await drive.cancel()
          else await enter(ask.link, choice === 'discard')
        } catch {
          await drive.cancel()
          set({ loginProblem: 'failed' })
        }
        leaveLogin()
      },

      async signOut(keep) {
        if (!keep) {
          await get().sync()
          if (memo.dirty) return false
        }
        switching = true
        try {
          await running
          // 도중에 꺼져도 비운 기록을 계정에 저장하지 않도록 로그인 정보부터 지운다.
          await drive.unlink()
          refused.clear()
          if (!keep) {
            await clear()
            await playerName.write('')
          }
          remember(EMPTY)
          set({
            link: null,
            problem: null,
            syncedAt: null,
            dropped: 0,
            continued: null,
            version: get().version + 1,
          })
          return true
        } finally {
          switching = false
        }
      },

      acknowledge: () => set({ dropped: 0, continued: null, loginProblem: null }),
    }
  })

  return {
    store,
    /** 이 PC의 기록이 바뀌었다 */
    touch: (): void => {
      if (!memo.dirty) remember({ dirty: true })
    },
  }
}
