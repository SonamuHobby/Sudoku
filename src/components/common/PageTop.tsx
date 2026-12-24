import { type ReactNode, useEffect, useRef } from 'react'
import { t } from '../../i18n/index.ts'
import { useNav } from '../../state/nav.ts'
import { useGameStore } from '../../state/stores.ts'
import { Icon } from './Icon.tsx'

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
  const game = !open ? 'home' : completed ? 'result' : 'playing'
  const place = from === 'game' ? game : from
  return (
    <header className="path-top">
      <button className="button sub" onClick={goBack}>
        <Icon name="back" />
        {t(`common.back.${place}`)}
      </button>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {note && <p>{note}</p>}
      {children}
    </header>
  )
}
