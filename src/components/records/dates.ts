import { useEffect, useState } from 'react'
import { locale } from '../../i18n/index.ts'
import { localDateOf } from '../../storage/stats.ts'

/** 날짜만 있는 문자열은 UTC 자정으로 읽히므로 적을 때도 UTC로 적는다. */
function dateFormat(options: Intl.DateTimeFormatOptions): (date: string) => string {
  const format = new Intl.DateTimeFormat(locale(), { ...options, timeZone: 'UTC' })
  return date => format.format(new Date(date))
}

/** 2026-12-23 → 수 */
export const weekdayText = dateFormat({ weekday: 'short' })
/** 23일 수요일 */
export const dayInMonthText = dateFormat({ day: 'numeric', weekday: 'long' })
/** 12월 23일 수요일 */
export const fullDayText = dateFormat({ month: 'long', day: 'numeric', weekday: 'long' })
/** 2026년 12월 23일 */
export const yearDayText = dateFormat({ year: 'numeric', month: 'long', day: 'numeric' })
/** 2026-12 → 2026년 12월 */
export const yearMonthText = dateFormat({ year: 'numeric', month: 'long' })
/** 2026-12 → 12월 */
export const monthText = dateFormat({ month: 'long' })
/** 2026 → 2026년 */
export const yearText = dateFormat({ year: 'numeric' })

/** 2026-12, -1 → 2026-11 */
export function shiftMonth(yearMonth: string, months: number): string {
  const [year, month] = yearMonth.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7)
}

/** 그 달의 모든 날짜 */
export function datesOf(yearMonth: string): string[] {
  const [year, month] = yearMonth.split('-').map(Number) as [number, number]
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Array.from({ length: count }, (_, i) => `${yearMonth}-${String(i + 1).padStart(2, '0')}`)
}

/** 오늘의 현지 날짜. 창을 켜 둔 채 자정을 넘기거나, 가려져 있던 창이 다시 보이면 새로 확인한다. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDateOf(new Date()))
  useEffect(() => {
    const check = (): void => setToday(localDateOf(new Date()))
    const now = new Date()
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = setTimeout(check, midnight.getTime() - now.getTime() + 500)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [today])
  return today
}
