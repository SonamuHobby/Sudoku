import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import type { RingRecord } from '../../storage/types.ts'
import { dayText, durationText } from '../common/text.ts'
import { TreeRings } from '../rings/TreeRings.tsx'
import { monthText, weekdayText, yearText } from './dates.ts'
import { endDate, helpText, ringLines, rowTitle } from './ringText.ts'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

/** 다시 보기로 들어간 판. 돌아왔을 때 보던 해와 줄로 되돌린다. */
let lastOpened: string | null = null

const loadRings = (): Promise<RingRecord[]> => repository.getRings({ from: '0000', to: '9999' })

/** 나무 그림과 같은 내용을 해마다 한 줄씩 적은 목록 */
export function RingList() {
  const { data, failed, retry } = useRecord(loadRings)
  if (failed) return <Unread onRetry={retry} />
  if (!data) return null
  if (!data.length) {
    return <p className="empty">{t('records.rings.empty')}</p>
  }
  return <Years rings={data} />
}

function Years({ rings }: { rings: readonly RingRecord[] }) {
  const years = useMemo(
    () => [...new Set(rings.map(ring => endDate(ring).slice(0, 4)))].reverse(),
    [rings],
  )
  const [year, setYear] = useState(() => {
    const opened = rings.find(ring => ring.id === lastOpened)
    return opened ? endDate(opened).slice(0, 4) : years[0]!
  })
  const [selected, setSelected] = useState<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => rings.filter(ring => endDate(ring).startsWith(year)), [rings, year])

  useEffect(() => {
    if (!lastOpened) return
    const button = list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(lastOpened)}"]`)
    lastOpened = null
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'center' })
  }, [])

  const months = useMemo(() => {
    const groups = new Map<string, { ring: RingRecord; index: number }[]>()
    shown.forEach((ring, index) => {
      const month = endDate(ring).slice(0, 7)
      groups.set(month, [{ ring, index }, ...(groups.get(month) ?? [])])
    })
    return [...groups].reverse()
  }, [shown])
  const pure = shown.filter(ring => !ring.hintsUsed).length
  const ring = selected === null ? undefined : shown[selected]
  const [line, solved] = ring ? ringLines(ring) : []

  return (
    <div className="rings">
      <div className="rings-side">
        <TreeRings
          rings={shown}
          snug
          selected={selected}
          onSelect={setSelected}
          valueText={line && solved && t('records.ring.spoken', { line, solved })}
        />
        <p>
          <strong>{line ?? t('records.rings.yearTotal', { year, count: shown.length })}</strong>
          <span>
            {solved ??
              (pure
                ? t('records.rings.pureTotal', { count: pure })
                : t('records.rings.pureNone'))}
          </span>
        </p>
        {years.length > 1 && (
          <div className="years" role="group" aria-label={t('records.rings.years')}>
            {years.map(one => (
              <button
                key={one}
                aria-pressed={one === year}
                onClick={() => {
                  setSelected(null)
                  setYear(one)
                }}
              >
                {yearText(one)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div ref={list}>
        {months.map(([month, items]) => (
          <section key={month} className="month">
            <h2>
              {monthText(month)}{' '}
              <span>{t('records.rings.monthTotal', { count: items.length })}</span>
            </h2>
            <ul>
              {items.map(({ ring: one, index }) => (
                <Row
                  key={one.id}
                  ring={one}
                  index={index}
                  selected={index === selected}
                  onPoint={setSelected}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

interface RowProps {
  ring: RingRecord
  index: number
  selected: boolean
  onPoint(index: number | null): void
}

const Row = memo(function Row({ ring, index, selected, onPoint }: RowProps) {
  const go = useNav(state => state.go)
  const date = endDate(ring)
  const help = helpText(ring)
  const open = (): void => {
    lastOpened = ring.id
    go({ name: 'replay', gameId: ring.id })
  }
  return (
    <li
      className={selected ? 'ring-row selected' : 'ring-row'}
      onPointerEnter={() => onPoint(index)}
      onPointerLeave={() => onPoint(null)}
    >
      <span className="ring-day">
        {t('records.rings.day', { day: Number(date.slice(8)), weekday: weekdayText(date) })}
      </span>
      <strong>{rowTitle(ring)}</strong>
      <span className="ring-time tnum">{durationText(ring.elapsedMs)}</span>
      <span className="ring-help">
        {ring.knotCount > 0
          ? t('records.ring.helpAndKnots', { help, count: ring.knotCount })
          : help}
      </span>
      <button
        data-id={ring.id}
        aria-label={t('records.rings.replayOf', { date: dayText(date), title: rowTitle(ring) })}
        onClick={open}
      >
        {t('records.rings.replay')}
      </button>
    </li>
  )
})
