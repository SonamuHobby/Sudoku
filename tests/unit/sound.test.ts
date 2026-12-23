import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SoundEngine } from '../../src/audio/soundEngine.ts'
import type { SoundName } from '../../src/state/gameTypes.ts'

const NAMES: SoundName[] = ['move', 'place', 'note', 'erase', 'unit', 'hint', 'conflict', 'clear']

const param = () => ({
  value: 0,
  setValueAtTime: vi.fn(),
  setTargetAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
})

class FakeNode {
  connected = new Set<FakeNode>()
  disconnected = false
  startAt = Infinity
  stopAt = Infinity
  onended: (() => void) | null = null
  type = ''
  buffer: unknown = null
  curve = new Float32Array()
  gain = param()
  frequency = param()
  Q = param()
  threshold = param()
  ratio = param()
  context: FakeContext

  constructor(context: FakeContext) {
    this.context = context
  }
  connect(to: FakeNode): FakeNode {
    this.connected.add(to)
    return to
  }
  disconnect(): void {
    this.disconnected = true
  }
  start(at: number): void {
    this.startAt = at
  }
  stop(at: number): void {
    this.stopAt = at
  }
}

class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'running'
  sampleRate = 48_000
  currentTime = 0
  destination = new FakeNode(this)
  gains: FakeNode[] = []
  filters: FakeNode[] = []
  sources: FakeNode[] = []
  compressors: FakeNode[] = []
  shapers: FakeNode[] = []
  resume = vi.fn(() => Promise.resolve())
  close = vi.fn(() => Promise.resolve())

  private add(list: FakeNode[]): FakeNode {
    const node = new FakeNode(this)
    list.push(node)
    return node
  }
  createGain = () => this.add(this.gains)
  createBiquadFilter = () => this.add(this.filters)
  createOscillator = () => this.add(this.sources)
  createBufferSource = () => this.add(this.sources)
  createDynamicsCompressor = () => this.add(this.compressors)
  createWaveShaper = () => this.add(this.shapers)
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) })

  /** 시각을 옮기고 그때까지 끝난 소리를 끝낸다 */
  advance(to: number): void {
    this.currentTime = to
    for (const source of this.sources) {
      if (source.stopAt > to) continue
      const ended = source.onended
      source.onended = null
      ended?.()
    }
  }
  /** 아직 떼어 내지 않은 일회성 노드. 압축기와 마스터는 계속 남는다 */
  get live(): number {
    return [...this.gains.slice(1), ...this.filters, ...this.sources].filter(n => !n.disconnected)
      .length
  }
}

let contexts: FakeContext[]
let engine: SoundEngine
const context = () => contexts[0]!

beforeEach(() => {
  contexts = []
  engine = new SoundEngine(
    () => {
      const made = new FakeContext()
      contexts.push(made)
      return made as unknown as AudioContext
    },
    () => 0.5,
  )
})

describe('오디오 열기', () => {
  it('소리를 내기 전에는 만들지 않고, 여러 번 눌러도 하나만 쓴다', () => {
    expect(contexts).toHaveLength(0)
    expect(engine.status).toBe('idle')
    for (let i = 0; i < 20; i++) {
      engine.unlock()
      engine.play('place')
    }
    expect(contexts).toHaveLength(1)
    expect(engine.status).toBe('ready')
  })

  it('압축기, 마스터, 상한 순으로 이어 출력한다', () => {
    engine.unlock()
    const [compressor] = context().compressors
    expect(compressor!.threshold.value).toBe(-12)
    expect(compressor!.ratio.value).toBe(6)
    const [master] = context().gains
    expect(compressor!.connected.has(master!)).toBe(true)
    const [limiter] = context().shapers
    expect(master!.connected.has(limiter!)).toBe(true)
    expect(limiter!.connected.has(context().destination)).toBe(true)
    // 작은 소리는 그대로 지나고, 아무리 커도 1.0에 닿지 않는다.
    const { curve } = limiter!
    expect(curve[512 + 256]).toBeCloseTo(0.5)
    expect(curve.at(-1)).toBeLessThan(0.95)
    expect(curve[0]).toBeGreaterThan(-0.95)
  })

  it('멈춰 있으면 재개를 부르고, 밀린 소리는 마지막 하나만 남긴다', () => {
    engine.unlock()
    context().state = 'suspended'
    engine.play('hint')
    engine.play('erase')
    expect(context().resume).toHaveBeenCalled()
    const [first, second, last] = context().sources
    expect(first!.stopAt).toBeLessThan(0.05)
    expect(second!.stopAt).toBeLessThan(0.05)
    expect(last!.stopAt).toBeGreaterThan(0.05)
  })

  it('만들지 못해도 예외 없이 알리고, 다시 시도할 때만 새로 만든다', () => {
    let broken = true
    const create = vi.fn(() => {
      if (broken) throw new Error('오디오 장치 없음')
      return new FakeContext() as unknown as AudioContext
    })
    engine = new SoundEngine(create)
    const listener = vi.fn()
    engine.subscribe(listener)
    engine.unlock()
    engine.play('place')
    engine.play('unit', 3)
    expect(engine.status).toBe('failed')
    expect(create).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledTimes(1)

    broken = false
    engine.retry()
    expect(engine.status).toBe('ready')
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('재개를 거절당하거나 쓰는 도중 고장 나도 예외가 없고, 다시 시도하면 새로 연다', async () => {
    engine.unlock()
    context().state = 'suspended'
    context().resume.mockRejectedValueOnce(new Error('재개 거절'))
    engine.play('place')
    await Promise.resolve()
    await Promise.resolve()
    expect(engine.status).toBe('failed')
    engine.retry()
    expect(contexts).toHaveLength(2)

    contexts[1]!.createOscillator = () => {
      throw new Error('닫힌 컨텍스트')
    }
    expect(() => engine.play('place')).not.toThrow()
    expect(engine.status).toBe('failed')
    expect(contexts[1]!.close).toHaveBeenCalled()
  })
})

describe('음소거와 음량', () => {
  it.each(NAMES)('음소거 중에는 %s 소리의 노드를 하나도 만들지 않는다', name => {
    engine.setMuted(true)
    engine.unlock()
    engine.play(name, 3)
    expect(contexts).toHaveLength(0)

    engine.setMuted(false)
    engine.unlock()
    engine.setMuted(true)
    engine.play(name, 3)
    expect(context().sources).toHaveLength(0)
    // 마스터 하나뿐이다.
    expect(context().gains).toHaveLength(1)
  })

  it('음소거하면 마스터를 바로 낮추고 예약한 소리를 끊는다', () => {
    engine.play('clear')
    engine.setMuted(true)
    const [master] = context().gains
    expect(master!.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, expect.any(Number))
    expect(Math.max(...context().sources.map(source => source.stopAt))).toBeLessThan(0.05)
    engine.setMuted(false)
    expect(master!.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.7, 0, expect.any(Number))
  })

  it('음량은 0~1로 자르고, 0이면 소리를 예약하지 않는다', () => {
    engine.play('move')
    const [master] = context().gains
    engine.setVolume(3)
    expect(master!.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, expect.any(Number))
    engine.setVolume(0)
    engine.play('place')
    expect(context().sources).toHaveLength(1)
  })
})

describe('예약과 정리', () => {
  it('취소하면 아직 울리지 않은 음이 시작하기 전에 멈춘다', () => {
    engine.play('clear')
    const waiting = context().sources.filter(source => source.startAt > 0.05)
    expect(waiting.length).toBeGreaterThan(5)
    engine.cancelAll()
    for (const source of waiting) expect(source.stopAt).toBeLessThan(source.startAt)
  })

  it.each(NAMES)('%s 소리가 끝나면 쓴 노드를 모두 떼어 낸다', name => {
    engine.play(name, 3)
    expect(context().live).toBeGreaterThan(0)
    context().advance(3)
    expect(context().live).toBe(0)
  })

  it('취소한 소리도 떼어 낸다', () => {
    for (let i = 0; i < 30; i++) engine.play('unit', 3)
    engine.cancelAll()
    context().advance(0.05)
    expect(context().live).toBe(0)
  })

  it('여러 유닛을 함께 완성하면 한 화음에 두 음을 더한다', () => {
    engine.play('unit', 1)
    expect(context().sources).toHaveLength(3)
    engine.play('unit', 3)
    expect(context().sources).toHaveLength(3 + 5)
  })
})
