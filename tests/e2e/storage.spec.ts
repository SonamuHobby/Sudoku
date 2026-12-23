import { expect, type Page, test } from '@playwright/test'
import type { Harness } from '../contract/repositoryContract.ts'
import { scenarios } from '../contract/repositoryContract.ts'

/** 소스를 그대로 불러올 수 있는 개발 서버. 화면은 띄우지 않고 빈 문서에서 저장소만 실행한다. */
const ORIGIN = process.env.STORAGE_ORIGIN ?? 'http://localhost:5273'
const REPOSITORY = '/src/storage/indexedDbRepository.ts'
const CONTRACT = '/tests/contract/repositoryContract.ts'
const ANALYSIS = '/src/engine/gameAnalysis.ts'
const TOPOLOGY = '/src/engine/topology.ts'

type RepositoryModule = typeof import('../../src/storage/indexedDbRepository.ts')
type ContractModule = typeof import('../contract/repositoryContract.ts')
type AnalysisModule = typeof import('../../src/engine/gameAnalysis.ts')
type TopologyModule = typeof import('../../src/engine/topology.ts')

async function openBlank(page: Page): Promise<void> {
  const url = `${ORIGIN}/__storage-contract`
  await page.route(url, route =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>저장</title>' }),
  )
  await page.goto(url)
}

test.describe('TC-UNIT-15 저장 계약: 브라우저 IndexedDB', () => {
  test.beforeEach(({ page }) => openBlank(page))

  for (const { name } of scenarios) {
    test(name, async ({ page }) => {
      await page.evaluate(
        async ([repositoryUrl, contractUrl, scenarioName]) => {
          const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
          const contract = (await import(contractUrl!)) as ContractModule
          const connect = async () => {
            const repository = new IndexedDbRepository('contract')
            await repository.init()
            return repository
          }
          const harness: Harness = { create: connect, reopen: connect }
          await contract.scenarios.find(scenario => scenario.name === scenarioName)!.run(harness)
        },
        [REPOSITORY, CONTRACT, name],
      )
    })
  }

  test('기록 순번이 겹쳐 트랜잭션이 실패하면 판과 기록이 함께 되돌아간다', async ({ page }) => {
    const result = await page.evaluate(
      async ([repositoryUrl, contractUrl]) => {
        const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
        const { newGame, turn } = (await import(contractUrl!)) as ContractModule
        const repository = new IndexedDbRepository('atomic')
        await repository.startGame(newGame('a'))
        await repository.saveTurn(turn('a', 0))
        const before = await repository.loadSession('a')
        const next = turn('a', 1)
        // 첫 기록은 정상이고 두 번째 기록의 순번이 이미 있다. 요청은 받아들여진 뒤에 실패한다.
        const events = [next.events[0]!, { ...next.events[0]!, seq: 1 }]
        const error = await repository.saveTurn({ ...next, events }).then(
          () => null,
          (e: Error) => e.name,
        )
        const after = await repository.loadSession('a')
        await repository.saveTurn(next)
        const recovered = await repository.loadSession('a')
        return { error, before, after, events: recovered!.events.map(event => event.seq) }
      },
      [REPOSITORY, CONTRACT],
    )
    expect(result.error).toBe('ConstraintError')
    expect(result.after).toEqual(result.before)
    expect(result.events).toEqual([1, 2])
  })

  test('다른 창이 구조를 바꾸면 연결을 닫아 막지 않고, 다음 요청에서 다시 연다', async ({ page }) => {
    const result = await page.evaluate(
      async ([repositoryUrl, contractUrl]) => {
        const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
        const { newGame } = (await import(contractUrl!)) as ContractModule
        const repository = new IndexedDbRepository('closing')
        // 동시에 요청해도 연결은 하나만 연다. 남은 연결이 있으면 아래 삭제가 막힌다.
        await Promise.all([repository.listActiveSessions(), repository.loadSettings()])
        await repository.startGame(newGame('a'))
        const deleted = await new Promise<string>(resolve => {
          const request = indexedDB.deleteDatabase('closing')
          request.onblocked = () => resolve('blocked')
          request.onsuccess = () => resolve('deleted')
        })
        const active = await repository.listActiveSessions()
        await repository.startGame(newGame('b'))
        return { deleted, active, id: (await repository.loadSession('b'))?.game.id }
      },
      [REPOSITORY, CONTRACT],
    )
    expect(result).toEqual({ deleted: 'deleted', active: [], id: 'b' })
  })

  test('진행 중인 판의 슬롯은 색인이 유일하게 지킨다', async ({ page }) => {
    const error = await page.evaluate(
      async ([repositoryUrl, contractUrl]) => {
        const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
        const { newGame } = (await import(contractUrl!)) as ContractModule
        const connect = () => new IndexedDbRepository('slot')
        const results = await Promise.allSettled([
          connect().startGame(newGame('a')),
          connect().startGame(newGame('b')),
        ])
        const active = await connect().listActiveSessions()
        const failed = results.find(result => result.status === 'rejected')
        return { active: active.length, name: (failed?.reason as Error | undefined)?.name }
      },
      [REPOSITORY, CONTRACT],
    )
    expect(error).toEqual({ active: 1, name: 'ConflictError' })
  })

  test('완주를 쓰다가 업적에서 실패하면 판과 오늘의 도전 기록도 되돌아간다', async ({ page }) => {
    const result = await page.evaluate(
      async ([repositoryUrl, contractUrl]) => {
        const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
        const { realGame, RESULT, solving } = (await import(contractUrl!)) as ContractModule
        const repository = new IndexedDbRepository('finish')
        const game = realGame('a', { mode: 'daily', dailyDate: '2026-12-23', track: 'easy' })
        await repository.startGame(game)
        const now = game.updatedAt
        const before = await repository.exportBackupBundle(now)
        const change = solving(game, now, '2026-12-23')
        const { put } = IDBObjectStore.prototype
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === 'achievements') throw new DOMException('공간 부족', 'QuotaExceededError')
          return put.apply(this, args)
        }
        const error = await repository.finishGame(change, RESULT).then(
          () => null,
          (e: Error) => e.name,
        )
        IDBObjectStore.prototype.put = put
        const after = await repository.exportBackupBundle(now)
        await repository.finishGame(change, RESULT)
        const { games, dailies, achievements } = await repository.exportBackupBundle(now)
        return {
          error,
          before,
          after,
          counts: [games.length, dailies[0]!.completions, achievements.length],
        }
      },
      [REPOSITORY, CONTRACT],
    )
    expect(result.error).toBe('QuotaExceededError')
    expect(result.after).toEqual(result.before)
    // 첫 완주와 빠른 완주
    expect(result.counts).toEqual([1, 1, 2])
  })

  for (const failure of ['바로 거절되면', '받아들여진 뒤 실패하면']) {
    test(`TC-UNIT-11 가져오는 중 쓰기가 ${failure} 기존 데이터가 그대로다`, async ({ page }) => {
      const result = await page.evaluate(
        async ([repositoryUrl, contractUrl, how]) => {
          const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
          const contract = (await import(contractUrl!)) as ContractModule
          const { realGame, RESULT, SETTINGS, solving } = contract
          const [target, source] = ['target', 'source'].map(name => new IndexedDbRepository(name))
          const game = realGame('mine')
          await target!.startGame(game)
          await target!.finishGame(solving(game, game.updatedAt, '2026-12-23'), RESULT)
          await target!.saveSettings(SETTINGS)
          await source!.startGame(realGame('theirs'))
          const before = await target!.exportBackupBundle(game.updatedAt)
          const bundle = await source!.exportBackupBundle(game.updatedAt)

          const { add } = IDBObjectStore.prototype
          IDBObjectStore.prototype.add = function (...args) {
            if (how === '바로 거절되면') throw new DOMException('공간 부족', 'QuotaExceededError')
            add.apply(this, args)
            return add.apply(this, args)
          }
          const error = await target!.importBackupBundle(bundle).then(
            () => null,
            (e: Error) => e.name,
          )
          IDBObjectStore.prototype.add = add
          const after = await target!.exportBackupBundle(game.updatedAt)
          await target!.importBackupBundle(bundle)
          const retried = await target!.exportBackupBundle(game.updatedAt)
          return { error, before, after, bundle, retried }
        },
        [REPOSITORY, CONTRACT, failure],
      )
      expect(result.error).toBe(
        failure === '바로 거절되면' ? 'QuotaExceededError' : 'ConstraintError',
      )
      expect(result.after).toEqual(result.before)
      expect(result.retried).toEqual(result.bundle)
    })
  }

  test('버전 1의 기록을 보존한 채 구조를 올리고, 완주한 판의 도장과 옹이와 업적을 채운다', async ({
    page,
  }) => {
    const result = await page.evaluate(
      async ([repositoryUrl, contractUrl, analysisUrl, topologyUrl]) => {
        const { IndexedDbRepository } = (await import(repositoryUrl!)) as RepositoryModule
        const { realGame, solving, turn } = (await import(contractUrl!)) as ContractModule
        const { analyzeGame } = (await import(analysisUrl!)) as AnalysisModule
        const { CLASSIC } = (await import(topologyUrl!)) as TopologyModule
        const NAME = 'version1'
        const done = <T>(request: IDBRequest<T>): Promise<T> =>
          new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })

        // 버전 1의 앱이 만들던 구조를 그대로 만든다.
        const opening = indexedDB.open(NAME, 1)
        opening.onupgradeneeded = () => {
          const games = opening.result.createObjectStore('games', { keyPath: 'id' })
          games.createIndex('activeSlot', 'activeSlot', { unique: true })
          games.createIndex('endedAt', 'endedAt')
          games.createIndex('byResult', ['mode', 'difficulty', 'status', 'endedAt'])
          opening.result.createObjectStore('events', { keyPath: ['gameId', 'seq'] })
          opening.result.createObjectStore('settings')
        }
        const old = await done(opening)
        const tx = old.transaction(['games', 'events', 'settings'], 'readwrite')
        const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString()
        const ring = [0.25, -0.25]
        // ID 순서와 완주한 순서를 다르게 한다. 마지막 판만 앞선 세 판보다 빠르다.
        const played = [['d', 900], ['c', 800], ['b', 700], ['a', 600]] as const
        const changes = played.map(([id, elapsedMs], i) => {
          const game = realGame(id, { puzzleId: `p-${id}`, startedAt: at(i) })
          const change = solving(game, at(10 + i), '2026-12-20', { elapsedMs, mistakes: i })
          const { activeSlot: _, ...rest } = game
          tx.objectStore('games').put({
            ...rest,
            ...change.progress,
            status: 'completed',
            revision: 1,
            snapshot: change.snapshot,
            updatedAt: change.updatedAt,
            endedAt: change.updatedAt,
            result: { ring },
          })
          for (const event of change.events) tx.objectStore('events').put({ ...event, gameId: id })
          return change
        })
        const { activeSlot: _, ...lost } = realGame('broken', { difficulty: 'medium' })
        const ended = { updatedAt: at(20), endedAt: at(20) }
        tx.objectStore('games').put({ ...lost, ...ended, status: 'completed', result: { ring } })
        tx.objectStore('events').put({ gameId: 'broken', seq: 1, at: 0, type: 'undo' })
        tx.objectStore('games').put({ ...lost, ...ended, id: 'quit', status: 'abandoned' })
        const live = realGame('live', { puzzleId: 'p-live', startedAt: at(30) })
        const liveTurn = turn('live', 0)
        tx.objectStore('games').put({ ...live, revision: 1, snapshot: liveTurn.snapshot })
        tx.objectStore('events').put({ ...liveTurn.events[0]!, gameId: 'live' })
        tx.objectStore('settings').put({ largeNotes: true, lastDifficulty: 'hard' }, 'default')
        await new Promise(resolve => (tx.oncomplete = resolve))
        old.close()

        const repository = new IndexedDbRepository(NAME)
        await repository.init()
        const everything = { from: '0000', to: '9999' }
        const [rings, first, active, broken, quit] = await Promise.all([
          repository.getRings(everything),
          repository.loadSession('d'),
          repository.loadSession('live'),
          repository.loadSession('broken'),
          repository.loadSession('quit'),
        ])
        const filled = await repository.exportBackupBundle(at(59))
        const again = new IndexedDbRepository(NAME)
        await again.init()
        const unchanged =
          JSON.stringify(await again.exportBackupBundle(at(59))) === JSON.stringify(filled)

        const change = changes[0]!
        const values = (text: string) => Array.from(text, Number)
        const expected = analyzeGame({
          givens: values(first!.game.givens),
          solution: values(change.snapshot.values),
          events: change.events,
          rules: CLASSIC,
        })
        // 새 저장소도 바로 쓸 수 있다.
        await repository.completeLesson('X_WING', at(40))
        await repository.saveTurn(turn('live', 1))
        return {
          rings: rings.map(r => [r.id, r.seals.noMistake, r.seals.beatMyPace, r.knotCount]),
          first: first!.game.result,
          expected,
          events: first!.events,
          saved: change.events,
          active: [active!.game.revision, active!.events.length, active!.game.activeSlot],
          broken: broken!.game.result,
          quit: quit!.game.status,
          unchanged,
          achievements: await repository.getAchievements(),
          played: await repository.listPlayedPuzzles('easy'),
          settings: await repository.loadSettings(),
          trail: (await repository.getTrail()).length,
          version: (await indexedDB.databases()).find(({ name }) => name === NAME)?.version,
        }
      },
      [REPOSITORY, CONTRACT, ANALYSIS, TOPOLOGY],
    )
    expect(result.version).toBe(2)
    const knots = result.expected.knots.length
    expect(result.rings).toEqual([
      ['d', true, null, knots],
      ['c', false, null, knots],
      ['b', false, null, knots],
      ['a', false, true, knots],
      ['broken', true, null, 0],
    ])
    expect(result.first).toEqual({
      ...result.expected,
      seals: { noHint: true, noMistake: true, beatMyPace: null },
    })
    expect(result.events).toEqual(result.saved)
    expect(result.active).toEqual([1, 1, 'classic'])
    // 다시 계산할 수 없는 판은 저장된 결만 남긴다.
    expect(result.broken).toEqual({
      ring: [0.25, -0.25],
      seals: { noHint: true, noMistake: true, beatMyPace: null },
      knots: [],
    })
    expect(result.quit).toBe('abandoned')
    expect(result.unchanged).toBe(true)
    const [start, end] = ['2026-12-20T00:10:00.000Z', '2026-12-20T00:20:00.000Z']
    expect(result.achievements).toEqual([
      { code: 'FIRST_STEP', unlockedAt: start, gameId: 'd' },
      { code: 'SPEED_BREEZE', unlockedAt: start, gameId: 'd' },
      { code: 'MENTAL_MATH', unlockedAt: end, gameId: 'broken' },
    ])
    expect(result.played).toEqual(['p-live', 'p-a', 'p-b', 'p-c', 'p-d'])
    expect(result.settings).toEqual({ largeNotes: true, lastDifficulty: 'hard' })
    expect(result.trail).toBe(1)
  })
})
