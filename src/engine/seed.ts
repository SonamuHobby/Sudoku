import type { Difficulty } from './types.ts'

export const GENERATOR_VERSION = 'v1'
export type PuzzleKind = 'classic' | 'diagonal' | 'killer'
/** 오늘의 도전 두 가지와 주간, 월간 도전 */
export type Track = 'standard' | 'easy' | 'week' | 'month'
export type ChallengeMode = 'daily' | 'weekly' | 'monthly'

/** 화면에 늘어놓는 순서 */
export const TRACKS: readonly Track[] = ['standard', 'easy', 'week', 'month']
export const DAY_TRACKS: readonly Track[] = ['standard', 'easy']

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

export type Seed =
  | { type: 'free'; kind: PuzzleKind; difficulty: Difficulty; nonce: string }
  | { type: 'daily'; kind: 'classic'; date: string; track: Track; difficulty: Difficulty }

export const freeSeed = (kind: PuzzleKind, difficulty: Difficulty, nonce: string): string =>
  `${GENERATOR_VERSION}:free:${kind}:${difficulty}:${nonce}`

export const challengeMode = (track: Track): ChallengeMode =>
  track === 'week' ? 'weekly' : track === 'month' ? 'monthly' : 'daily'

export const isChallenge = (mode: string): mode is ChallengeMode =>
  mode === 'daily' || mode === 'weekly' || mode === 'monthly'

/** 날짜 문자열은 UTC 자정으로 읽어 기기의 시간대와 상관없이 셈한다. */
const isoDay = (year: number, month: number, day: number): string =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
const partsOf = (date: string): [year: number, month: number, day: number] => {
  const at = new Date(date)
  return [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()]
}

/** 그 날짜가 들어 있는 도전 기간의 첫날. 주는 달력 한 줄과 같게 일요일에 시작한다. */
export function periodStart(date: string, track: Track): string {
  const [year, month, day] = partsOf(date)
  if (track === 'week') return isoDay(year, month, day - new Date(date).getUTCDay())
  return track === 'month' ? isoDay(year, month, 1) : date
}

/** 도전 기간의 마지막 날 */
export function periodEnd(date: string, track: Track): string {
  const [year, month, day] = partsOf(periodStart(date, track))
  if (track === 'week') return isoDay(year, month, day + 6)
  return track === 'month' ? isoDay(year, month + 1, 0) : date
}

/**
 * 월·화 중급, 수·목·금 상급, 토·일 전문가. 초급 트랙은 언제나 초급이다.
 * 주간 도전은 전문가, 월간 도전은 마스터다.
 */
export function dailyDifficulty(date: string, track: Track): Difficulty {
  if (track === 'easy') return 'easy'
  if (track === 'week') return 'expert'
  if (track === 'month') return 'master'
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return day === 1 || day === 2 ? 'medium' : day === 0 || day === 6 ? 'expert' : 'hard'
}

/** 같은 기간의 날짜는 모두 같은 시드가 된다. */
export const dailySeed = (date: string, track: Track): string =>
  `${GENERATOR_VERSION}:daily:classic:${periodStart(date, track)}:${track}:${dailyDifficulty(date, track)}`

export type ParsedSeed =
  | { status: 'ok'; seed: Seed }
  /** 형식은 맞지만 이 앱이 만들 수 없는 버전 */
  | { status: 'unsupported'; version: string }
  | { status: 'invalid' }

/** 2월 30일은 Date가 3월 2일로 넘기므로 되돌려 써 보고 같은지 확인한다. */
function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const time = Date.parse(date)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date)
}

/** 공유받은 코드를 해석한다. 버전이 다르면 만들지 않고 그렇다고 알린다. */
export function parseSeed(text: string): ParsedSeed {
  const parts = text.trim().split(':')
  const version = parts[0]!
  if (!/^v\d+$/.test(version) || parts.length < 5) return { status: 'invalid' }
  if (version !== GENERATOR_VERSION) return { status: 'unsupported', version }
  const [, type, kind] = parts
  if (type === 'free' && parts.length === 5) {
    const [difficulty, nonce] = [parts[3] as Difficulty, parts[4]!]
    const known = kind === 'classic' || kind === 'diagonal' || kind === 'killer'
    if (known && LEVELS.includes(difficulty) && /^[0-9a-z]{1,16}$/.test(nonce)) {
      return { status: 'ok', seed: { type, kind, difficulty, nonce } }
    }
  }
  if (type === 'daily' && kind === 'classic' && parts.length === 6) {
    const [date, track] = [parts[3]!, parts[4] as Track]
    // 기간의 첫날이 아닌 날짜로 적은 주간, 월간 시드도 여기서 걸러진다.
    if (isRealDate(date) && TRACKS.includes(track) && dailySeed(date, track) === text.trim()) {
      return { status: 'ok', seed: { type, kind, date, track, difficulty: parts[5] as Difficulty } }
    }
  }
  return { status: 'invalid' }
}
