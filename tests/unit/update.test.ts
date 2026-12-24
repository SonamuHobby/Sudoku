import { globSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoundUpdate } from '../../src/platform/updater.ts'
import { type BlockedClose, onCloseRequest } from '../../src/platform/index.ts'
import { createUpdate, isNewer, notesIn, type UpdateMemo } from '../../src/state/createUpdate.ts'

const HOUR = 60 * 60_000
const NEXT: FoundUpdate = { version: '1.0.12', notes: '{"ko":"고쳤습니다","en":"Fixed"}' }

function pc(memo: Partial<UpdateMemo> = {}, version = '1.0.9') {
  let time = 0
  const saved: UpdateMemo = { auto: true, version, ...memo }
  const log: string[] = []
  const answers = {
    check: async (): Promise<FoundUpdate | null> => NEXT,
    download: async (): Promise<void> => undefined,
    install: async (): Promise<void> => undefined,
    save: async (): Promise<boolean> => true,
  }
  const { store, closing } = createUpdate({
    updater: {
      version: async () => version,
      check: () => (log.push('check'), answers.check()),
      download: () => (log.push('download'), answers.download()),
      install: restart => (log.push(restart ? 'restart' : 'quit'), answers.install()),
    },
    memory: { read: () => ({ ...saved }), write: next => void Object.assign(saved, next) },
    save: () => (log.push('save'), answers.save()),
    now: () => time,
  })
  return { log, answers, saved, closing, state: store.getState, pass: (ms: number) => (time += ms) }
}

describe('새 버전 확인', () => {
  it('켜면 뒤에서 받아 두기만 하고, 스스로 설치하지 않는다', async () => {
    const { state, log } = pc()
    await state().start()
    expect(log).toEqual(['check', 'download'])
    expect(state()).toMatchObject({ step: 'ready', next: NEXT, result: null })
  })

  it('6시간마다 확인하고, 받아 둔 것이 있으면 더 확인하지 않는다', async () => {
    const { state, log, answers, pass } = pc()
    answers.check = async () => null
    await state().start()
    pass(6 * HOUR - 1)
    await state().tick()
    expect(log).toEqual(['check'])
    pass(1)
    answers.check = async () => NEXT
    await state().tick()
    expect(log).toEqual(['check', 'check', 'download'])
    pass(6 * HOUR)
    await state().tick()
    expect(log).toHaveLength(3)
  })

  it('인터넷이 없거나 내려받다 끊기면 말없이 넘기고 다음 차례에 다시 본다', async () => {
    const { state, log, answers, closing } = pc()
    answers.check = () => Promise.reject('offline')
    await state().start()
    expect(state()).toMatchObject({ step: 'idle', next: null, result: null })
    answers.check = async () => NEXT
    answers.download = () => Promise.reject('offline')
    await state().tick()
    expect(state()).toMatchObject({ step: 'idle', next: null, result: null })
    expect(closing()).toBeNull()
    answers.download = async () => undefined
    await state().tick()
    expect(state().step).toBe('ready')
    expect(log).toEqual(['check', 'check', 'download', 'check', 'download'])
  })

  it('서명이 틀린 파일은 설치하지 않고, 6시간 동안 다시 받지 않는다', async () => {
    const { state, log, answers, closing, pass } = pc()
    answers.download = () => Promise.reject('failed')
    await state().start()
    await state().tick()
    expect(state()).toMatchObject({ step: 'idle', next: null, result: null })
    expect(closing()).toBeNull()
    pass(6 * HOUR)
    await state().tick()
    expect(log).toEqual(['check', 'download', 'check', 'download'])
  })

  it('자동 업데이트를 끄면 직접 누를 때만 확인하고, 끌 때 설치하지 않는다', async () => {
    const { state, log, saved, closing } = pc({ auto: false })
    await state().start()
    expect(log).toEqual([])
    await state().check()
    expect(state().step).toBe('ready')
    expect(closing()).toBeNull()
    state().setAuto(true)
    expect(saved).toEqual({ auto: true, version: '1.0.9' })
    await closing()!()
    expect(log.at(-1)).toBe('quit')
    state().setAuto(false)
    expect(closing()).toBeNull()
  })

  it('직접 확인하면 결과를 알리고, 저절로 확인하는 중이면 그것을 함께 기다린다', async () => {
    const { state, log, answers } = pc()
    let answer: (none: null) => void
    answers.check = () => new Promise(resolve => (answer = resolve))
    const started = state().start()
    await vi.waitFor(() => expect(state().step).toBe('checking'))
    const asked = state().check()
    answer!(null)
    await Promise.all([started, asked])
    expect(log).toEqual(['check'])
    expect(state().result).toBe('latest')
    answers.check = () => Promise.reject('offline')
    await state().check()
    expect(state().result).toBe('offline')
    answers.check = () => Promise.reject('failed')
    await state().check()
    expect(state().result).toBe('failed')
  })
})

describe('지금 업데이트', () => {
  it('저장한 다음에 설치하고 다시 켠다', async () => {
    const { state, log } = pc()
    await state().start()
    await state().updateNow()
    expect(log.slice(2)).toEqual(['save', 'restart'])
  })

  it('저장하지 못했거나 게임이 하나 더 켜져 있으면 설치하지 않고 까닭을 알린다', async () => {
    const { state, log, answers } = pc()
    await state().start()
    answers.save = async () => false
    await state().updateNow()
    expect(log.slice(2)).toEqual(['save'])
    expect(state()).toMatchObject({ step: 'ready', problem: 'unsaved' })
    answers.save = async () => true
    answers.install = () => Promise.reject('busy')
    await state().updateNow()
    expect(state()).toMatchObject({ step: 'ready', problem: 'busy' })
  })

  it('받아 둔 것이 없으면 확인해 받은 뒤 설치하고, 새 버전이 없으면 그만둔다', async () => {
    const { state, log, answers } = pc({ auto: false })
    answers.check = async () => null
    await state().updateNow()
    expect(state()).toMatchObject({ step: 'idle', result: 'latest' })
    answers.check = async () => NEXT
    await state().updateNow()
    expect(log).toEqual(['check', 'check', 'download', 'save', 'restart'])
  })
})

describe('업데이트한 뒤', () => {
  it('번호가 올라간 첫 실행에만 알린다', async () => {
    const first = pc({ version: '1.0.9' }, '1.0.12')
    await first.state().start()
    expect(first.state()).toMatchObject({ updated: true, version: '1.0.12' })
    expect(first.saved.version).toBe('1.0.12')
    first.state().acknowledge()
    expect(first.state().updated).toBe(false)
    for (const before of ['1.0.12', '1.1.0', null]) {
      const { state } = pc({ version: before }, '1.0.12')
      await state().start()
      expect(state().updated, String(before)).toBe(false)
    }
  })

  it('번호는 글자가 아니라 수로 견준다', () => {
    expect(isNewer('1.0.12', '1.0.9')).toBe(true)
    expect(isNewer('1.1.0', '1.0.99')).toBe(true)
    expect(isNewer('1.0.9', '1.0.12')).toBe(false)
    expect(isNewer('1.0.9', '1.0.9')).toBe(false)
  })

  it('달라진 점은 지금 언어로, 없으면 영어로, 나누지 않은 글이면 그대로 보인다', () => {
    expect(notesIn('ko', NEXT.notes)).toBe('고쳤습니다')
    expect(notesIn('ja', NEXT.notes)).toBe('Fixed')
    for (const plain of ['그냥 <b>글</b>', '{"ko":"한국어만"}', 'null', '12']) {
      expect(notesIn('ja', plain)).toBe(plain)
    }
  })
})

const fake = vi.hoisted(() => ({
  log: [] as string[],
  settled: 'saved',
  close: null as ((event: { preventDefault(): void }) => Promise<void>) | null,
}))
vi.mock('../../src/state/stores.ts', () => ({
  useGameStore: {
    getState: () => ({ settle: async () => fake.settled, heartbeat() {}, retrySave() {} }),
  },
}))
vi.mock('../../src/state/update.ts', () => ({
  lastUpdate: () => async () => void fake.log.push('install'),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    hide: async () => void fake.log.push('hide'),
    destroy: async () => void fake.log.push('destroy'),
    onCloseRequested: async (handler: typeof fake.close) => {
      fake.close = handler
      return () => undefined
    },
  }),
}))

describe('게임을 끌 때', () => {
  let blocked: BlockedClose | null
  const listen = (last?: () => Promise<unknown>) => onCloseRequest(close => (blocked = close), last)
  beforeEach(() => {
    vi.stubGlobal('isTauri', true)
    Object.assign(fake, { log: [], settled: 'saved' })
    blocked = null
  })

  it('판과 계정을 저장한 다음에 설치하고, 계정에 저장하지 못했어도 설치한다', async () => {
    await listen(async () => {
      fake.log.push('sync')
      throw new Error('끊김')
    })
    await fake.close!({ preventDefault: () => fake.log.push('stay') })
    expect(fake.log).toEqual(['sync', 'hide', 'install'])
  })

  it('저장하지 못하면 설치하지 않는다. 저장하지 않고 닫아도, 다시 저장하지 못해도 그렇다', async () => {
    await listen()
    fake.settled = 'failed'
    await fake.close!({ preventDefault: () => fake.log.push('stay') })
    expect(await blocked!.retry()).toBe(false)
    await blocked!.discard()
    expect(fake.log).toEqual(['stay', 'destroy'])
  })

  it('다시 저장해서 되면 설치한다', async () => {
    await listen()
    fake.settled = 'failed'
    await fake.close!({ preventDefault: () => fake.log.push('stay') })
    fake.settled = 'saved'
    expect(await blocked!.retry()).toBe(true)
    expect(fake.log).toEqual(['stay', 'hide', 'install', 'destroy'])
  })
})

it('새 버전 안내는 첫 화면에만 둔다', () => {
  const users = globSync('src/**/*.tsx')
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => /<UpdateNotice\b/.test(readFileSync(file, 'utf8')))
  expect(users.filter(file => file !== 'src/components/home/HomeView.tsx')).toEqual([])
})
