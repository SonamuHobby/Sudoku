import {
  type ChallengeMode,
  isChallenge,
  periodEnd,
  periodStart,
  type Track,
} from '../../engine/seed.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { Difficulty, TechniqueCode } from '../../engine/types.ts'
import { locale, t } from '../../i18n/index.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { GameMode, TrailStep } from '../../storage/types.ts'

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

const gradeOf = (difficulty: Difficulty) => ({
  name: t(`grade.${difficulty}.name`),
  description: t(`grade.${difficulty}.description`),
})
export const GRADE: Record<Difficulty, { name: string; description: string }> = {
  easy: gradeOf('easy'),
  medium: gradeOf('medium'),
  hard: gradeOf('hard'),
  expert: gradeOf('expert'),
  master: gradeOf('master'),
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** 18:42, 1:02:05 */
export function clockText(ms: number): string {
  const total = Math.floor(ms / 1000)
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** 31분 8초, 1시간 2분 5초 */
export function durationText(ms: number): string {
  const total = Math.floor(ms / 1000)
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
  const units = `${h ? 'h' : ''}${m ? 'm' : ''}${s || !total ? 's' : ''}` as
    | `h${'' | 'm'}${'' | 's'}`
    | `m${'' | 's'}`
    | 's'
  return t(`date.duration.${units}`, { h, m, s })
}

export const cellName = (cell: number): string =>
  t('common.cell', { row: Math.floor(cell / 9) + 1, column: (cell % 9) + 1 })

// 날짜만 있는 문자열은 UTC 자정으로 읽힌다.
const DAY = new Intl.DateTimeFormat(locale(), { month: 'long', day: 'numeric', timeZone: 'UTC' })
const MONTH = new Intl.DateTimeFormat(locale(), { month: 'long', timeZone: 'UTC' })

/** 2026-12-23 → 12월 23일 */
export const dayText = (date: string): string => DAY.format(new Date(date))

/** 오늘 오후 2:10, 12월 22일 오전 9:05 */
export function momentText(iso: string): string {
  const at = new Date(iso)
  const date = localDateOf(at)
  const time = at.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  return date === localDateOf(new Date())
    ? t('date.todayAt', { time })
    : t('date.dayAt', { day: dayText(date), time })
}

export const CHALLENGE_NAME: Record<ChallengeMode, string> = {
  daily: t('game.challenge.daily'),
  weekly: t('game.challenge.weekly'),
  monthly: t('game.challenge.monthly'),
}

/** 도전 기간. 12월 23일, 12월 20일~26일, 12월 27일~1월 2일, 12월 */
export function periodText(date: string, track: Track): string {
  const first = periodStart(date, track)
  if (track === 'month') return MONTH.format(new Date(first))
  const start = dayText(first)
  if (track !== 'week') return start
  const end = periodEnd(date, track)
  return first.slice(0, 7) === end.slice(0, 7)
    ? t('date.weekInMonth', { start, endDay: Number(end.slice(8)) })
    : t('date.weekAcrossMonths', { start, end: dayText(end) })
}

/** 도전을 풀 수 있는 날이 얼마나 남았는지. 3일 남음, 오늘까지 */
export function daysLeftText(today: string, track: Track): string {
  const days = (Date.parse(periodEnd(today, track)) - Date.parse(today)) / 86_400_000
  return days ? t('date.daysLeft', { count: days }) : t('date.lastDay')
}

interface Titled {
  mode: GameMode
  difficulty: Difficulty
  dailyDate?: string
  track?: Track
  technique?: TechniqueCode
  trailStep?: TrailStep
}

/**
 * 판을 부르는 이름. 상급, 12월 23일 오늘의 도전 상급, X-윙 관문, 대각선 상급.
 * today를 주면 그날이 들어 있는 도전은 기간을 빼고 부른다(주간 도전 전문가).
 */
export function gameTitle(game: Titled, today?: string): string {
  const { mode, difficulty, dailyDate, track, technique, trailStep } = game
  const grade = GRADE[difficulty].name
  if (isChallenge(mode) && dailyDate && track) {
    const challenge = CHALLENGE_NAME[mode]
    const isNow = today !== undefined && periodStart(today, track) === dailyDate
    return isNow
      ? t('game.currentChallenge', { challenge, grade })
      : t('game.pastChallenge', { period: periodText(dailyDate, track), challenge, grade })
  }
  if (mode === 'trail' && technique && trailStep) {
    return t(`game.trail.${trailStep}`, { technique: techniqueOf(technique).name })
  }
  if (mode === 'custom') return t('game.custom', { grade })
  if (mode === 'diagonal') return t('game.diagonal', { grade })
  if (mode === 'killer') return t('game.killer', { grade })
  return grade
}
