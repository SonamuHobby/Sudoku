import type { SoundName } from '../state/gameTypes.ts'

/** idle: 아직 소리를 낸 적이 없다. failed: 오디오를 열지 못했다. retry()로만 다시 시도한다 */
export type SoundStatus = 'idle' | 'ready' | 'failed'

interface Tone {
  wave: 'sine' | 'triangle'
  from: number
  /** 끝 주파수. 생략하면 from 그대로 */
  to?: number
  /** 시작까지 기다리는 시간(초) */
  at?: number
  attack: number
  decay: number
  gain: number
  lowpass?: number
}

const C4 = 261.63
const G4 = 392
const A4 = 440
const C5 = 523.25
const D5 = 587.33
const E5 = 659.25
const G5 = 783.99
const A5 = 880
const C6 = 1046.5

// 좁은 대역만 남기면 잡음이 1/3쯤으로 작아진다. 들리는 크기가 docs/05의 0.07이 되도록 키운 값이다.
const NOTE = { attack: 0.002, decay: 0.035, gain: 0.22, frequency: 2400, q: 3.5 }

/** 소리마다 울릴 음. 값은 docs/05 3.1. 메모는 잡음이라 여기에 없다. */
function tonesOf(name: Exclude<SoundName, 'note'>, units: number, random: () => number): Tone[] {
  switch (name) {
    case 'move':
      return [
        { wave: 'sine', from: 320, to: 260, attack: 0.002, decay: 0.028, gain: 0.04, lowpass: 900 },
      ]
    case 'place': {
      // 음높이를 조금씩 흔들어 같은 소리가 반복되는 느낌을 줄인다.
      const pitch = C5 * (1 + (random() * 2 - 1) * 0.015)
      return [
        { wave: 'triangle', from: pitch, attack: 0.003, decay: 0.085, gain: 0.11 },
        // 나무 막대를 두드렸을 때 잠깐 들리는 네 배 높이의 배음
        { wave: 'sine', from: pitch * 4, attack: 0.003, decay: 0.03, gain: 0.03 },
      ]
    }
    case 'erase':
      return [{ wave: 'sine', from: G4, to: C4, attack: 0.004, decay: 0.075, gain: 0.09 }]
    case 'unit':
      return [C5, E5, G5, ...(units > 1 ? [A5, C6] : [])].map((from, i) => ({
        wave: 'triangle',
        from,
        at: i * 0.055,
        attack: 0.006,
        decay: 0.24,
        gain: 0.16,
        lowpass: 2200,
      }))
    case 'hint':
      return [A4, D5].map((from, i) => ({
        wave: 'sine',
        from,
        at: i * 0.09,
        attack: 0.008,
        decay: 0.15,
        gain: 0.1,
      }))
    case 'conflict':
      return [196, 174.61].map((from, i) => ({
        wave: 'triangle',
        from,
        at: i * 0.07,
        attack: 0.004,
        decay: 0.11,
        gain: 0.13,
      }))
    case 'clear':
      // 뒤따르는 작은 메아리 두 번이 잔향 역할을 한다.
      return [
        [0, 1],
        [0.14, 0.3],
        [0.28, 0.12],
      ].flatMap(([delay, level]) =>
        [C5, D5, E5, G5, C6].map((from, i): Tone => ({
          wave: 'triangle',
          from,
          at: i * 0.065 + delay!,
          attack: 0.01,
          decay: 0.52,
          gain: 0.18 * level!,
          lowpass: 2600,
        })),
      )
  }
}

/** 한 번 낸 소리. 아직 울리지 않은 음도 들어 있다 */
interface Voice {
  out: GainNode
  sources: Set<AudioScheduledSourceNode>
}

interface Output {
  context: AudioContext
  input: AudioNode
  master: GainNode
}

/** 끊을 때 딱 소리가 나지 않게 줄이는 시간(초) */
const FADE = 0.008
const SILENT = 0.0001

export class SoundEngine {
  private output: Output | null = null
  private noise: AudioBuffer | null = null
  private readonly voices = new Set<Voice>()
  private readonly listeners = new Set<() => void>()
  private readonly createContext: () => AudioContext
  private readonly random: () => number
  private current: SoundStatus = 'idle'
  private muted = false
  private volume = 0.7

  constructor(createContext = () => new AudioContext(), random = Math.random) {
    this.createContext = createContext
    this.random = random
  }

  get status(): SoundStatus {
    return this.current
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 사용자 입력 안에서 부른다. 브라우저는 입력 전에 만든 오디오를 멈춰 둔다. */
  unlock(): void {
    if (this.audible()) this.open()
  }

  /** 여러 유닛을 함께 완성했으면 units로 알려 화음을 넓힌다. 실패해도 예외를 던지지 않는다. */
  play(name: SoundName, units = 1): void {
    if (!this.audible()) return
    const output = this.open()
    if (!output) return
    try {
      // 멈춰 있는 동안 쌓인 소리가 재개할 때 한꺼번에 울리지 않게 마지막 것만 남긴다.
      if (output.context.state !== 'running') this.cancelAll()
      this.schedule(output, name, units)
    } catch {
      this.fail()
    }
  }

  /** 울리는 소리와 예약한 소리를 모두 끊는다. 새 판, 일시정지, 화면을 떠날 때 부른다. */
  cancelAll(): void {
    if (!this.output) return
    const now = this.output.context.currentTime
    for (const { out, sources } of this.voices) {
      out.gain.setTargetAtTime(0, now, FADE)
      for (const source of sources) source.stop(now + FADE * 5)
    }
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return
    this.muted = muted
    this.level()
    if (muted) this.cancelAll()
  }

  /** 0~1 */
  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    this.level()
  }

  /** 오디오를 열지 못했을 때 설정 화면에서 다시 시도한다. */
  retry(): void {
    if (this.current === 'failed') this.report('idle')
    this.unlock()
  }

  private audible(): boolean {
    return !this.muted && this.volume > 0
  }

  private open(): Output | null {
    if (this.current === 'failed') return null
    try {
      this.output ??= this.build()
      const { context } = this.output
      if (context.state !== 'running') context.resume().catch(() => this.fail())
      this.report('ready')
      return this.output
    } catch {
      this.fail()
      return null
    }
  }

  private build(): Output {
    const context = this.createContext()
    const input = context.createDynamicsCompressor()
    input.threshold.value = -12
    input.ratio.value = 6
    const master = context.createGain()
    master.gain.value = this.volume
    // 압축기는 순간적인 합산을 다 막지 못하므로 0.7을 넘는 부분만 눌러 1.0에 닿지 않게 한다.
    const limiter = context.createWaveShaper()
    limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = i / 512 - 1
      const over = Math.max(0, Math.abs(x) - 0.7)
      return over ? Math.sign(x) * (0.7 + 0.25 * Math.tanh(over / 0.25)) : x
    })
    input.connect(master).connect(limiter).connect(context.destination)

    this.noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.05), context.sampleRate)
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = this.random() * 2 - 1
    return { context, input, master }
  }

  private level(): void {
    if (!this.output) return
    const { context, master } = this.output
    master.gain.cancelScheduledValues(context.currentTime)
    master.gain.setTargetAtTime(this.audible() ? this.volume : 0, context.currentTime, FADE)
  }

  private schedule({ context, input }: Output, name: SoundName, units: number): void {
    const out = context.createGain()
    out.connect(input)
    const voice: Voice = { out, sources: new Set() }
    this.voices.add(voice)
    const now = context.currentTime

    if (name === 'note') {
      const source = context.createBufferSource()
      source.buffer = this.noise
      this.sound(voice, source, now, NOTE, this.filter(context, 'bandpass', NOTE.frequency, NOTE.q))
      return
    }
    for (const tone of tonesOf(name, units, this.random)) {
      const start = now + (tone.at ?? 0)
      const source = context.createOscillator()
      source.type = tone.wave
      source.frequency.setValueAtTime(tone.from, start)
      if (tone.to) {
        source.frequency.exponentialRampToValueAtTime(tone.to, start + tone.attack + tone.decay)
      }
      const filter = tone.lowpass && this.filter(context, 'lowpass', tone.lowpass)
      this.sound(voice, source, start, tone, filter || undefined)
    }
  }

  private filter(context: AudioContext, type: BiquadFilterType, at: number, q?: number) {
    const filter = context.createBiquadFilter()
    filter.type = type
    filter.frequency.value = at
    if (q) filter.Q.value = q
    return filter
  }

  /** 음 하나를 이어 붙이고 예약한다. 끝나면 쓴 노드를 모두 떼어 낸다. */
  private sound(
    voice: Voice,
    source: AudioScheduledSourceNode,
    start: number,
    { attack, decay, gain }: { attack: number; decay: number; gain: number },
    filter?: BiquadFilterNode,
  ): void {
    const envelope = voice.out.context.createGain()
    envelope.gain.setValueAtTime(SILENT, start)
    envelope.gain.exponentialRampToValueAtTime(gain, start + attack)
    envelope.gain.exponentialRampToValueAtTime(SILENT, start + attack + decay)
    const nodes: AudioNode[] = filter ? [source, filter, envelope] : [source, envelope]
    nodes.reduce((from, to) => from.connect(to))
    envelope.connect(voice.out)

    voice.sources.add(source)
    source.onended = () => {
      for (const node of nodes) node.disconnect()
      voice.sources.delete(source)
      if (voice.sources.size) return
      voice.out.disconnect()
      this.voices.delete(voice)
    }
    source.start(start)
    source.stop(start + attack + decay + 0.01)
  }

  private fail(): void {
    // 고장 난 컨텍스트는 버리고, 다시 시도할 때 새로 만든다.
    this.output?.context.close().catch(() => {})
    this.output = null
    this.voices.clear()
    this.report('failed')
  }

  private report(status: SoundStatus): void {
    if (this.current === status) return
    this.current = status
    for (const listener of this.listeners) listener()
  }
}

export const soundEngine = new SoundEngine()
