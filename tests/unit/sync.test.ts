import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { parseGrid } from '../../src/engine/board.ts'
import type { DriveError, FileEntry, LinkInfo } from '../../src/platform/googleDrive.ts'
import { createSync, type SyncMemo } from '../../src/state/createSync.ts'
import { type GameEvent, planNotes, replayEvents } from '../../src/state/gameModel.ts'
import { makeBackup } from '../../src/storage/backup.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'
import { localDateOf } from '../../src/storage/stats.ts'
import { openFile, packFile } from '../../src/storage/syncFile.ts'
import { SyncRecords } from '../../src/storage/syncRecords.ts'
import type { NewGame, SudokuBackupBundleV1 } from '../../src/storage/types.ts'
import { realGame, RESULT, SETTINGS, solving, turn } from '../contract/repositoryContract.ts'

const at = (day: number, hour = 12): string => new Date(2026, 11, day, hour).toISOString()
const NOW = at(31)

/** 같은 구글 계정으로 로그인한 PC들이 함께 보는 공간 */
class Cloud {
  files = new Map<string, { bytes: ArrayBuffer; stamp: string }>()
  /** 읽다가 끊기는 파일 */
  unreachable = new Set<string>()
  error: DriveError | null = null
  private clock = 1

  put(id: string, bytes: ArrayBuffer): void {
    this.files.set(id, { bytes, stamp: String(this.clock++) })
  }
}

function pc(cloud: Cloud, id: string, repository = new MemoryRepository()) {
  const file = `${id}.gz`
  let account = 'pine@example.com'
  /** 로그인 창에서 사용자가 하는 일 */
  let answer = async (): Promise<LinkInfo | null> => ({ account })
  let linked: LinkInfo | null = null
  let memo: SyncMemo | null = null
  const log = { reads: [] as string[], writes: 0, canceled: 0, reloads: 0, clears: 0 }
  const me = { name: '' }
  const open = { id: null as string | null }
  const reload = async (): Promise<boolean> => {
    log.reloads++
    return (await repository.loadSession(open.id!))?.game.status === 'active'
  }
  const guard = (): void => {
    if (cloud.error) throw cloud.error
  }
  const entry = (key: string): FileEntry => ({
    id: key,
    stamp: cloud.files.get(key)!.stamp,
    mine: key === file,
  })
  const make = () =>
    createSync({
      drive: {
        linked: async () => linked,
        login: () => answer(),
        confirm: async () => void (linked = { account }),
        refusal: async () => 'drive 500 backendError',
        cancel: async () => void log.canceled++,
        unlink: async () => void (linked = null),
        async list() {
          guard()
          return [...cloud.files.keys()].map(entry)
        },
        async read(key) {
          guard()
          if (cloud.unreachable.has(key)) throw 'offline'
          log.reads.push(key)
          return cloud.files.get(key)!.bytes
        },
        async write(bytes) {
          guard()
          log.writes++
          cloud.put(file, bytes)
          return entry(file)
        },
      },
      records: new SyncRecords(repository),
      game: { settled: async () => open.id, reload },
      memory: { read: () => structuredClone(memo), write: value => void (memo = structuredClone(value)) },
      async clear() {
        log.clears++
        const none = { games: [], events: {}, dailies: [], achievements: [], trail: [], practice: [] }
        await repository.importBackupBundle(makeBackup({ ...none, settings: await repository.loadSettings() }, NOW))
      },
      playerName: {
        read: () => me.name,
        async write(name) {
          me.name = name
          await repository.saveSettings({ ...SETTINGS, playerName: name })
        },
      },
    })
  let sync = make()
  return {
    log,
    me,
    open,
    async rename(name: string) {
      me.name = name
      await repository.saveSettings({ ...SETTINGS, playerName: name })
      sync.touch()
    },
    repository,
    state: () => sync.store.getState(),
    touch: () => sync.touch(),
    /** 로그인 창에서 할 일을 바꾼다 */
    answer: (next: () => Promise<LinkInfo | null>) => void (answer = next),
    switchTo: (next: string) => void (account = next),
    /** 로그인하고, 물으면 합친다 */
    async link() {
      await sync.store.getState().signIn()
      await sync.store.getState().answer('merge')
    },
    /** 앱을 껐다 켠다 */
    async restart() {
      sync = make()
      await sync.store.getState().start()
    },
    async finish(game: string, day: number, more = {}) {
      const started = realGame(game, { startedAt: at(day), updatedAt: at(day), ...more })
      await repository.startGame(started)
      await repository.finishGame(solving(started, at(day), localDateOf(at(day))), RESULT)
      sync.touch()
    },
    /** 빈칸에 메모를 한 번씩 count번 쓴다 */
    async play(id: string, day: number, count: number) {
      const updatedAt = at(day)
      if (!(await repository.loadSession(id))) {
        await repository.startGame(realGame(id, { startedAt: updatedAt, updatedAt }))
      }
      for (let i = 0; i < count; i++) {
        const { game, events } = (await repository.loadSession(id))!
        const givens = parseGrid(game.givens)!
        const changes = planNotes(replayEvents(givens, events), [givens.indexOf(0)], 1 + events.length)
        const next: GameEvent = { seq: events.length + 1, at: 0, type: 'change', kind: 'note', changes }
        const { notes, revision } = replayEvents(givens, [...events, next])
        await repository.saveTurn({
          ...turn(id, game.revision),
          snapshot: { ...game.snapshot, notes, boardRevision: revision },
          events: [next],
          updatedAt,
        })
      }
      sync.touch()
    },
    ids: async () => (await repository.getRings({ from: '0000', to: '9999' })).map(({ id }) => id),
    active: async () => (await repository.listActiveSessions()).map(({ id }) => id),
    bundle: () => repository.exportBackupBundle(NOW),
  }
}

const without = ({ settings: _, ...rest }: SudokuBackupBundleV1) => rest

describe('TC-UNIT-24 다른 PC와 이어 하기', () => {
  it('두 PC에서 번갈아 완주한 기록이 양쪽에서 같아지고, 그다음에는 읽거나 쓰지 않는다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.finish('a', 1)
    await home.link()
    await office.finish('b', 2)
    await office.link()
    expect(await office.ids()).toEqual(['a', 'b'])

    await office.finish('c', 3, { mode: 'daily', dailyDate: '2026-12-03', track: 'standard' })
    await office.state().sync()
    await home.state().sync()
    expect(await home.ids()).toEqual(['a', 'b', 'c'])
    expect(without(await home.bundle())).toEqual(without(await office.bundle()))
    expect(home.state()).toMatchObject({ problem: null, working: false })

    // 합치기만 한 것은 다시 쓰지 않는다. 그러지 않으면 두 PC가 끝없이 주고받는다.
    const before = [home.log.writes, office.log.writes, home.log.reads.length, office.log.reads.length]
    for (let i = 0; i < 3; i++) {
      await home.state().sync()
      await office.state().sync()
    }
    expect([home.log.writes, office.log.writes, home.log.reads.length, office.log.reads.length]).toEqual(before)
  })

  it('새 자리에서 로그인하면 묻지 않고 바로 기록과 풀던 판, 이름을 가져온다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.finish('a', 1)
    await home.play('g', 2, 3)
    await home.rename('솔이')
    await home.state().signIn()
    expect(home.state()).toMatchObject({ ask: null, login: null, problem: null })

    // 로그인하기 전에 열어만 본 판은 계정에서 풀던 판을 밀어내지 않는다.
    await office.play('looked', 9, 0)
    await office.state().signIn()
    expect(office.state()).toMatchObject({ ask: null, login: null, dropped: 0 })
    expect(await office.ids()).toEqual(['a'])
    expect(await office.active()).toEqual(['g'])
    expect(office.me.name).toBe('솔이')
    // 확인하면서 읽은 파일을 합칠 때 다시 받지 않는다.
    expect(office.log.reads).toEqual(['home.gz'])
  })

  it('로그인하지 않고 푼 기록이 있으면 합칠지 묻고, 답한 대로만 한다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.finish('a', 1)
    await home.state().signIn()
    await office.finish('b', 2)
    await office.state().signIn()
    expect(office.state().ask?.preview).toEqual({
      here: { completed: 1, playing: 0, any: true },
      account: { completed: 1, playing: 0, any: true },
      dropped: 0,
    })
    // 답하기 전에는 아무것도 섞지 않는다.
    await office.state().sync()
    expect([await office.ids(), office.log.writes]).toEqual([['b'], 0])
    await office.state().answer('cancel')
    expect(office.state()).toMatchObject({ ask: null, link: null })
    expect(await office.ids()).toEqual(['b'])

    await office.state().signIn()
    await office.state().answer('discard')
    expect(await office.ids()).toEqual(['a'])

    const guest = pc(cloud, 'guest')
    await guest.finish('c', 3)
    await guest.state().signIn()
    await guest.state().answer('merge')
    expect(await guest.ids()).toEqual(['a', 'c'])
  })

  it('로그아웃하면 저장을 마친 뒤 이 PC를 비우고, 다시 로그인하면 그대로 돌아온다', async () => {
    const cloud = new Cloud()
    const home = pc(cloud, 'home')
    await home.rename('솔이')
    await home.state().signIn()
    await home.finish('a', 1)
    cloud.error = 'offline'
    // 저장하지 못한 기록이 있으면 비우지 않는다.
    expect(await home.state().signOut(false)).toBe(false)
    expect(await home.ids()).toEqual(['a'])
    expect(home.state().link).not.toBeNull()

    cloud.error = null
    expect(await home.state().signOut(false)).toBe(true)
    expect(home.state().link).toBeNull()
    expect([await home.ids(), home.me.name]).toEqual([[], ''])
    await home.state().sync()
    const kept = await openFile(cloud.files.get('home.gz')!.bytes)
    expect(kept.status === 'ok' && kept.contents.games.map(({ id }) => id)).toEqual(['a'])

    // 이 PC는 비어 있으므로 묻지 않고 계정의 것만 가져온다.
    await home.state().signIn()
    expect([await home.ids(), home.me.name]).toEqual([['a'], '솔이'])

    await home.finish('b', 2)
    cloud.error = 'signedOut'
    expect(await home.state().signOut(true)).toBe(true)
    expect(await home.ids()).toEqual(['a', 'b'])
  })

  it('한 자리에서 바꾼 이름을 다른 자리에서도 따르고, 여기서 바꾼 이름은 옛 이름으로 돌아가지 않는다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.rename('솔이')
    await home.finish('a', 1)
    await home.state().signIn()
    await office.state().signIn()
    expect(office.me.name).toBe('솔이')
    await office.rename('바다')
    await home.finish('b', 2)
    await home.state().sync()
    await office.state().sync()
    expect(office.me.name).toBe('바다')
    await home.state().sync()
    expect(home.me.name).toBe('바다')
  })

  it('풀던 판을 다른 PC에서 이어 풀고 돌아오면, 열어 둔 채여도 더 푼 내용으로 바꾼다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.play('g', 1, 1)
    await home.link()
    home.open.id = 'g'
    await office.link()
    expect(await office.active()).toEqual(['g'])
    await office.play('g', 2, 3)
    await office.state().sync()

    await home.state().sync()
    expect((await home.repository.loadSession('g'))?.game.snapshot.boardRevision).toBe(4)
    expect(home.log.reloads).toBe(1)
    expect(home.state()).toMatchObject({ continued: { id: 'g', open: true }, dropped: 0 })
    home.state().acknowledge()
    expect(home.state().continued).toBeNull()

    // 다른 PC에서 끝낸 판은 이어서 열 것이 없다.
    const { game, events } = (await office.repository.loadSession('g'))!
    const done = solving(game as NewGame, at(3), '2026-12-03')
    const shifted = done.events.map(event => ({ ...event, seq: event.seq + events.length }))
    const board = replayEvents(parseGrid(game.givens)!, [...events, ...shifted])
    await office.repository.finishGame(
      {
        ...done,
        expectedRevision: game.revision,
        revision: game.revision + 1,
        snapshot: { ...done.snapshot, notes: board.notes, boardRevision: board.revision },
        events: shifted,
      },
      RESULT,
    )
    office.touch()
    await office.state().sync()
    await home.state().sync()
    expect(home.state().continued).toEqual({ id: 'g', open: false })
  })

  it('열어 둔 판이 다른 판에 밀려나게 되면 나올 때까지 미루고, 나온 뒤에는 알린다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await home.link()
    await office.link()
    await home.play('mine', 1, 1)
    home.open.id = 'mine'
    await office.play('theirs', 2, 1)
    await office.state().sync()

    await home.state().sync()
    expect(await home.active()).toEqual(['mine'])
    expect(home.state()).toMatchObject({ dropped: 0, version: 0 })
    home.open.id = null
    await home.state().sync()
    expect(await home.active()).toEqual(['theirs'])
    expect(home.state().dropped).toBe(1)
  })

  it('기록이 지워진 PC는 구글에 남은 자기 기록을 먼저 되찾고, 읽지 못하면 덮어쓰지 않는다', async () => {
    const cloud = new Cloud()
    const first = pc(cloud, 'home')
    await first.finish('a', 1)
    await first.link()
    const kept = cloud.files.get('home.gz')

    const wiped = pc(cloud, 'home')
    await wiped.finish('b', 2)
    cloud.unreachable.add('home.gz')
    await wiped.state().signIn()
    expect(cloud.files.get('home.gz')).toBe(kept)
    expect(wiped.state()).toMatchObject({ loginProblem: 'offline', link: null })

    cloud.unreachable.clear()
    await wiped.link()
    expect(await wiped.ids()).toEqual(['a', 'b'])
    expect(cloud.files.get('home.gz')).not.toBe(kept)
    expect(wiped.state()).toMatchObject({ problem: null })
  })

  it('인터넷이 끊기면 모아 두었다가, 이어지면 못 올린 것까지 올린다', async () => {
    const cloud = new Cloud()
    const home = pc(cloud, 'home')
    await home.link()
    cloud.error = 'offline'
    await home.finish('a', 1)
    await home.state().sync()
    expect(home.state().problem).toBe('offline')
    // 끝내 올리지 못하고 껐다 켜도 잊지 않는다.
    await home.restart()
    expect(home.state().pending()).toBe(true)
    cloud.error = null
    await home.state().sync()
    expect(home.state()).toMatchObject({ problem: null })
    expect(home.state().pending()).toBe(false)
    const written = await openFile(cloud.files.get('home.gz')!.bytes)
    expect(written.status === 'ok' && written.contents.games.map(({ id }) => id)).toEqual(['a'])
  })

  it('로그인이 풀렸다가 같은 계정으로 돌아오면 이어서 저장하고, 다른 계정은 받지 않는다', async () => {
    const cloud = new Cloud()
    const home = pc(cloud, 'home')
    await home.link()
    cloud.error = 'signedOut'
    await home.finish('a', 1)
    await home.state().sync()
    expect(home.state().problem).toBe('signedOut')
    cloud.error = null
    await home.state().signIn()
    await home.state().sync()
    expect(home.state()).toMatchObject({ ask: null, problem: null, login: null })
    expect(home.state().pending()).toBe(false)

    // 이 PC의 기록은 앞 계정의 것이라 다른 계정에 섞지 않는다.
    home.switchTo('other@example.com')
    await home.state().signIn()
    expect(home.state()).toMatchObject({ loginProblem: 'otherAccount', ask: null, login: null })
    expect(home.state().link?.account).toBe('pine@example.com')
  })

  it('로그인을 그만두거나 거절하면 조용히 돌아오고, 안 되면 까닭을 알린다', async () => {
    const home = pc(new Cloud(), 'home')
    let close: (link: LinkInfo | null) => void = () => undefined
    home.answer(() => new Promise(resolve => (close = resolve)))
    const waiting = home.state().signIn()
    await vi.waitFor(() => expect(home.state().login).toBe('browser'))
    await Promise.resolve()
    await home.state().stopSignIn()
    // 그만둔 뒤에 브라우저에서 마저 로그인해도 잇지 않는다.
    close({ account: 'pine@example.com' })
    await waiting
    expect(home.state()).toMatchObject({ login: null, loginProblem: null, ask: null, link: null })
    expect(home.log.canceled).toBeGreaterThan(0)

    home.answer(async () => null)
    await home.state().signIn()
    expect(home.state()).toMatchObject({ login: null, loginProblem: null, ask: null })
    for (const reason of ['denied', 'offline', 'unregistered', 'apiOff', 'failed'] as const) {
      home.answer(() => Promise.reject(reason))
      await home.state().signIn()
      // 까닭을 아는 실패에는 단서를 붙이지 않는다.
      const loginDetail = reason === 'failed' ? 'drive 500 backendError' : ''
      expect(home.state()).toMatchObject({ login: null, loginProblem: reason, loginDetail, ask: null })
    }
  })

  it('구글에서 기록을 지웠으면 바뀐 것이 없어도 다시 올린다', async () => {
    const cloud = new Cloud()
    const home = pc(cloud, 'home')
    await home.finish('a', 1)
    await home.link()
    cloud.files.clear()
    await home.state().sync()
    expect([...cloud.files.keys()]).toEqual(['home.gz'])
    expect(await home.ids()).toEqual(['a'])
  })

  it('손상된 파일은 건너뛰고, 더 새로운 앱이 쓴 내 파일은 덮어쓰지 않는다', async () => {
    const cloud = new Cloud()
    const [home, office] = [pc(cloud, 'home'), pc(cloud, 'office')]
    await office.finish('b', 2)
    await office.link()
    const text = (value: string) => new Uint8Array(gzipSync(value)).buffer
    cloud.put('broken.gz', text('{"app":"sonamu-sudoku","schemaVersion":1}'))
    await home.finish('a', 1)
    await home.link()
    expect(await home.ids()).toEqual(['a', 'b'])
    expect(home.state().problem).toBe('damaged')
    expect(home.log.writes).toBe(1)

    cloud.put('home.gz', text('{"app":"sonamu-sudoku","schemaVersion":2}'))
    await home.finish('c', 3)
    await home.state().sync()
    expect(home.state().problem).toBe('newer')
    expect(home.log.writes).toBe(1)
  })

  it('겹쳐 불러도 하나씩 돌고, 쓰는 사이에 바뀐 것은 다음에 쓴다', async () => {
    const cloud = new Cloud()
    const home = pc(cloud, 'home')
    await home.link()
    expect(home.log.writes).toBe(1)
    home.touch()
    await Promise.all([home.state().sync(), home.state().sync(), home.state().sync()])
    expect(home.log.writes).toBe(2)
    home.touch()
    const first = home.state().sync()
    await Promise.resolve()
    const second = home.state().sync()
    home.touch()
    await Promise.all([first, second])
    expect(home.state().pending()).toBe(false)
  })
})

describe('TC-UNIT-24 기록 파일', () => {
  it('줄였다가 풀어도 같고, 풀면 지나치게 커지는 파일은 읽지 않는다', async () => {
    const home = pc(new Cloud(), 'home')
    await home.finish('a', 1)
    const bundle = await home.bundle()
    const bytes = await packFile(bundle)
    expect(bytes.byteLength).toBeLessThan(JSON.stringify(bundle).length / 2)
    const opened = await openFile(bytes)
    expect(opened.status === 'ok' && opened.contents.games).toEqual(bundle.games)
    expect(await openFile(bytes, 1000)).toEqual({ status: 'damaged' })
    expect(await openFile(new TextEncoder().encode('gzip이 아님').buffer)).toEqual({ status: 'damaged' })
  })
})
