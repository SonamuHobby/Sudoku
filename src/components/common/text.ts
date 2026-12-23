import {
  type ChallengeMode,
  isChallenge,
  periodEnd,
  periodStart,
  type Track,
} from '../../engine/seed.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { Difficulty, TechniqueCode } from '../../engine/types.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { GameMode, TrailStep } from '../../storage/types.ts'

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

export const GRADE: Record<Difficulty, { name: string; description: string }> = {
  easy: { name: '초급', description: '한 칸씩 차분히 채우는 단계입니다.' },
  medium: { name: '중급', description: '줄 전체를 훑어야 다음 칸이 보입니다.' },
  hard: { name: '상급', description: '쌍과 교차 소거로 옹이를 넘는 단계입니다.' },
  expert: { name: '전문가', description: 'X-윙과 XY-윙이 필요한 옹이가 있습니다.' },
  master: { name: '마스터', description: '소드피시와 컬러링까지 써야 끝까지 풀립니다.' },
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
  return [h && `${h}시간`, m && `${m}분`, (s || total === 0) && `${s}초`].filter(Boolean).join(' ')
}

export const cellName = (cell: number): string => `${Math.floor(cell / 9) + 1}행 ${(cell % 9) + 1}열`

const TRAIL_STEP: Record<TrailStep, string> = { board1: '첫째 판', board2: '둘째 판', gate: '관문' }

/** 2026-12-23 → 12월 23일 */
export function dayText(date: string): string {
  const [, month, day] = date.split('-').map(Number)
  return `${month}월 ${day}일`
}

/** 오늘 오후 2:10, 12월 22일 오전 9:05 */
export function momentText(iso: string): string {
  const at = new Date(iso)
  const date = localDateOf(at)
  const time = at.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
  return `${date === localDateOf(new Date()) ? '오늘' : dayText(date)} ${time}`
}

export const CHALLENGE_NAME: Record<ChallengeMode, string> = {
  daily: '오늘의 도전',
  weekly: '주간 도전',
  monthly: '월간 도전',
}

/** 도전 기간. 12월 23일, 12월 20일~26일, 12월 27일~1월 2일, 12월 */
export function periodText(date: string, track: Track): string {
  const start = periodStart(date, track)
  if (track === 'month') return `${Number(start.slice(5, 7))}월`
  if (track !== 'week') return dayText(start)
  const end = periodEnd(date, track)
  const sameMonth = start.slice(0, 7) === end.slice(0, 7)
  return `${dayText(start)}~${sameMonth ? `${Number(end.slice(8))}일` : dayText(end)}`
}

/** 도전을 풀 수 있는 날이 얼마나 남았는지. 3일 남음, 오늘까지 */
export function daysLeftText(today: string, track: Track): string {
  const days = (Date.parse(periodEnd(today, track)) - Date.parse(today)) / 86_400_000
  return days ? `${days}일 남음` : '오늘까지'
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
    const name = `${CHALLENGE_NAME[mode]} ${grade}`
    const isNow = today !== undefined && periodStart(today, track) === dailyDate
    return isNow ? name : `${periodText(dailyDate, track)} ${name}`
  }
  if (mode === 'trail' && technique && trailStep) {
    return `${techniqueOf(technique).name} ${TRAIL_STEP[trailStep]}`
  }
  if (mode === 'custom') return `가져온 문제 ${grade}`
  if (mode === 'diagonal') return `대각선 ${grade}`
  if (mode === 'killer') return `킬러 ${grade}`
  return grade
}
