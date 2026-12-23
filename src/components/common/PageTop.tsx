import { type ReactNode, useEffect, useRef } from 'react'
import { type Screen, useNav } from '../../state/nav.ts'
import { useGameStore } from '../../state/stores.ts'
import { Icon } from './Icon.tsx'

const NAMES: Record<Exclude<Screen['name'], 'game'>, string> = {
  trail: '숲길',
  records: '기록',
  guide: '도감',
  practice: '연습',
  replay: '복기',
  custom: '문제 가져오기',
}

interface Props {
  title: string
  note?: string
  /** 오른쪽 끝에 놓을 단추 */
  children?: ReactNode
}

/** 홈, 플레이, 완주가 아닌 화면의 맨 윗줄. 뒤로 단추에 돌아갈 곳을 적고, 들어오면 제목에 포커스를 둔다. */
export function PageTop({ title, note, children }: Props) {
  const from = useNav(state => state.back.at(-1)?.name ?? 'game')
  const goBack = useNav(state => state.goBack)
  const open = useGameStore(state => state.info !== null)
  const completed = useGameStore(state => state.phase === 'completed')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])
  const game = !open ? '홈' : completed ? '완주 화면' : '풀던 판'
  return (
    <header className="path-top">
      <button className="button sub" onClick={goBack}>
        <Icon name="back" />
        {from === 'game' ? game : NAMES[from]}
      </button>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {note && <p>{note}</p>}
      {children}
    </header>
  )
}
