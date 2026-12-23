import { type KeyboardEvent, type ReactNode, useRef } from 'react'
import { PageTop } from '../common/PageTop.tsx'
import '../../styles/records.css'

interface PageProps {
  title: string
  note?: string
  children: ReactNode
}

/** 기록과 복기 화면의 틀 */
export function Page({ title, note, children }: PageProps) {
  return (
    <main className="forest sheet">
      <PageTop title={title} note={note} />
      {children}
    </main>
  )
}

interface TabsProps<T extends string> {
  label: string
  tabs: readonly { id: T; name: string }[]
  current: T
  onChange(id: T): void
  children: ReactNode
}

/** 탭 줄과 고른 탭의 내용. 좌우 방향키로 옮긴다. */
export function Tabs<T extends string>({ label, tabs, current, onChange, children }: TabsProps<T>) {
  const list = useRef<HTMLDivElement>(null)
  const move = (event: KeyboardEvent): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    const index = tabs.findIndex(tab => tab.id === current)
    const next = (index + step + tabs.length) % tabs.length
    onChange(tabs[next]!.id)
    list.current?.querySelectorAll('button')[next]?.focus()
  }
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} ref={list} onKeyDown={move}>
        {tabs.map(({ id, name }) => (
          <button
            key={id}
            role="tab"
            id={`tab-${id}`}
            aria-selected={id === current}
            aria-controls="tab-panel"
            tabIndex={id === current ? 0 : -1}
            onClick={() => onChange(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="tab-panel" role="tabpanel" id="tab-panel" aria-labelledby={`tab-${current}`}>
        {children}
      </div>
    </>
  )
}
